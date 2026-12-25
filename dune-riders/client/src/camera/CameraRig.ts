import * as THREE from 'three';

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

  snapTo(pos: THREE.Vector3, quat: THREE.Quaternion): void {
    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(quat).setY(0).normalize();
    if (forward.lengthSq() > 0.01) this.smoothForward.copy(forward);
    this.currentPos.copy(pos).addScaledVector(this.smoothForward, -10).add(new THREE.Vector3(0, 4.5, 0));
    this.currentLook.copy(pos).addScaledVector(this.smoothForward, 6).add(new THREE.Vector3(0, 1.2, 0));
    this.initialized = true;
  }

  update(
    camera: THREE.PerspectiveCamera,
    dt: number,
    vehiclePos: THREE.Vector3,
    vehicleQuat: THREE.Quaternion,
    speedKmh: number,
    getTerrainHeight: (x: number, z: number) => number
  ): void {
    if (!this.initialized) {
      this.snapTo(vehiclePos, vehicleQuat);
    }

    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(vehicleQuat);
    const flatForward = forward.clone().setY(0);
    if (flatForward.lengthSq() > 0.05) {
      flatForward.normalize();
      this.smoothForward.lerp(flatForward, 1 - Math.exp(-5.2 * dt)).normalize();
    }

    const targetPos = new THREE.Vector3();
    const targetLook = new THREE.Vector3();

    const speedFactor = Math.min(1, Math.abs(speedKmh) / 110);

    switch (this.mode) {
      case 'chase': {
        const dist = 8.4 + speedFactor * 1.8;
        const height = 3.9 + speedFactor * 0.6;
        targetPos
          .copy(vehiclePos)
          .addScaledVector(this.smoothForward, -dist)
          .add(new THREE.Vector3(0, height, 0));
        targetLook
          .copy(vehiclePos)
          .addScaledVector(this.smoothForward, 6.2)
          .add(new THREE.Vector3(0, 1.15, 0));
        camera.fov = THREE.MathUtils.lerp(camera.fov, 64 + speedFactor * 10, 1 - Math.exp(-4 * dt));
        camera.updateProjectionMatrix();
        break;
      }
      case 'far': {
        const dist = 14.5 + speedFactor * 2.5;
        targetPos
          .copy(vehiclePos)
          .addScaledVector(this.smoothForward, -dist)
          .add(new THREE.Vector3(0, 7.6, 0));
        targetLook
          .copy(vehiclePos)
          .addScaledVector(this.smoothForward, 5.0)
          .add(new THREE.Vector3(0, 1.0, 0));
        camera.fov = THREE.MathUtils.lerp(camera.fov, 62 + speedFactor * 8, 1 - Math.exp(-4 * dt));
        camera.updateProjectionMatrix();
        break;
      }
      case 'hood': {
        const offset = new THREE.Vector3(0, 1.38, 0.72).applyQuaternion(vehicleQuat);
        targetPos.copy(vehiclePos).add(offset);
        targetLook.copy(targetPos).addScaledVector(forward, 18).add(new THREE.Vector3(0, -0.8, 0));
        this.currentPos.copy(targetPos);
        this.currentLook.copy(targetLook);
        camera.fov = THREE.MathUtils.lerp(camera.fov, 72 + speedFactor * 10, 1 - Math.exp(-6 * dt));
        camera.updateProjectionMatrix();
        camera.position.copy(this.currentPos);
        camera.lookAt(this.currentLook);
        return;
      }
      case 'orbit': {
        this.orbitAngle += dt * 0.45;
        const radius = 11.5;
        targetPos.set(
          vehiclePos.x + Math.sin(this.orbitAngle) * radius,
          vehiclePos.y + 4.8,
          vehiclePos.z + Math.cos(this.orbitAngle) * radius
        );
        targetLook.copy(vehiclePos).add(new THREE.Vector3(0, 1.0, 0));
        camera.fov = THREE.MathUtils.lerp(camera.fov, 60, 1 - Math.exp(-4 * dt));
        camera.updateProjectionMatrix();
        break;
      }
    }

    // Keep camera safely above sand dunes
    const minCamY = getTerrainHeight(targetPos.x, targetPos.z) + 1.5;
    if (targetPos.y < minCamY) {
      targetPos.y = minCamY;
    }

    const posAlpha = 1 - Math.exp(-(this.mode === 'orbit' ? 6 : 8.5) * dt);
    const lookAlpha = 1 - Math.exp(-12 * dt);
    this.currentPos.lerp(targetPos, posAlpha);
    this.currentLook.lerp(targetLook, lookAlpha);

    camera.position.copy(this.currentPos);
    camera.lookAt(this.currentLook);
  }
}
