import RAPIER from '@dimforge/rapier3d-compat';
import {
  GRID_SEGMENTS,
  GRID_VERTS,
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
  speedMs: number;
  speedKmh: number;
  surface: SurfaceType;
  groundedWheels: number;
  wheels: WheelWorldState[];
  isHandbraking: boolean;
  isReversing: boolean;
}

export class PhysicsWorld {
  private rapier!: typeof RAPIER;
  private world!: RAPIER.World;
  private chassisBody!: RAPIER.RigidBody;
  private chassisCollider!: RAPIER.Collider;
  private controller!: RAPIER.DynamicRayCastVehicleController;
  private spec: VehicleSpec;
  private map: DesertMap;
  private currentSteer = 0;

  constructor(map: DesertMap, spec: VehicleSpec) {
    this.map = map;
    this.spec = spec;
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
      .setRestitution(0.05);
    this.world.createCollider(hfDesc, terrainBody);

    // 2. Exact convex-hull wedge colliders for every stunt ramp
    for (const ramp of this.map.ramps) {
      this.addRampCollider(ramp);
    }

    // 3. Static cylinder/ball colliders for canyon rocks & boulders
    for (const rock of this.map.rocks) {
      const rockBody = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(rock.x, rock.y + rock.height * 0.32, rock.z)
      );
      const col = RAPIER.ColliderDesc.cylinder(rock.height * 0.45, rock.radius * 0.8)
        .setFriction(0.85)
        .setRestitution(0.1);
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

    // 5. Verify heightfield axis alignment with a test raycast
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

    // Wedge matches Three.js ExtrudeGeometry: climbs from z = -hl (y=0) to z = +hl (y=h)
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
    hull.setFriction(1.1).setRestitution(0.05);
    this.world.createCollider(hull, body);
  }

  private createVehicle(): void {
    const { spawn } = this.map;
    const { chassisHalfExtents, mass } = this.spec;

    const qy = Math.sin(spawn.yaw / 2);
    const qw = Math.cos(spawn.yaw / 2);

    this.chassisBody = this.world.createRigidBody(
      this.rapier.RigidBodyDesc.dynamic()
        .setTranslation(spawn.x, spawn.y, spawn.z)
        .setRotation({ x: 0, y: qy, z: 0, w: qw })
        .setLinearDamping(0.12)
        .setAngularDamping(0.55)
        .setCanSleep(false)
    );

    const volume =
      chassisHalfExtents.x * 2 * chassisHalfExtents.y * 2 * chassisHalfExtents.z * 2;
    const density = mass / volume;

    this.chassisCollider = this.world.createCollider(
      this.rapier.ColliderDesc.cuboid(
        chassisHalfExtents.x,
        chassisHalfExtents.y,
        chassisHalfExtents.z
      )
        .setDensity(density)
        .setFriction(0.6)
        .setRestitution(0.1),
      this.chassisBody
    );

    this.controller = this.world.createVehicleController(this.chassisBody);
    this.controller.indexUpAxis = 1;
    this.controller.setIndexForwardAxis = 2;

    for (let i = 0; i < this.spec.wheels.length; i++) {
      const w = this.spec.wheels[i];
      this.controller.addWheel(
        w.offset,
        { x: 0, y: -1, z: 0 }, // suspension direction down
        { x: -1, y: 0, z: 0 }, // axle along -X so forward +Z spins positively
        this.spec.suspensionRestLength,
        w.radius
      );
      this.controller.setWheelSuspensionStiffness(i, this.spec.suspensionStiffness);
      this.controller.setWheelSuspensionCompression(i, this.spec.suspensionCompression);
      this.controller.setWheelSuspensionRelaxation(i, this.spec.suspensionRelaxation);
      this.controller.setWheelMaxSuspensionTravel(i, this.spec.maxSuspensionTravel);
      this.controller.setWheelMaxSuspensionForce(i, this.spec.maxSuspensionForce);
      this.controller.setWheelFrictionSlip(i, this.spec.frictionSlip);
      this.controller.setWheelSideFrictionStiffness(i, 1.0);
    }
  }

  resetVehicle(keepPosition = true): void {
    const cur = this.chassisBody.translation();
    const rot = this.chassisBody.rotation();

    if (keepPosition) {
      // Extract current heading yaw so reset preserves direction
      const siny = 2 * (rot.w * rot.y + rot.x * rot.z);
      const cosy = 1 - 2 * (rot.y * rot.y + rot.z * rot.z);
      const yaw = Math.atan2(siny, cosy);
      const groundY = this.map.getHeight(cur.x, cur.z);
      this.chassisBody.setTranslation({ x: cur.x, y: Math.max(cur.y + 1.5, groundY + 2.2), z: cur.z }, true);
      this.chassisBody.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
    } else {
      const s = this.map.spawn;
      this.chassisBody.setTranslation({ x: s.x, y: s.y, z: s.z }, true);
      this.chassisBody.setRotation({ x: 0, y: Math.sin(s.yaw / 2), z: 0, w: Math.cos(s.yaw / 2) }, true);
    }

    this.chassisBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.chassisBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.currentSteer = 0;
  }

  step(dt: number, input: InputState): VehicleStateSnapshot {
    if (input.reset) {
      this.resetVehicle(true);
    }

    const pos = this.chassisBody.translation();
    const surface = this.map.getSurface(pos.x, pos.z);
    const speedMs = this.controller.currentVehicleSpeed();
    const speedKmh = speedMs * 3.6;

    // Smooth steering response (slightly reduced at top speed for stability)
    const speedSteerScale = 1 - Math.min(0.45, Math.abs(speedKmh) / 170);
    const targetSteer = input.steer * this.spec.maxSteerAngle * speedSteerScale;
    const steerRate = Math.abs(targetSteer) > Math.abs(this.currentSteer) ? 6.5 : 9.0;
    this.currentSteer += (targetSteer - this.currentSteer) * Math.min(1, steerRate * dt);

    // Surface multipliers (sand slows down & slides slightly; oasis mud slows slightly more)
    const surfaceGrip =
      surface === 'packed' ? 1.05 : surface === 'rock' ? 0.96 : surface === 'oasis' ? 0.72 : 0.84;
    const surfaceSpeedCap =
      surface === 'packed' ? 1.0 : surface === 'rock' ? 0.95 : surface === 'oasis' ? 0.76 : 0.9;

    const effectiveMaxKmh = this.spec.maxSpeedKmh * surfaceSpeedCap;

    // Engine / brake / reverse logic
    let engineForce = 0;
    let brakeForce = 0;
    let isReversing = false;

    if (input.throttle > 0) {
      if (speedKmh < -2.0) {
        brakeForce = this.spec.brakeForce;
      } else if (speedKmh < effectiveMaxKmh) {
        const taper = 1 - Math.max(0, (speedKmh - effectiveMaxKmh * 0.78) / (effectiveMaxKmh * 0.25));
        engineForce = this.spec.engineForce * input.throttle * Math.max(0.15, taper);
      }
    } else if (input.brake > 0) {
      if (speedKmh > 2.5) {
        brakeForce = this.spec.brakeForce * input.brake;
      } else {
        isReversing = true;
        if (speedKmh > -34) {
          engineForce = -this.spec.reverseForce * input.brake;
        }
      }
    } else {
      // Gentle rolling resistance when coasting
      brakeForce = 8;
    }

    const drivenCount = this.spec.wheels.filter((w) => w.isDriven).length || 1;
    const perWheelForce = engineForce / drivenCount;

    for (let i = 0; i < this.spec.wheels.length; i++) {
      const w = this.spec.wheels[i];
      this.controller.setWheelEngineForce(i, w.isDriven ? perWheelForce : 0);

      let wheelBrake = brakeForce;
      let slip = this.spec.frictionSlip * surfaceGrip;

      if (input.handbrake && !w.isFront) {
        wheelBrake = this.spec.handbrakeForce;
        slip *= 0.48; // allow fun desert power-slides
      }
      this.controller.setWheelBrake(i, wheelBrake);
      this.controller.setWheelFrictionSlip(i, slip);

      if (w.isSteered) {
        this.controller.setWheelSteering(i, this.currentSteer);
      }
    }

    // Apply subtle loose-sand linear drag for tactile surface feel
    const vel = this.chassisBody.linvel();
    const extraDrag = surface === 'sand' ? this.spec.sandDrag : surface === 'oasis' ? this.spec.sandDrag * 1.45 : 0.04;
    const dragFactor = Math.max(0, 1 - extraDrag * dt);
    this.chassisBody.setLinvel(
      { x: vel.x * dragFactor, y: vel.y, z: vel.z * dragFactor },
      true
    );

    // Exclude chassis collider from wheel raycasts
    const selfHandle = this.chassisCollider.handle;
    this.controller.updateVehicle(dt, undefined, undefined, (col) => col.handle !== selfHandle);

    this.world.step();

    // Read updated chassis and wheel transforms
    const nextPos = this.chassisBody.translation();
    const nextRot = this.chassisBody.rotation();

    let groundedWheels = 0;
    const wheels: WheelWorldState[] = [];
    for (let i = 0; i < this.spec.wheels.length; i++) {
      const inContact = this.controller.wheelIsInContact(i);
      if (inContact) groundedWheels++;
      const hardPoint = this.controller.wheelHardPoint(i) ?? { x: nextPos.x, y: nextPos.y, z: nextPos.z };
      const suspLen = this.controller.wheelSuspensionLength(i) ?? this.spec.suspensionRestLength;
      const steering = this.controller.wheelSteering(i) ?? 0;
      const rotation = this.controller.wheelRotation(i) ?? 0;

      // Project wheel center along chassis local -Y by suspension length
      const upX = 2 * (nextRot.x * nextRot.y - nextRot.w * nextRot.z);
      const upY = 1 - 2 * (nextRot.x * nextRot.x + nextRot.z * nextRot.z);
      const upZ = 2 * (nextRot.y * nextRot.z + nextRot.w * nextRot.x);

      wheels.push({
        x: hardPoint.x - upX * suspLen,
        y: hardPoint.y - upY * suspLen,
        z: hardPoint.z - upZ * suspLen,
        steering,
        rotation,
        suspensionLength: suspLen,
        inContact,
      });
    }

    return {
      position: { x: nextPos.x, y: nextPos.y, z: nextPos.z },
      quaternion: { x: nextRot.x, y: nextRot.y, z: nextRot.z, w: nextRot.w },
      speedMs,
      speedKmh: Math.round(Math.abs(speedKmh)),
      surface,
      groundedWheels,
      wheels,
      isHandbraking: input.handbrake,
      isReversing,
    };
  }

  dispose(): void {
    this.controller?.free();
    this.world?.free();
  }
}
