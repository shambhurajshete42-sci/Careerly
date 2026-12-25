import * as THREE from 'three';
import { DEFAULT_BUGGY_TUNING, type BuggyTuning } from '@shared/buggyTuning';

export type CameraMode = 'chase' | 'far' | 'hood' | 'orbit';

const CAMERA_MODES: CameraMode[] = ['chase', 'far', 'hood', 'orbit'];
const CAMERA_LABELS: Record<CameraMode, string> = {
  chase: 'Chase',
  far: 'Far Chase',
  hood: 'Hood',
  orbit: 'Orbit',
};

export class CameraRig {
  private modeIndex = 0;
  private currentPos = new THREE.Vector3(0, 6, -12);
  private currentLook = new THREE.Vector3(0, 2, 10);
  private smoothForward = new THREE.Vector3(0, 0, 1);
  private orbitAngle = 0;
  private initialized = false;
  private currentFov = DEFAULT_BUGGY_TUNING.baseFov;

  // Reusable temporaries
  private tempForward = new THREE.Vector3();
  private tempFlatForward = new THREE.Vector3();
  private tempFlatVel = new THREE.Vector3();
  private tempTargetPos = new THREE.Vector3();
  private tempTargetLook = new THREE.Vector3();
  private tempSample = new THREE.Vector3();

  get mode(): CameraMode {
    return CAMERA_MODES[this.modeIndex];
  }

  get label(): string {
    return CAMERA_LABELS[this.mode];
  }

  cycle(): string {
    this.modeIndex = (this.modeIndex + 1) % CAMERA_MODES.length;
    return this.label;
  }

  snapTo(pos: THREE.Vector3, quat: THREE.Quaternion, tuning: BuggyTuning = DEFAULT_BUGGY_TUNING): void {
    const forward = this.tempForward.set(0, 0, 1).applyQuaternion(quat).setY(0).normalize();
    if (forward.lengthSq() > 0.01) this.smoothForward.copy(forward);
    this.currentPos
      .copy(pos)
      .addScaledVector(this.smoothForward, -tuning.chaseDistance)
      .add(new THREE.Vector3(0, tuning.chaseHeight + 0.5, 0));
    this.currentLook
      .copy(pos)
      .addScaledVector(this.smoothForward, tuning.chaseLookAhead)
      .add(new THREE.Vector3(0, 1.2, 0));
    this.currentFov = tuning.baseFov;
    this.initialized = true;
  }

  update(
    camera: THREE.PerspectiveCamera,
    dt: number,
    vehiclePos: THREE.Vector3,
    vehicleQuat: THREE.Quaternion,
    vehicleVel: THREE.Vector3,
    speedKmh: number,
    getTerrainHeight: (x: number, z: number) => number,
    tuning: BuggyTuning = DEFAULT_BUGGY_TUNING
  ): void {
    if (!this.initialized) {
      this.snapTo(vehiclePos, vehicleQuat, tuning);
    }

    this.tempForward.set(0, 0, 1).applyQuaternion(vehicleQuat);
    this.tempFlatForward.copy(this.tempForward).setY(0);
    if (this.tempFlatForward.lengthSq() > 0.05) {
      this.tempFlatForward.normalize();
    }

    // Blend a fraction of horizontal velocity direction during slides so the player sees where they're drifting
    this.tempFlatVel.set(vehicleVel.x, 0, vehicleVel.z);
    const flatSpeed = this.tempFlatVel.length();
    if (flatSpeed > 4.0) {
      this.tempFlatVel.divideScalar(flatSpeed);
      if (this.tempFlatVel.dot(this.tempFlatForward) > -0.1) {
        this.tempFlatForward.lerp(this.tempFlatVel, tuning.driftLookFactor * Math.min(1, flatSpeed / 22));
        this.tempFlatForward.normalize();
      }
    }

    if (this.tempFlatForward.lengthSq() > 0.05) {
      this.smoothForward.lerp(
        this.tempFlatForward,
        1 - Math.exp(-tuning.chaseForwardStiffness * dt)
      ).normalize();
    }

    const speedFactor = Math.min(1, Math.abs(speedKmh) / Math.max(40, tuning.speedFovRefKmh));
    let targetFov = tuning.baseFov + speedFactor * tuning.maxFovBoost;

    switch (this.mode) {
      case 'chase': {
        const dist = tuning.chaseDistance + speedFactor * tuning.chaseDistanceSpeedBoost;
        const height = tuning.chaseHeight + speedFactor * tuning.chaseHeightSpeedBoost;
        this.tempTargetPos
          .copy(vehiclePos)
          .addScaledVector(this.smoothForward, -dist);
        this.tempTargetPos.y += height;

        this.tempTargetLook
          .copy(vehiclePos)
          .addScaledVector(this.smoothForward, tuning.chaseLookAhead);
        this.tempTargetLook.y += 1.15;
        break;
      }
      case 'far': {
        const dist = tuning.chaseDistance * 1.65 + speedFactor * (tuning.chaseDistanceSpeedBoost * 1.3);
        const height = tuning.chaseHeight * 1.85 + speedFactor * 0.9;
        this.tempTargetPos
          .copy(vehiclePos)
          .addScaledVector(this.smoothForward, -dist);
        this.tempTargetPos.y += height;

        this.tempTargetLook
          .copy(vehiclePos)
          .addScaledVector(this.smoothForward, tuning.chaseLookAhead * 0.78);
        this.tempTargetLook.y += 1.0;
        targetFov = tuning.baseFov - 2 + speedFactor * (tuning.maxFovBoost * 0.7);
        break;
      }
      case 'hood': {
        const offset = new THREE.Vector3(0, 1.38, 0.72).applyQuaternion(vehicleQuat);
        this.tempTargetPos.copy(vehiclePos).add(offset);
        this.tempTargetLook
          .copy(this.tempTargetPos)
          .addScaledVector(this.tempForward, 18);
        this.tempTargetLook.y -= 0.8;
        this.currentPos.copy(this.tempTargetPos);
        this.currentLook.copy(this.tempTargetLook);
        this.currentFov = THREE.MathUtils.lerp(this.currentFov, tuning.baseFov + 8 + speedFactor * 10, 1 - Math.exp(-6 * dt));
        camera.fov = this.currentFov;
        camera.updateProjectionMatrix();
        camera.position.copy(this.currentPos);
        camera.lookAt(this.currentLook);
        return;
      }
      case 'orbit': {
        this.orbitAngle += dt * 0.45;
        const radius = 11.5;
        this.tempTargetPos.set(
          vehiclePos.x + Math.sin(this.orbitAngle) * radius,
          vehiclePos.y + 4.8,
          vehiclePos.z + Math.cos(this.orbitAngle) * radius
        );
        this.tempTargetLook.set(vehiclePos.x, vehiclePos.y + 1.0, vehiclePos.z);
        targetFov = 60;
        break;
      }
    }

    // Multi-point terrain clearance guard so dunes & canyon walls never clip the chase camera
    const clearance = tuning.terrainClearance;
    const sampleFractions = [0.4, 0.7, 1.0];
    let minRequiredY = this.tempTargetPos.y;
    for (const frac of sampleFractions) {
      this.tempSample.lerpVectors(vehiclePos, this.tempTargetPos, frac);
      const groundAtSample = getTerrainHeight(this.tempSample.x, this.tempSample.z);
      const requiredY = groundAtSample + clearance * (frac === 1.0 ? 1.0 : 0.75);
      if (requiredY > minRequiredY) {
        minRequiredY = requiredY;
      }
    }
    this.tempTargetPos.y = minRequiredY;

    const posAlpha = 1 - Math.exp(-(this.mode === 'orbit' ? 6 : tuning.chasePosStiffness) * dt);
    const lookAlpha = 1 - Math.exp(-tuning.chaseLookStiffness * dt);
    this.currentPos.lerp(this.tempTargetPos, posAlpha);
    this.currentLook.lerp(this.tempTargetLook, lookAlpha);

    // Hard final clamp on interpolated position so sudden hill crests never poke through camera
    const finalGroundY = getTerrainHeight(this.currentPos.x, this.currentPos.z) + clearance * 0.85;
    if (this.currentPos.y < finalGroundY) {
      this.currentPos.y = finalGroundY;
    }

    // Smooth dynamic FOV widening
    this.currentFov = THREE.MathUtils.lerp(this.currentFov, targetFov, 1 - Math.exp(-4.5 * dt));
    if (Math.abs(camera.fov - this.currentFov) > 0.01) {
      camera.fov = this.currentFov;
      camera.updateProjectionMatrix();
    }

    camera.position.copy(this.currentPos);
    camera.lookAt(this.currentLook);
  }
}
