import RAPIER from '@dimforge/rapier3d-compat';
import {
  DEFAULT_BUGGY_TUNING,
  cloneBuggyTuning,
  type BuggyTuning,
} from '@shared/buggyTuning';
import {
  GRID_SEGMENTS,
  GRID_VERTS,
  PLAYABLE_HALF,
  WORLD_SIZE,
  type DesertMap,
  type RampDef,
} from '@shared/terrain';
import type { InputState, SurfaceType, VehicleSpec } from '@shared/types';

export interface WheelWorldState {
  x: number;
  y: number;
  z: number;
  steering: number;
  rotation: number;
  suspensionLength: number;
  inContact: boolean;
}

export interface VehicleStateSnapshot {
  position: { x: number; y: number; z: number };
  quaternion: { x: number; y: number; z: number; w: number };
  velocity: { x: number; y: number; z: number };
  speedMs: number;
  speedKmh: number;
  surface: SurfaceType;
  groundedWheels: number;
  wheels: WheelWorldState[];
  isHandbraking: boolean;
  isReversing: boolean;
  isAirborne: boolean;
  airTime: number;
  steerAngle: number;
  slipAngleDeg: number;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function rotateVecByQuat(
  v: { x: number; y: number; z: number },
  q: { x: number; y: number; z: number; w: number }
): { x: number; y: number; z: number } {
  const ix = q.w * v.x + q.y * v.z - q.z * v.y;
  const iy = q.w * v.y + q.z * v.x - q.x * v.z;
  const iz = q.w * v.z + q.x * v.y - q.y * v.x;
  const iw = -q.x * v.x - q.y * v.y - q.z * v.z;
  return {
    x: ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y,
    y: iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z,
    z: iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x,
  };
}

function rotateVecByInvQuat(
  v: { x: number; y: number; z: number },
  q: { x: number; y: number; z: number; w: number }
): { x: number; y: number; z: number } {
  return rotateVecByQuat(v, { x: -q.x, y: -q.y, z: -q.z, w: q.w });
}

export class PhysicsWorld {
  private rapier!: typeof RAPIER;
  private world!: RAPIER.World;
  private chassisBody!: RAPIER.RigidBody;
  private chassisCollider!: RAPIER.Collider;
  private controller!: RAPIER.DynamicRayCastVehicleController;
  private spec: VehicleSpec;
  private tuning: BuggyTuning;
  private map: DesertMap;
  private currentSteer = 0;
  private airborneTime = 0;
  private wasHandbraking = false;
  private recoveryTimer = 0;
  private prevGrounded = 4;
  private spawnPos: { x: number; z: number; yaw: number } | null = null;

  constructor(
    map: DesertMap,
    spec: VehicleSpec,
    initialTuning: BuggyTuning = DEFAULT_BUGGY_TUNING,
    spawnOverride?: { x: number; z: number; yaw?: number }
  ) {
    this.map = map;
    this.spec = spec;
    this.tuning = cloneBuggyTuning(initialTuning);
    if (spawnOverride) {
      this.spawnPos = {
        x: spawnOverride.x,
        z: spawnOverride.z,
        yaw: spawnOverride.yaw ?? map.spawn.yaw,
      };
    }
  }

  getTuning(): BuggyTuning {
    return this.tuning;
  }

  async init(): Promise<void> {
    await RAPIER.init();
    this.rapier = RAPIER;

    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = 1 / 60;

    // 1. Heightfield terrain collider.
    // Note: Rapier heightfield maps row (r) -> Z and col (c) -> X, stored column-major:
    // rapierHeights[iz + ix * (GRID_SEGMENTS + 1)] = map.heights[ix + iz * GRID_VERTS]
    const rapierHeights = new Float32Array(GRID_VERTS * GRID_VERTS);
    for (let iz = 0; iz < GRID_VERTS; iz++) {
      for (let ix = 0; ix < GRID_VERTS; ix++) {
        rapierHeights[iz + ix * GRID_VERTS] = this.map.heights[ix + iz * GRID_VERTS];
      }
    }
    const terrainBody = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    const hfDesc = RAPIER.ColliderDesc.heightfield(
      GRID_SEGMENTS,
      GRID_SEGMENTS,
      rapierHeights,
      { x: WORLD_SIZE, y: 1, z: WORLD_SIZE }
    )
      .setFriction(0.95)
      .setRestitution(0.04);
    this.world.createCollider(hfDesc, terrainBody);

    // 2. Exact convex-hull wedge colliders for every stunt ramp
    for (const ramp of this.map.ramps) {
      this.addRampCollider(ramp);
    }

    // 2b. Solid deck colliders for elevated platforms (stunt park tabletop, skybridge, oasis causeway)
    for (const plat of this.map.platforms) {
      const qy = Math.sin(plat.yaw / 2);
      const qw = Math.cos(plat.yaw / 2);
      const body = this.world.createRigidBody(
        this.rapier.RigidBodyDesc.fixed()
          .setTranslation(plat.position.x, plat.position.y, plat.position.z)
          .setRotation({ x: 0, y: qy, z: 0, w: qw })
      );
      const col = this.rapier.ColliderDesc.cuboid(
        plat.width / 2,
        plat.thickness / 2,
        plat.length / 2
      )
        .setFriction(1.05)
        .setRestitution(0.04);
      this.world.createCollider(col, body);
    }

    // 2c. Solid colliders for abandoned village adobe buildings & walls
    for (const bldg of this.map.buildings) {
      const qy = Math.sin(bldg.rotY / 2);
      const qw = Math.cos(bldg.rotY / 2);
      const body = this.world.createRigidBody(
        this.rapier.RigidBodyDesc.fixed()
          .setTranslation(bldg.x, bldg.y + bldg.height * 0.5 - 0.6, bldg.z)
          .setRotation({ x: 0, y: qy, z: 0, w: qw })
      );
      const col = this.rapier.ColliderDesc.cuboid(
        bldg.width / 2,
        bldg.height / 2,
        bldg.depth / 2
      )
        .setFriction(0.6)
        .setRestitution(0.12);
      this.world.createCollider(col, body);
    }

    // 3. Static cylinder colliders for canyon rocks & boulders
    for (const rock of this.map.rocks) {
      const rockBody = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(rock.x, rock.y + rock.height * 0.32, rock.z)
      );
      const col = RAPIER.ColliderDesc.cylinder(rock.height * 0.45, rock.radius * 0.8)
        .setFriction(0.85)
        .setRestitution(0.08);
      this.world.createCollider(col, rockBody);
    }

    // 4. Static trunk colliders for oasis palm trees
    for (const palm of this.map.palms) {
      const palmBody = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(palm.x, palm.y + 3.0 * palm.scale, palm.z)
      );
      const col = RAPIER.ColliderDesc.cylinder(3.0 * palm.scale, 0.32 * palm.scale).setFriction(0.7);
      this.world.createCollider(col, palmBody);
    }

    // 4b. Hard invisible perimeter walls so vehicles can never climb out and fall off the map
    const wallHalfH = 120;
    const wallThick = 4;
    const b = PLAYABLE_HALF;
    const wallSpecs: Array<[number, number, number, number]> = [
      [0, b + wallThick, b + wallThick * 2, wallThick],   // +Z wall
      [0, -b - wallThick, b + wallThick * 2, wallThick],  // -Z wall
      [b + wallThick, 0, wallThick, b + wallThick * 2],   // +X wall
      [-b - wallThick, 0, wallThick, b + wallThick * 2],  // -X wall
    ];
    for (const [wx, wz, hx, hz] of wallSpecs) {
      const wb = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(wx, 40, wz));
      const wc = RAPIER.ColliderDesc.cuboid(hx, wallHalfH, hz).setFriction(0.2).setRestitution(0.35);
      this.world.createCollider(wc, wb);
    }

    // 5. Verify heightfield axis alignment
    this.world.step();
    this.verifyHeightfieldAlignment();

    // 6. Vehicle chassis rigid body + raycast controller
    this.createVehicle();
  }

  private verifyHeightfieldAlignment(): void {
    const testPoints: Array<[number, number]> = [
      [0, 0],
      [40, 20],
      [-70, 50],
      [this.map.oasis.centerX, this.map.oasis.centerZ],
    ];
    for (const [tx, tz] of testPoints) {
      const ray = new this.rapier.Ray({ x: tx, y: 120, z: tz }, { x: 0, y: -1, z: 0 });
      const hit = this.world.castRay(ray, 200, true);
      if (hit) {
        const hitY = 120 - hit.timeOfImpact;
        const expectedY = this.map.getHeight(tx, tz);
        const diff = Math.abs(hitY - expectedY);
        if (diff > 0.6) {
          console.warn(
            `[PhysicsWorld] Heightfield mismatch at (${tx.toFixed(1)}, ${tz.toFixed(1)}): ray=${hitY.toFixed(2)}, math=${expectedY.toFixed(2)} (diff=${diff.toFixed(2)})`
          );
        }
      }
    }
  }

  private addRampCollider(ramp: RampDef): void {
    const hw = ramp.width / 2;
    const hl = ramp.length / 2;
    const h = ramp.height;

    const verts = new Float32Array([
      -hw, 0, -hl,
      hw, 0, -hl,
      -hw, 0, hl,
      hw, 0, hl,
      -hw, h, hl,
      hw, h, hl,
    ]);

    const hull = this.rapier.ColliderDesc.convexHull(verts);
    if (!hull) return;

    const qy = Math.sin(ramp.yaw / 2);
    const qw = Math.cos(ramp.yaw / 2);
    const body = this.world.createRigidBody(
      this.rapier.RigidBodyDesc.fixed()
        .setTranslation(ramp.position.x, ramp.position.y, ramp.position.z)
        .setRotation({ x: 0, y: qy, z: 0, w: qw })
    );
    hull.setFriction(1.15).setRestitution(0.02);
    this.world.createCollider(hull, body);
  }

  private createVehicle(): void {
    const sx = this.spawnPos?.x ?? this.map.spawn.x;
    const sz = this.spawnPos?.z ?? this.map.spawn.z;
    const sy = this.map.getHeight(sx, sz) + 1.8;
    const yaw = this.spawnPos?.yaw ?? this.map.spawn.yaw;
    const { chassisHalfExtents } = this.spec;

    const qy = Math.sin(yaw / 2);
    const qw = Math.cos(yaw / 2);

    this.chassisBody = this.world.createRigidBody(
      this.rapier.RigidBodyDesc.dynamic()
        .setTranslation(sx, sy, sz)
        .setRotation({ x: 0, y: qy, z: 0, w: qw })
        .setLinearDamping(this.tuning.linearDamping)
        .setAngularDamping(this.tuning.angularDamping)
        .setCanSleep(false)
    );

    this.chassisCollider = this.world.createCollider(
      this.rapier.ColliderDesc.cuboid(
        chassisHalfExtents.x,
        chassisHalfExtents.y,
        chassisHalfExtents.z
      )
        .setFriction(0.55)
        .setRestitution(0.05),
      this.chassisBody
    );

    this.controller = this.world.createVehicleController(this.chassisBody);
    this.controller.indexUpAxis = 1;
    this.controller.setIndexForwardAxis = 2;

    for (const w of this.spec.wheels) {
      this.controller.addWheel(
        w.offset,
        { x: 0, y: -1, z: 0 },
        { x: -1, y: 0, z: 0 },
        this.tuning.suspensionRestLength,
        w.radius
      );
    }

    this.applyTuning(this.tuning);
  }

  /** Apply tuning changes immediately without recreating the vehicle or resetting position. */
  applyTuning(nextTuning: BuggyTuning): void {
    this.tuning = cloneBuggyTuning(nextTuning);
    if (!this.chassisBody || !this.chassisCollider || !this.controller) return;

    const { chassisHalfExtents } = this.spec;
    const w = chassisHalfExtents.x * 2;
    const h = chassisHalfExtents.y * 2;
    const l = chassisHalfExtents.z * 2;
    const m = Math.max(100, this.tuning.mass);

    // Cuboid principal angular inertia with slightly lowered local center-of-mass
    const ix = (m * (h * h + l * l)) / 12;
    const iy = (m * (w * w + l * l)) / 12;
    const iz = (m * (w * w + h * h)) / 12;

    this.chassisCollider.setMassProperties(
      m,
      { x: 0, y: this.tuning.comOffsetY, z: 0 },
      { x: ix, y: iy, z: iz },
      { x: 0, y: 0, z: 0, w: 1 }
    );
    this.chassisBody.setLinearDamping(this.tuning.linearDamping);
    this.chassisBody.setAngularDamping(this.tuning.angularDamping);

    for (let i = 0; i < this.spec.wheels.length; i++) {
      this.controller.setWheelSuspensionRestLength(i, this.tuning.suspensionRestLength);
      this.controller.setWheelSuspensionStiffness(i, this.tuning.suspensionStiffness);
      this.controller.setWheelSuspensionCompression(i, this.tuning.suspensionCompression);
      this.controller.setWheelSuspensionRelaxation(i, this.tuning.suspensionRelaxation);
      this.controller.setWheelMaxSuspensionTravel(i, this.tuning.maxSuspensionTravel);
      this.controller.setWheelMaxSuspensionForce(i, this.tuning.maxSuspensionForce);
      this.controller.setWheelSideFrictionStiffness(i, this.tuning.sideFrictionStiffness);
    }
  }

  resetVehicle(keepPosition = true): void {
    const cur = this.chassisBody.translation();
    const rot = this.chassisBody.rotation();

    if (keepPosition) {
      const siny = 2 * (rot.w * rot.y + rot.x * rot.z);
      const cosy = 1 - 2 * (rot.y * rot.y + rot.z * rot.z);
      const yaw = Math.atan2(siny, cosy);
      const groundY = this.map.getHeight(cur.x, cur.z);
      this.chassisBody.setTranslation({ x: cur.x, y: Math.max(cur.y + 1.5, groundY + 2.2), z: cur.z }, true);
      this.chassisBody.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
    } else {
      const sx = this.spawnPos?.x ?? this.map.spawn.x;
      const sz = this.spawnPos?.z ?? this.map.spawn.z;
      const sy = this.map.getHeight(sx, sz) + 1.8;
      const yaw = this.spawnPos?.yaw ?? this.map.spawn.yaw;
      this.chassisBody.setTranslation({ x: sx, y: sy, z: sz }, true);
      this.chassisBody.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
    }

    this.chassisBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.chassisBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.currentSteer = 0;
    this.airborneTime = 0;
    this.recoveryTimer = 0;
    this.wasHandbraking = false;
  }

  step(dt: number, input: InputState): VehicleStateSnapshot {
    // Safety net: clamp & recover if vehicle ever leaves playable bounds or falls beneath terrain
    const pNow = this.chassisBody.translation();
    if (
      pNow.y < -25 ||
      Math.abs(pNow.x) > PLAYABLE_HALF + 8 ||
      Math.abs(pNow.z) > PLAYABLE_HALF + 8
    ) {
      const cx = Math.max(-PLAYABLE_HALF + 6, Math.min(PLAYABLE_HALF - 6, pNow.x));
      const cz = Math.max(-PLAYABLE_HALF + 6, Math.min(PLAYABLE_HALF - 6, pNow.z));
      this.chassisBody.setTranslation({ x: cx, y: this.map.getHeight(cx, cz) + 2.5, z: cz }, true);
      this.chassisBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
      this.chassisBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
    }

    if (input.reset) {
      this.resetVehicle(true);
    }

    const t = this.tuning;
    const pos = this.chassisBody.translation();
    const rot = this.chassisBody.rotation();
    const angVel = this.chassisBody.angvel();

    const surface = this.map.getSurface(pos.x, pos.z);
    const surfaceCfg = t.surfaces[surface];

    const speedMs = this.controller.currentVehicleSpeed();
    const speedKmh = speedMs * 3.6;
    const absKmh = Math.abs(speedKmh);

    // 1. Speed-sensitive steering (responsive at low speed, calm at high speed)
    const speedRatio = clamp01(absKmh / Math.max(30, t.steerSpeedRefKmh));
    const smoothSpeed = speedRatio * speedRatio * (3 - 2 * speedRatio);
    const speedSteerScale = lerp(1.0, t.highSpeedSteerFactor, smoothSpeed) * surfaceCfg.steerScale;
    const targetSteer = input.steer * t.maxSteerAngle * speedSteerScale;

    const isReturningOrReversing =
      Math.abs(targetSteer) < Math.abs(this.currentSteer) ||
      Math.sign(targetSteer) !== Math.sign(this.currentSteer);
    const steerRate = isReturningOrReversing ? t.steerReturnRate : t.steerInRate;
    this.currentSteer += (targetSteer - this.currentSteer) * Math.min(1, steerRate * dt);

    // 2. Engine, front-biased braking, reverse & controllable handbrake drift
    const effectiveMaxKmh = t.maxSpeedKmh * surfaceCfg.speedCap;
    let engineForce = 0;
    let frontBrake = 0;
    let rearBrake = 0;
    let isReversing = false;

    if (input.throttle > 0) {
      if (speedKmh < -2.0) {
        frontBrake = t.brakeForce * t.brakeFrontBias;
        rearBrake = t.brakeForce * (1 - t.brakeFrontBias);
      } else if (speedKmh < effectiveMaxKmh) {
        const taperStart = Math.min(0.98, Math.max(0.5, t.powerTaperStart));
        const taper =
          speedKmh < effectiveMaxKmh * taperStart
            ? 1.0
            : 1 - (speedKmh - effectiveMaxKmh * taperStart) / (effectiveMaxKmh * (1 - taperStart));
        // Uphill climbing torque bonus distinguishes Rock Crawler / Monster / 6x6 Hauler from fast flat racers
        const fwdY = 2 * (rot.y * rot.z - rot.w * rot.x);
        const climbScale = fwdY > 0.08 ? 1 + (this.spec.climbTorqueBonus - 1) * Math.min(1, fwdY * 2.5) : 1;
        engineForce = t.engineForce * input.throttle * Math.max(0.18, taper) * climbScale;
      }
    } else if (input.brake > 0) {
      if (speedKmh > 2.5) {
        frontBrake = t.brakeForce * input.brake * t.brakeFrontBias;
        rearBrake = t.brakeForce * input.brake * (1 - t.brakeFrontBias);
      } else {
        isReversing = true;
        if (speedKmh > -38) {
          engineForce = -t.reverseForce * input.brake;
        }
      }
    } else {
      frontBrake = t.coastingBrake * 0.55;
      rearBrake = t.coastingBrake * 0.45;
    }

    // Track handbrake release for smooth slide recovery
    if (this.wasHandbraking && !input.handbrake) {
      this.recoveryTimer = 0.65;
    }
    this.wasHandbraking = input.handbrake;
    if (this.recoveryTimer > 0) {
      this.recoveryTimer = Math.max(0, this.recoveryTimer - dt);
    }

    const drivenCount = this.spec.wheels.filter((w) => w.isDriven).length || 1;
    const perWheelForce = engineForce / drivenCount;

    for (let i = 0; i < this.spec.wheels.length; i++) {
      const w = this.spec.wheels[i];
      this.controller.setWheelEngineForce(i, w.isDriven ? perWheelForce : 0);

      let wheelBrake = w.isFront ? frontBrake : rearBrake;
      let slip = t.frictionSlip * surfaceCfg.grip;

      if (input.handbrake && !w.isFront) {
        wheelBrake = Math.max(wheelBrake, t.handbrakeForce);
        slip *= t.handbrakeRearSlip;
      }

      // Slightly higher front bite during normal braking keeps the car dead straight
      if (!input.handbrake && input.brake > 0 && speedKmh > 6) {
        slip *= w.isFront ? 1.06 : 1.12;
      }

      this.controller.setWheelBrake(i, wheelBrake);
      this.controller.setWheelFrictionSlip(i, slip);

      if (w.isSteered) {
        this.controller.setWheelSteering(i, this.currentSteer);
      }
    }

    // Count currently grounded wheels before applying frame impulses
    let groundedBefore = 0;
    for (let i = 0; i < this.spec.wheels.length; i++) {
      if (this.controller.wheelIsInContact(i)) groundedBefore++;
    }

    const localForward = rotateVecByQuat({ x: 0, y: 0, z: 1 }, rot);
    const localUp = rotateVecByQuat({ x: 0, y: 1, z: 0 }, rot);
    const localRight = rotateVecByQuat({ x: -1, y: 0, z: 0 }, rot);

    // 3. Anti-roll bars (front & rear axles) to lean nicely without flipping
    const applyAntiRoll = (idxL: number, idxR: number, stiffness: number) => {
      const contactL = this.controller.wheelIsInContact(idxL);
      const contactR = this.controller.wheelIsInContact(idxR);
      if (!contactL && !contactR) return;
      const rest = t.suspensionRestLength || 0.7;
      const lenL = contactL ? (this.controller.wheelSuspensionLength(idxL) ?? rest) : rest;
      const lenR = contactR ? (this.controller.wheelSuspensionLength(idxR) ?? rest) : rest;
      const compL = clamp01((rest - lenL) / rest);
      const compR = clamp01((rest - lenR) / rest);
      const diff = compL - compR;
      // Positive torque around +Z (forward) pushes left (+X) upward toward +Y
      const torqueMag = diff * stiffness * dt;
      this.chassisBody.applyTorqueImpulse(
        {
          x: localForward.x * torqueMag,
          y: localForward.y * torqueMag,
          z: localForward.z * torqueMag,
        },
        true
      );
    };

    if (groundedBefore > 0) {
      applyAntiRoll(0, 1, t.antiRollFront);
      const lastL = this.spec.wheels.length - 2;
      const lastR = this.spec.wheels.length - 1;
      applyAntiRoll(lastL, lastR, t.antiRollRear);
      if (this.spec.wheels.length >= 6) {
        applyAntiRoll(2, 3, t.antiRollRear * 0.75);
      }
    }

    // 4. Handbrake drift assist & smooth recovery yaw damping
    if (groundedBefore >= 2) {
      if (input.handbrake && Math.abs(input.steer) > 0.05 && absKmh > 16) {
        const assist = input.steer * t.handbrakeYawAssist * dt * clamp01(absKmh / 45);
        this.chassisBody.applyTorqueImpulse(
          { x: localUp.x * assist, y: localUp.y * assist, z: localUp.z * assist },
          true
        );
      } else if (this.recoveryTimer > 0) {
        const damp = Math.max(0, 1 - t.recoveryYawDamping * (this.recoveryTimer / 0.65) * dt);
        this.chassisBody.setAngvel(
          { x: angVel.x, y: angVel.y * damp, z: angVel.z },
          true
        );
      }
    }

    // 5. Airborne attitude stabilization & slight player air control
    if (groundedBefore === 0) {
      this.airborneTime += dt;
      this.chassisBody.setAngularDamping(t.airAngularDamping);

      // Gentle righting torque toward world up so jumps stay level
      const crossX = localUp.y * 0 - localUp.z * 1;
      const crossY = localUp.z * 0 - localUp.x * 0;
      const crossZ = localUp.x * 1 - localUp.y * 0;
      const rScale = t.airRightingTorque * dt;
      this.chassisBody.applyTorqueImpulse(
        { x: crossX * rScale, y: crossY * rScale, z: crossZ * rScale },
        true
      );

      // Slight air control (W/S pitch, A/D gentle yaw trim)
      const pitchInput = input.throttle - input.brake;
      if (Math.abs(pitchInput) > 0.01) {
        const pMag = pitchInput * t.airPitchControl * dt;
        // Local right is -X; positive rotation around -X pitches nose DOWN
        this.chassisBody.applyTorqueImpulse(
          { x: localRight.x * pMag, y: localRight.y * pMag, z: localRight.z * pMag },
          true
        );
      }
      if (Math.abs(input.steer) > 0.01) {
        const yMag = input.steer * t.airYawControl * dt;
        this.chassisBody.applyTorqueImpulse(
          { x: 0, y: yMag, z: 0 },
          true
        );
      }
    } else {
      // Soften impact rebound when landing from a jump
      if (this.prevGrounded === 0 && this.airborneTime > 0.14) {
        const localAng = rotateVecByInvQuat(this.chassisBody.angvel(), rot);
        const damp = t.landingReboundDamping;
        const softened = rotateVecByQuat(
          { x: localAng.x * damp, y: localAng.y * 0.72, z: localAng.z * damp },
          rot
        );
        this.chassisBody.setAngvel(softened, true);
      }
      this.airborneTime = 0;
      this.chassisBody.setAngularDamping(t.angularDamping);
    }

    // 6. Surface-specific horizontal drag (keeps sand nimble while feeling distinct)
    if (groundedBefore > 0) {
      const curVel = this.chassisBody.linvel();
      const dragFactor = Math.max(0, 1 - surfaceCfg.drag * dt);
      this.chassisBody.setLinvel(
        { x: curVel.x * dragFactor, y: curVel.y, z: curVel.z * dragFactor },
        true
      );
    }

    // 7. Update raycast vehicle controller & step physics world
    const selfHandle = this.chassisCollider.handle;
    this.controller.updateVehicle(dt, undefined, undefined, (col) => col.handle !== selfHandle);
    this.world.step();

    // 8. Read updated state & compute wheel world transforms
    const nextPos = this.chassisBody.translation();
    const nextRot = this.chassisBody.rotation();
    const nextVel = this.chassisBody.linvel();

    let groundedWheels = 0;
    const wheels: WheelWorldState[] = [];
    const upVec = rotateVecByQuat({ x: 0, y: 1, z: 0 }, nextRot);

    for (let i = 0; i < this.spec.wheels.length; i++) {
      const inContact = this.controller.wheelIsInContact(i);
      if (inContact) groundedWheels++;
      const hardPoint = this.controller.wheelHardPoint(i) ?? nextPos;
      const suspLen = this.controller.wheelSuspensionLength(i) ?? t.suspensionRestLength;
      const steering = this.controller.wheelSteering(i) ?? 0;
      const rotation = this.controller.wheelRotation(i) ?? 0;

      wheels.push({
        x: hardPoint.x - upVec.x * suspLen,
        y: hardPoint.y - upVec.y * suspLen,
        z: hardPoint.z - upVec.z * suspLen,
        steering,
        rotation,
        suspensionLength: suspLen,
        inContact,
      });
    }

    this.prevGrounded = groundedWheels;

    // Compute slip angle (degrees) for telemetry & drift feel
    const nextLocalVel = rotateVecByInvQuat(nextVel, nextRot);
    const slipAngleDeg =
      Math.hypot(nextLocalVel.x, nextLocalVel.z) > 2.5
        ? Math.round((Math.atan2(nextLocalVel.x, Math.abs(nextLocalVel.z) + 0.5) * 180) / Math.PI)
        : 0;

    return {
      position: { x: nextPos.x, y: nextPos.y, z: nextPos.z },
      quaternion: { x: nextRot.x, y: nextRot.y, z: nextRot.z, w: nextRot.w },
      velocity: { x: nextVel.x, y: nextVel.y, z: nextVel.z },
      speedMs: this.controller.currentVehicleSpeed(),
      speedKmh: Math.round(Math.abs(this.controller.currentVehicleSpeed() * 3.6)),
      surface,
      groundedWheels,
      wheels,
      isHandbraking: input.handbrake,
      isReversing,
      isAirborne: groundedWheels === 0,
      airTime: this.airborneTime,
      steerAngle: this.currentSteer,
      slipAngleDeg,
    };
  }

  /** Swap vehicle chassis & wheel layout in place while preserving heading & position. */
  swapVehicle(newSpec: VehicleSpec, newTuning: BuggyTuning): void {
    const curPos = this.chassisBody.translation();
    const rot = this.chassisBody.rotation();
    const siny = 2 * (rot.w * rot.y + rot.x * rot.z);
    const cosy = 1 - 2 * (rot.y * rot.y + rot.z * rot.z);
    const yaw = Math.atan2(siny, cosy);

    this.controller.free();
    this.world.removeRigidBody(this.chassisBody);

    this.spec = newSpec;
    this.tuning = cloneBuggyTuning(newTuning);
    this.spawnPos = { x: curPos.x, z: curPos.z, yaw };
    this.currentSteer = 0;
    this.airborneTime = 0;
    this.recoveryTimer = 0;
    this.wasHandbraking = false;
    this.createVehicle();
  }

  dispose(): void {
    this.controller?.free();
    this.world?.free();
  }
}
