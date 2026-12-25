import * as THREE from 'three';
import type { DesertMap } from '@shared/terrain';
import type { SurfaceType } from '@shared/types';
import type { DesertTextures } from '../world/ProceduralTextures';

const MAX_DUST = 460;
const MAX_TRACKS = 520;

interface DustParticle {
  alive: boolean;
  age: number;
  life: number;
  vx: number;
  vy: number;
  vz: number;
  sizeStart: number;
  sizeEnd: number;
  baseAlpha: number;
}

/**
 * Single-draw-call pooled dust plume system + instanced sand tyre tracks.
 * Engineered for lush golden desert dust trails at 60 FPS on mid-range laptops.
 */
export class DesertEffects {
  private dustPoints: THREE.Points;
  private dustPositions: Float32Array;
  private dustSizes: Float32Array;
  private dustAlphas: Float32Array;
  private dustPool: DustParticle[] = [];
  private dustCursor = 0;

  private trackMesh: THREE.InstancedMesh;
  private trackCursor = 0;
  private trackCooldown = 0;
  private dummy = new THREE.Object3D();
  private upAxis = new THREE.Vector3(0, 1, 0);
  private tempNormal = new THREE.Vector3();
  private tempDir = new THREE.Vector3();
  private tempRight = new THREE.Vector3();
  private tempMat = new THREE.Matrix4();

  constructor(scene: THREE.Scene, textures: DesertTextures) {
    // 1. Pooled sunlit dust plume Points with custom soft billowing shader
    this.dustPositions = new Float32Array(MAX_DUST * 3);
    this.dustSizes = new Float32Array(MAX_DUST);
    this.dustAlphas = new Float32Array(MAX_DUST);

    for (let i = 0; i < MAX_DUST; i++) {
      this.dustPositions[i * 3 + 1] = -9999;
      this.dustPool.push({
        alive: false,
        age: 0,
        life: 1,
        vx: 0,
        vy: 0,
        vz: 0,
        sizeStart: 1,
        sizeEnd: 4,
        baseAlpha: 0.5,
      });
    }

    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(this.dustPositions, 3));
    dustGeo.setAttribute('aSize', new THREE.BufferAttribute(this.dustSizes, 1));
    dustGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.dustAlphas, 1));

    const dustMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uMap: { value: textures.dustSprite },
        uColor: { value: new THREE.Color('#f4c188') },
      },
      vertexShader: `
        attribute float aSize;
        attribute float aAlpha;
        varying float vAlpha;
        void main() {
          vAlpha = aAlpha;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * (360.0 / max(1.0, -mvPos.z));
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        uniform vec3 uColor;
        varying float vAlpha;
        void main() {
          vec4 tex = texture2D(uMap, gl_PointCoord);
          float a = tex.a * vAlpha;
          if (a < 0.01) discard;
          gl_FragColor = vec4(mix(uColor, tex.rgb, 0.55), a);
        }
      `,
    });

    this.dustPoints = new THREE.Points(dustGeo, dustMat);
    this.dustPoints.frustumCulled = false;
    scene.add(this.dustPoints);

    // 2. Instanced persistent sand tyre tracks (single draw call)
    const trackGeo = new THREE.PlaneGeometry(1, 1);
    trackGeo.rotateX(-Math.PI / 2);
    const trackMat = new THREE.MeshBasicMaterial({
      map: textures.tireTrack,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.trackMesh = new THREE.InstancedMesh(trackGeo, trackMat, MAX_TRACKS);
    this.trackMesh.frustumCulled = false;
    for (let i = 0; i < MAX_TRACKS; i++) {
      this.dummy.position.set(0, -9999, 0);
      this.dummy.scale.set(0.001, 0.001, 0.001);
      this.dummy.updateMatrix();
      this.trackMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.trackMesh.instanceMatrix.needsUpdate = true;
    scene.add(this.trackMesh);
  }

  emitDust(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    intensity: number,
    sizeScale = 1
  ): void {
    const p = this.dustPool[this.dustCursor];
    const i3 = this.dustCursor * 3;
    this.dustCursor = (this.dustCursor + 1) % MAX_DUST;

    p.alive = true;
    p.age = 0;
    p.life = 0.75 + Math.random() * 0.65;
    p.vx = vx * 0.25 + (Math.random() - 0.5) * 2.8;
    p.vy = 1.1 + Math.random() * 2.0 + Math.abs(vy) * 0.1;
    p.vz = vz * 0.25 + (Math.random() - 0.5) * 2.8;
    p.sizeStart = (1.1 + Math.random() * 0.7) * sizeScale;
    p.sizeEnd = (4.8 + Math.random() * 2.8) * sizeScale * Math.min(1.4, 0.7 + intensity * 0.5);
    p.baseAlpha = Math.min(0.62, 0.24 + intensity * 0.32);

    this.dustPositions[i3] = x + (Math.random() - 0.5) * 0.55;
    this.dustPositions[i3 + 1] = y + 0.18;
    this.dustPositions[i3 + 2] = z + (Math.random() - 0.5) * 0.55;
    this.dustSizes[this.dustCursor] = p.sizeStart;
  }

  emitTrack(
    x: number,
    y: number,
    z: number,
    vx: number,
    vz: number,
    wheelWidth: number,
    normal: { x: number; y: number; z: number }
  ): void {
    const speed = Math.hypot(vx, vz);
    if (speed < 1.2) return;

    this.tempDir.set(vx / speed, 0, vz / speed);
    this.tempNormal.set(normal.x, normal.y, normal.z).normalize();
    this.tempRight.crossVectors(this.tempNormal, this.tempDir).normalize();
    this.tempDir.crossVectors(this.tempRight, this.tempNormal).normalize();

    this.tempMat.makeBasis(this.tempRight, this.tempNormal, this.tempDir);
    this.dummy.position.set(x, y + 0.055, z);
    this.dummy.quaternion.setFromRotationMatrix(this.tempMat);
    this.dummy.scale.set(wheelWidth * 1.15, 1, Math.min(2.1, 0.95 + speed * 0.04));
    this.dummy.updateMatrix();
    this.trackMesh.setMatrixAt(this.trackCursor, this.dummy.matrix);
    this.trackCursor = (this.trackCursor + 1) % MAX_TRACKS;
    this.trackMesh.instanceMatrix.needsUpdate = true;
  }

  /** Convenience helper called per frame for any grounded vehicle. */
  emitFromVehicle(
    wheels: Array<{ x: number; y: number; z: number; inContact: boolean }>,
    wheelWidths: number[],
    wheelRadii: number[],
    velocity: { x: number; y: number; z: number },
    surface: SurfaceType,
    isDrifting: boolean,
    getHeight: (x: number, z: number) => number,
    getNormal: (x: number, z: number) => { x: number; y: number; z: number },
    dt: number,
    emitTracks = true
  ): void {
    const speed = Math.hypot(velocity.x, velocity.z);
    if (speed < 2.2) return;

    const surfaceBoost = surface === 'sand' ? 1.25 : surface === 'oasis' ? 0.65 : surface === 'rock' ? 0.72 : 1.0;
    const driftBoost = isDrifting ? 1.65 : 1.0;
    const intensity = Math.min(1.5, (speed / 28) * surfaceBoost * driftBoost);

    // Emit rear/driven tire dust plumes generously for cinematic desert clouds
    for (let i = 0; i < wheels.length; i++) {
      const w = wheels[i];
      if (!w.inContact) continue;
      const isRear = i >= 2;
      const spawnChance = (isRear ? 0.82 : 0.25) * Math.min(1, speed / 12) * dt * 28;
      if (Math.random() < spawnChance) {
        this.emitDust(
          w.x,
          w.y - wheelRadii[i] * 0.7,
          w.z,
          -velocity.x * 0.15,
          0.8,
          -velocity.z * 0.15,
          intensity,
          (wheelWidths[i] / 0.36) * (isRear ? 1.15 : 0.75)
        );
      }
    }

    if (emitTracks) {
      this.trackCooldown += dt;
      if (this.trackCooldown >= 0.055 && (surface === 'sand' || surface === 'packed' || surface === 'oasis')) {
        this.trackCooldown = 0;
        for (let i = 0; i < wheels.length; i++) {
          const w = wheels[i];
          if (!w.inContact) continue;
          const gy = getHeight(w.x, w.z);
          if (Math.abs(w.y - wheelRadii[i] - gy) < 0.85) {
            this.emitTrack(w.x, gy, w.z, velocity.x, velocity.z, wheelWidths[i], getNormal(w.x, w.z));
          }
        }
      }
    }
    void this.upAxis;
  }

  update(dt: number): void {
    for (let i = 0; i < MAX_DUST; i++) {
      const p = this.dustPool[i];
      if (!p.alive) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.alive = false;
        this.dustAlphas[i] = 0;
        this.dustPositions[i * 3 + 1] = -9999;
        continue;
      }
      const t = p.age / p.life;
      const i3 = i * 3;
      this.dustPositions[i3] += p.vx * dt;
      this.dustPositions[i3 + 1] += p.vy * dt;
      this.dustPositions[i3 + 2] += p.vz * dt;
      p.vx *= 1 - 1.4 * dt;
      p.vz *= 1 - 1.4 * dt;
      p.vy += 0.45 * dt;

      this.dustSizes[i] = p.sizeStart + (p.sizeEnd - p.sizeStart) * Math.pow(t, 0.72);
      const fadeIn = Math.min(1, t * 5.0);
      const fadeOut = 1 - Math.pow(t, 1.45);
      this.dustAlphas[i] = p.baseAlpha * fadeIn * fadeOut;
    }

    (this.dustPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.dustPoints.geometry.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
    (this.dustPoints.geometry.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(scene: THREE.Scene): void {
    scene.remove(this.dustPoints);
    this.dustPoints.geometry.dispose();
    (this.dustPoints.material as THREE.Material).dispose();
    scene.remove(this.trackMesh);
    this.trackMesh.geometry.dispose();
    (this.trackMesh.material as THREE.Material).dispose();
  }
}

export type _UnusedDesertMap = DesertMap;
