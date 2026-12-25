import * as THREE from 'three';
import { INTERP_DELAY_MS, type PlayerNetState } from '@shared/protocol';
import type { VehicleSpec } from '@shared/types';
import type { DesertTextures } from '../world/ProceduralTextures';
import { createVehicleVisual, type VehicleVisual } from './VehicleMesh';

interface TimedSnapshot {
  timeMs: number;
  state: PlayerNetState;
}

const MAX_BUFFER = 20;
const MAX_EXTRAP_MS = 120;

export class RemoteVehicle {
  readonly sessionId: string;
  visual: VehicleVisual;
  readonly labelSprite: THREE.Sprite;
  private labelCanvas: HTMLCanvasElement;
  private labelTex: THREE.CanvasTexture;
  private buffer: TimedSnapshot[] = [];
  private spec: VehicleSpec;
  private scene: THREE.Scene;
  private textures?: DesertTextures;
  private name: string;
  private color: string;
  private connected = true;

  // Reusable temporaries
  private tempPos = new THREE.Vector3();
  private tempQuat = new THREE.Quaternion();
  private tempQ0 = new THREE.Quaternion();
  private tempQ1 = new THREE.Quaternion();
  private tempUp = new THREE.Vector3();
  private tempHard = new THREE.Vector3();
  private steerQuat = new THREE.Quaternion();
  private rollQuat = new THREE.Quaternion();
  private yAxis = new THREE.Vector3(0, 1, 0);
  private xAxis = new THREE.Vector3(1, 0, 0);

  constructor(
    sessionId: string,
    name: string,
    color: string,
    spec: VehicleSpec,
    scene: THREE.Scene,
    textures?: DesertTextures
  ) {
    this.sessionId = sessionId;
    this.name = name;
    this.color = color;
    this.scene = scene;
    this.textures = textures;
    this.spec = { ...spec, bodyColor: color };

    this.visual = createVehicleVisual(this.spec, textures);
    scene.add(this.visual.root);
    for (const w of this.visual.wheelMeshes) {
      scene.add(w);
    }

    // Floating crisp name tag above vehicle
    this.labelCanvas = document.createElement('canvas');
    this.labelCanvas.width = 320;
    this.labelCanvas.height = 80;
    this.labelTex = new THREE.CanvasTexture(this.labelCanvas);
    this.labelTex.minFilter = THREE.LinearFilter;
    this.labelTex.generateMipmaps = false;

    const spriteMat = new THREE.SpriteMaterial({
      map: this.labelTex,
      transparent: true,
      depthTest: true,
      depthWrite: false,
    });
    this.labelSprite = new THREE.Sprite(spriteMat);
    this.labelSprite.scale.set(4.6, 1.15, 1);
    scene.add(this.labelSprite);

    this.redrawLabel();
  }

  private redrawLabel(): void {
    const ctx = this.labelCanvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, 320, 80);

    // Clean arcade name tag matching reference: crisp white text + dark shadow + colored downward pointer triangle!
    const text = this.connected ? this.name : `${this.name} (…)`;
    ctx.font = '800 32px "Segoe UI", system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';

    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(18, 10, 6, 0.78)';
    ctx.strokeText(text, 160, 28);
    ctx.fillStyle = this.connected ? '#ffffff' : '#fde047';
    ctx.fillText(text, 160, 28);

    // Colored downward pointer triangle
    ctx.fillStyle = this.connected ? this.color : '#fbbf24';
    ctx.strokeStyle = 'rgba(18, 10, 6, 0.8)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(150, 48);
    ctx.lineTo(170, 48);
    ctx.lineTo(160, 64);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    this.labelTex.needsUpdate = true;
  }

  setMeta(name: string, color: string, connected: boolean, nextSpec?: VehicleSpec): void {
    const specChanged = nextSpec && (nextSpec.id !== this.spec.id || color !== this.color);
    if (specChanged && nextSpec) {
      this.scene.remove(this.visual.root);
      for (const w of this.visual.wheelMeshes) this.scene.remove(w);
      this.visual.dispose();
      this.spec = { ...nextSpec, bodyColor: color };
      this.visual = createVehicleVisual(this.spec, this.textures);
      this.scene.add(this.visual.root);
      for (const w of this.visual.wheelMeshes) this.scene.add(w);
    }
    if (name === this.name && color === this.color && connected === this.connected) return;
    this.name = name;
    this.color = color;
    this.connected = connected;
    this.redrawLabel();
  }

  pushSnapshot(state: PlayerNetState, nowMs: number): void {
    this.buffer.push({ timeMs: nowMs, state });
    if (this.buffer.length > MAX_BUFFER) {
      this.buffer.shift();
    }
  }

  update(nowMs: number): void {
    if (this.buffer.length === 0) return;

    const renderTime = nowMs - INTERP_DELAY_MS;
    let s0 = this.buffer[0];
    let s1 = this.buffer[this.buffer.length - 1];
    let alpha = 1;

    if (this.buffer.length >= 2) {
      if (renderTime <= s0.timeMs) {
        s1 = s0;
        alpha = 0;
      } else if (renderTime >= s1.timeMs) {
        // Gentle velocity extrapolation up to MAX_EXTRAP_MS to absorb packet jitter
        const dtMs = Math.min(MAX_EXTRAP_MS, renderTime - s1.timeMs);
        const dtSec = dtMs / 1000;
        this.applyState(
          s1.state.x + s1.state.vx * dtSec,
          s1.state.y + s1.state.vy * dtSec,
          s1.state.z + s1.state.vz * dtSec,
          this.tempQuat.set(s1.state.qx, s1.state.qy, s1.state.qz, s1.state.qw).normalize(),
          s1.state.steer,
          s1.state.wRot,
          s1.state.wSusp
        );
        return;
      } else {
        for (let i = 0; i < this.buffer.length - 1; i++) {
          const a = this.buffer[i];
          const b = this.buffer[i + 1];
          if (renderTime >= a.timeMs && renderTime <= b.timeMs) {
            s0 = a;
            s1 = b;
            const span = b.timeMs - a.timeMs || 1;
            alpha = (renderTime - a.timeMs) / span;
            break;
          }
        }
      }
    }

    const x = s0.state.x + (s1.state.x - s0.state.x) * alpha;
    const y = s0.state.y + (s1.state.y - s0.state.y) * alpha;
    const z = s0.state.z + (s1.state.z - s0.state.z) * alpha;

    this.tempQ0.set(s0.state.qx, s0.state.qy, s0.state.qz, s0.state.qw).normalize();
    this.tempQ1.set(s1.state.qx, s1.state.qy, s1.state.qz, s1.state.qw).normalize();
    this.tempQuat.slerpQuaternions(this.tempQ0, this.tempQ1, alpha);

    const steer = s0.state.steer + (s1.state.steer - s0.state.steer) * alpha;
    const wCount = this.spec.wheels.length;
    const wRot: number[] = [];
    const wSusp: number[] = [];
    for (let i = 0; i < wCount; i++) {
      const r0 = s0.state.wRot[i] ?? 0;
      const r1 = s1.state.wRot[i] ?? r0;
      const u0 = s0.state.wSusp[i] ?? this.spec.suspensionRestLength;
      const u1 = s1.state.wSusp[i] ?? u0;
      wRot.push(r0 + (r1 - r0) * alpha);
      wSusp.push(u0 + (u1 - u0) * alpha);
    }

    this.applyState(x, y, z, this.tempQuat, steer, wRot, wSusp);
  }

  private applyState(
    x: number,
    y: number,
    z: number,
    quat: THREE.Quaternion,
    steer: number,
    wRot: number[],
    wSusp: number[]
  ): void {
    this.tempPos.set(x, y, z);
    this.visual.root.position.copy(this.tempPos);
    this.visual.root.quaternion.copy(quat);

    // Floating nametag gently sits above each vehicle's roof
    this.labelSprite.position.set(x, y + this.spec.tagHeight, z);

    // World up vector of chassis for suspension offset
    this.tempUp.set(0, 1, 0).applyQuaternion(quat);

    const wPositions: Array<{ x: number; y: number; z: number }> = [];
    for (let i = 0; i < this.spec.wheels.length; i++) {
      const ws = this.spec.wheels[i];
      const wm = this.visual.wheelMeshes[i];

      this.tempHard.set(ws.offset.x, ws.offset.y, ws.offset.z).applyQuaternion(quat).add(this.tempPos);
      wm.position.copy(this.tempHard).addScaledVector(this.tempUp, -(wSusp[i] ?? this.spec.suspensionRestLength));
      wPositions.push({ x: wm.position.x, y: wm.position.y, z: wm.position.z });

      this.steerQuat.setFromAxisAngle(this.yAxis, ws.isSteered ? steer : 0);
      this.rollQuat.setFromAxisAngle(this.xAxis, wRot[i] ?? 0);
      wm.quaternion.copy(quat).multiply(this.steerQuat).multiply(this.rollQuat);
    }
    this.visual.updateSuspension(wPositions);
  }

  dispose(scene: THREE.Scene): void {
    scene.remove(this.visual.root);
    for (const w of this.visual.wheelMeshes) {
      scene.remove(w);
    }
    scene.remove(this.labelSprite);
    (this.labelSprite.material as THREE.SpriteMaterial).dispose();
    this.labelTex.dispose();
    this.visual.dispose();
  }
}
