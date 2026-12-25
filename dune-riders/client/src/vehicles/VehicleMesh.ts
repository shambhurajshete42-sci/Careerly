import * as THREE from 'three';
import type { VehicleSpec } from '@shared/types';

export interface VehicleVisual {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  wheelMeshes: THREE.Group[];
  dispose(): void;
}

interface BuildCtx {
  bodyGroup: THREE.Group;
  bodyMat: THREE.MeshStandardMaterial;
  accentMat: THREE.MeshStandardMaterial;
  darkMat: THREE.MeshStandardMaterial;
  metalMat: THREE.MeshStandardMaterial;
  glassMat: THREE.MeshStandardMaterial;
  headMat: THREE.MeshStandardMaterial;
  tailMat: THREE.MeshStandardMaterial;
  addBox(w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, rx?: number): THREE.Mesh;
  addBar(p1: THREE.Vector3, p2: THREE.Vector3, radius: number, mat: THREE.Material): void;
  track<T extends { dispose(): void }>(item: T): T;
}

/**
 * Generates distinct procedural low-poly 3D meshes for all 8 vehicles.
 * Local frame: +Z forward, +Y up, +X left, -X right.
 */
export function createVehicleVisual(spec: VehicleSpec): VehicleVisual {
  const disposables: Array<{ dispose(): void }> = [];
  const track = <T extends { dispose(): void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  bodyGroup.position.y = spec.chassisVisualOffsetY;
  root.add(bodyGroup);

  const bodyMat = track(new THREE.MeshStandardMaterial({ color: spec.bodyColor, roughness: 0.42, metalness: 0.24, flatShading: true }));
  const accentMat = track(new THREE.MeshStandardMaterial({ color: spec.accentColor, roughness: 0.55, metalness: 0.35, flatShading: true }));
  const darkMat = track(new THREE.MeshStandardMaterial({ color: '#1b1e24', roughness: 0.85, flatShading: true }));
  const metalMat = track(new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.3, metalness: 0.78 }));
  const glassMat = track(new THREE.MeshStandardMaterial({ color: '#273549', roughness: 0.14, metalness: 0.85 }));
  const headMat = track(new THREE.MeshStandardMaterial({ color: '#fff7d1', emissive: '#ffe89e', emissiveIntensity: 1.5 }));
  const tailMat = track(new THREE.MeshStandardMaterial({ color: '#ff3b30', emissive: '#d61f15', emissiveIntensity: 1.25 }));

  const barGeo = track(new THREE.CylinderGeometry(1, 1, 1, 6));
  const addBox = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, rx = 0) => {
    const geo = track(new THREE.BoxGeometry(w, h, d));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.x = rx;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    bodyGroup.add(mesh);
    return mesh;
  };

  const addBar = (p1: THREE.Vector3, p2: THREE.Vector3, radius: number, mat: THREE.Material) => {
    const dir = new THREE.Vector3().subVectors(p2, p1);
    const bar = new THREE.Mesh(barGeo, mat);
    bar.scale.set(radius, dir.length(), radius);
    bar.position.addVectors(p1, p2).multiplyScalar(0.5);
    bar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    bar.castShadow = true;
    bodyGroup.add(bar);
  };

  const ctx: BuildCtx = { bodyGroup, bodyMat, accentMat, darkMat, metalMat, glassMat, headMat, tailMat, addBox, addBar, track };

  switch (spec.id) {
    case 'buggy': buildBuggy(ctx); break;
    case 'pickup': buildPickup(ctx); break;
    case 'monster': buildMonster(ctx); break;
    case 'rally': buildRally(ctx); break;
    case 'crawler': buildCrawler(ctx); break;
    case 'quad': buildQuad(ctx); break;
    case 'trophy': buildTrophy(ctx); break;
    case 'hauler': buildHauler(ctx); break;
  }

  // Wheels (4 or 6 depending on VehicleSpec)
  const tireMat = track(new THREE.MeshStandardMaterial({ color: '#1f2226', roughness: 0.9, flatShading: true }));
  const rimMat = track(new THREE.MeshStandardMaterial({ color: spec.bodyColor, roughness: 0.38, metalness: 0.45 }));
  const hubMat = track(new THREE.MeshStandardMaterial({ color: '#e5e7eb', roughness: 0.3, metalness: 0.7 }));

  const wheelMeshes: THREE.Group[] = spec.wheels.map((w) => {
    const wg = new THREE.Group();
    const tireGeo = track(new THREE.CylinderGeometry(w.radius, w.radius, w.width, 14));
    tireGeo.rotateZ(Math.PI / 2);
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = true;
    tire.receiveShadow = true;
    wg.add(tire);

    const lugGeo = track(new THREE.BoxGeometry(w.width * 1.03, Math.max(0.07, w.radius * 0.16), Math.max(0.09, w.radius * 0.2)));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const lug = new THREE.Mesh(lugGeo, tireMat);
      lug.position.set(0, Math.sin(a) * (w.radius - 0.02), Math.cos(a) * (w.radius - 0.02));
      lug.rotation.x = -a;
      wg.add(lug);
    }

    const rimGeo = track(new THREE.CylinderGeometry(w.radius * 0.56, w.radius * 0.56, w.width + 0.03, 8));
    rimGeo.rotateZ(Math.PI / 2);
    wg.add(new THREE.Mesh(rimGeo, rimMat));

    const spokeGeo = track(new THREE.BoxGeometry(w.width + 0.05, w.radius * 0.94, Math.max(0.08, w.radius * 0.22)));
    wg.add(new THREE.Mesh(spokeGeo, hubMat));

    return wg;
  });

  return {
    root,
    bodyGroup,
    wheelMeshes,
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}

function addLights(c: BuildCtx, zFront: number, zRear: number, yFront: number, yRear: number, xSpread: number, w = 0.3, h = 0.16): void {
  for (const s of [-1, 1]) {
    c.addBox(w, h, 0.08, s * xSpread, yFront, zFront, c.headMat);
    c.addBox(w, h, 0.08, s * xSpread, yRear, zRear, c.tailMat);
  }
}

function buildBuggy(c: BuildCtx): void {
  c.addBox(1.52, 0.32, 2.75, 0, -0.05, 0.02, c.accentMat);
  c.addBox(1.18, 0.32, 1.48, 0, 0.22, 1.05, c.bodyMat, 0.22);
  c.addBox(0.95, 0.1, 0.72, 0, 0.02, 1.62, c.metalMat, -0.5);
  for (const s of [-1, 1]) c.addBox(0.32, 0.36, 1.85, s * 0.76, 0.16, 0.08, c.bodyMat);
  c.addBox(1.36, 0.56, 1.15, 0, 0.25, -1.06, c.bodyMat);
  c.addBox(0.76, 0.38, 0.65, 0, 0.62, -1.16, c.metalMat);
  for (const s of [-1, 1]) {
    const x = s * 0.64;
    c.addBar(new THREE.Vector3(x, 0.34, 0.88), new THREE.Vector3(x * 0.82, 1.06, 0.25), 0.055, c.accentMat);
    c.addBar(new THREE.Vector3(x * 0.82, 1.06, 0.25), new THREE.Vector3(x * 0.82, 1.06, -0.68), 0.055, c.accentMat);
    c.addBar(new THREE.Vector3(x * 0.82, 1.06, -0.68), new THREE.Vector3(x, 0.36, -1.45), 0.055, c.accentMat);
  }
  c.addBar(new THREE.Vector3(-0.52, 1.06, 0.25), new THREE.Vector3(0.52, 1.06, 0.25), 0.055, c.accentMat);
  c.addBar(new THREE.Vector3(-0.52, 1.06, -0.68), new THREE.Vector3(0.52, 1.06, -0.68), 0.055, c.accentMat);
  c.addBox(0.82, 0.12, 0.12, 0, 1.15, 0.25, c.headMat);
  c.addBox(1.62, 0.08, 0.42, 0, 1.02, -1.56, c.bodyMat, -0.18);
  for (const s of [-1, 1]) c.addBox(0.08, 0.48, 0.28, s * 0.46, 0.78, -1.48, c.accentMat);
  const helmet = new THREE.Mesh(c.track(new THREE.IcosahedronGeometry(0.19, 1)), c.track(new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.35 })));
  helmet.position.set(0.32, 0.78, -0.18);
  c.bodyGroup.add(helmet);
  addLights(c, 1.76, -1.66, 0.26, 0.38, 0.46);
}

function buildPickup(c: BuildCtx): void {
  // Lower chassis & bed
  c.addBox(2.05, 0.56, 4.45, 0, 0.14, 0, c.bodyMat);
  // Crew cab
  c.addBox(1.88, 0.78, 2.05, 0, 0.78, 0.25, c.bodyMat);
  // Windshield & rear glass
  c.addBox(1.72, 0.58, 0.12, 0, 0.78, 1.24, c.glassMat, -0.22);
  c.addBox(1.7, 0.5, 0.1, 0, 0.78, -0.78, c.glassMat);
  // Side windows
  for (const s of [-1, 1]) c.addBox(0.08, 0.46, 1.55, s * 0.94, 0.8, 0.22, c.glassMat);
  // Bed dark liner + roll bar + spare tire
  c.addBox(1.66, 0.12, 1.48, 0, 0.44, -1.42, c.darkMat);
  for (const s of [-1, 1]) {
    c.addBar(new THREE.Vector3(s * 0.82, 0.44, -0.9), new THREE.Vector3(s * 0.72, 1.15, -0.9), 0.06, c.accentMat);
    c.addBar(new THREE.Vector3(s * 0.72, 1.15, -0.9), new THREE.Vector3(s * 0.82, 0.44, -1.65), 0.055, c.accentMat);
  }
  c.addBar(new THREE.Vector3(-0.72, 1.15, -0.9), new THREE.Vector3(0.72, 1.15, -0.9), 0.06, c.accentMat);
  // Roof light bar & front bull bar
  c.addBox(1.1, 0.14, 0.16, 0, 1.24, 0.95, c.headMat);
  c.addBox(2.12, 0.22, 0.24, 0, 0.05, 2.28, c.darkMat);
  c.addBox(1.5, 0.34, 0.14, 0, 0.26, 2.32, c.metalMat);
  addLights(c, 2.25, -2.24, 0.24, 0.28, 0.72, 0.38, 0.2);
}

function buildMonster(c: BuildCtx): void {
  // Heavy tubular subframe
  c.addBox(2.1, 0.42, 4.1, 0, -0.05, 0, c.darkMat);
  // Raised truck body
  c.addBox(2.42, 0.76, 4.65, 0, 0.56, 0, c.bodyMat);
  // High muscular cab
  c.addBox(2.1, 0.9, 2.15, 0, 1.32, 0.15, c.bodyMat);
  c.addBox(1.9, 0.65, 0.12, 0, 1.32, 1.22, c.glassMat, -0.18);
  // Racing stripes
  c.addBox(0.55, 0.05, 4.68, 0, 0.96, 0, c.accentMat);
  // Giant supercharger blower sticking out of hood
  c.addBox(0.72, 0.46, 0.85, 0, 1.12, 1.55, c.metalMat);
  // Rear roll cage & dual upright exhaust stacks
  for (const s of [-1, 1]) {
    c.addBar(new THREE.Vector3(s * 0.9, 0.92, -0.95), new THREE.Vector3(s * 0.85, 1.72, -0.95), 0.08, c.accentMat);
    c.addBar(new THREE.Vector3(s * 0.85, 1.72, -0.95), new THREE.Vector3(s * 0.9, 0.92, -2.05), 0.075, c.accentMat);
    c.addBar(new THREE.Vector3(s * 0.98, 0.65, -0.85), new THREE.Vector3(s * 0.98, 2.02, -0.85), 0.09, c.metalMat);
  }
  c.addBar(new THREE.Vector3(-0.85, 1.72, -0.95), new THREE.Vector3(0.85, 1.72, -0.95), 0.08, c.accentMat);
  c.addBox(2.4, 0.28, 0.28, 0, 0.35, 2.42, c.accentMat);
  addLights(c, 2.34, -2.34, 0.68, 0.68, 0.86, 0.42, 0.22);
}

function buildRally(c: BuildCtx): void {
  // Low sleek coupe body
  c.addBox(1.86, 0.48, 4.05, 0, 0.1, 0, c.bodyMat);
  // Tapered cabin greenhouse
  c.addBox(1.62, 0.56, 2.0, 0, 0.6, -0.1, c.bodyMat);
  c.addBox(1.48, 0.48, 0.12, 0, 0.6, 0.96, c.glassMat, -0.42);
  c.addBox(1.44, 0.46, 0.1, 0, 0.6, -1.16, c.glassMat, 0.38);
  for (const s of [-1, 1]) c.addBox(0.06, 0.36, 1.48, s * 0.82, 0.62, -0.1, c.glassMat);
  // Widebody fender flares & hood intake scoop
  c.addBox(2.04, 0.22, 0.9, 0, 0.06, 1.38, c.accentMat);
  c.addBox(2.04, 0.22, 0.9, 0, 0.06, -1.36, c.accentMat);
  c.addBox(0.56, 0.14, 0.65, 0, 0.4, 1.15, c.darkMat);
  // Rally quad front spotlights
  for (const x of [-0.45, -0.15, 0.15, 0.45]) c.addBox(0.2, 0.18, 0.14, x, 0.36, 2.04, c.headMat);
  // Large WRC-style rear spoiler
  c.addBox(1.86, 0.09, 0.48, 0, 1.02, -1.82, c.accentMat, -0.1);
  for (const s of [-1, 1]) c.addBox(0.08, 0.66, 0.36, s * 0.68, 0.68, -1.8, c.bodyMat);
  addLights(c, 2.04, -2.04, 0.18, 0.26, 0.68, 0.34, 0.14);
}

function buildCrawler(c: BuildCtx): void {
  // Narrow high-clearance rock chassis
  c.addBox(1.78, 0.48, 3.7, 0, 0.12, 0, c.bodyMat);
  // Tall boxy Jeep/Bronco cab with exposed exo-cage
  c.addBox(1.66, 0.82, 1.9, 0, 0.72, -0.05, c.accentMat);
  c.addBox(1.5, 0.56, 0.1, 0, 0.72, 0.92, c.glassMat, -0.1);
  // Sloped rock hood & winch bumper
  c.addBox(1.52, 0.34, 1.25, 0, 0.42, 1.28, c.bodyMat, 0.08);
  c.addBox(1.9, 0.24, 0.3, 0, 0.16, 1.98, c.darkMat);
  c.addBox(0.55, 0.22, 0.28, 0, 0.32, 2.0, c.metalMat);
  // Exo roll cage bars
  for (const s of [-1, 1]) {
    const x = s * 0.88;
    c.addBar(new THREE.Vector3(x, 0.35, 1.05), new THREE.Vector3(x, 1.18, 0.82), 0.055, c.bodyMat);
    c.addBar(new THREE.Vector3(x, 1.18, 0.82), new THREE.Vector3(x, 1.18, -1.02), 0.055, c.bodyMat);
    c.addBar(new THREE.Vector3(x, 1.18, -1.02), new THREE.Vector3(x, 0.35, -1.78), 0.055, c.bodyMat);
  }
  c.addBar(new THREE.Vector3(-0.88, 1.18, 0.82), new THREE.Vector3(0.88, 1.18, 0.82), 0.055, c.bodyMat);
  c.addBox(1.1, 0.12, 0.14, 0, 1.24, 0.82, c.headMat);
  // Rear-mounted spare tire
  const spareGeo = c.track(new THREE.CylinderGeometry(0.46, 0.46, 0.28, 10));
  spareGeo.rotateX(Math.PI / 2);
  const spare = new THREE.Mesh(spareGeo, c.darkMat);
  spare.position.set(0, 0.62, -1.96);
  c.bodyGroup.add(spare);
  addLights(c, 1.92, -1.86, 0.38, 0.34, 0.56, 0.26, 0.2);
}

function buildQuad(c: BuildCtx): void {
  // Compact ATV body + fenders
  c.addBox(1.12, 0.34, 1.85, 0, 0.06, 0, c.accentMat);
  c.addBox(0.86, 0.3, 1.35, 0, 0.34, 0.12, c.bodyMat);
  c.addBox(1.22, 0.16, 0.66, 0, 0.36, 0.68, c.bodyMat, 0.12);
  c.addBox(1.26, 0.16, 0.62, 0, 0.34, -0.74, c.bodyMat, -0.1);
  // Handlebars
  c.addBar(new THREE.Vector3(-0.56, 0.72, 0.48), new THREE.Vector3(0.56, 0.72, 0.48), 0.045, c.metalMat);
  c.addBar(new THREE.Vector3(0, 0.42, 0.56), new THREE.Vector3(0, 0.72, 0.48), 0.045, c.metalMat);
  // Low-poly desert rider
  c.addBox(0.46, 0.58, 0.34, 0, 0.78, -0.16, c.darkMat, 0.28);
  const helmet = new THREE.Mesh(c.track(new THREE.IcosahedronGeometry(0.22, 1)), c.track(new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.3 })));
  helmet.position.set(0, 1.24, -0.02);
  helmet.castShadow = true;
  c.bodyGroup.add(helmet);
  addLights(c, 0.96, -0.96, 0.42, 0.38, 0.28, 0.2, 0.14);
}

function buildTrophy(c: BuildCtx): void {
  // Wide Baja trophy truck silhouette
  c.addBox(2.38, 0.6, 4.95, 0, 0.2, 0, c.bodyMat);
  c.addBox(2.05, 0.76, 1.9, 0, 0.84, 0.35, c.bodyMat);
  c.addBox(1.88, 0.56, 0.12, 0, 0.84, 1.28, c.glassMat, -0.28);
  // Accent side livery panels
  for (const s of [-1, 1]) c.addBox(0.08, 0.38, 4.2, s * 1.2, 0.24, 0, c.accentMat);
  // Angled twin rear spare tires in open tube frame
  const spareGeo = c.track(new THREE.CylinderGeometry(0.5, 0.5, 0.34, 12));
  spareGeo.rotateZ(Math.PI / 2);
  for (const s of [-0.42, 0.42]) {
    const spare = new THREE.Mesh(spareGeo, c.darkMat);
    spare.position.set(s, 0.68, -1.62);
    spare.rotation.x = 0.55;
    c.bodyGroup.add(spare);
  }
  for (const s of [-1, 1]) {
    c.addBar(new THREE.Vector3(s * 0.95, 1.2, -0.6), new THREE.Vector3(s * 0.95, 0.52, -2.38), 0.065, c.darkMat);
  }
  c.addBox(1.38, 0.14, 0.16, 0, 1.28, 1.0, c.headMat);
  c.addBox(2.4, 0.26, 0.28, 0, 0.06, 2.52, c.darkMat);
  addLights(c, 2.48, -2.48, 0.32, 0.42, 0.85, 0.42, 0.2);
}

function buildHauler(c: BuildCtx): void {
  // Massive 6x6 armored cab + heavy rear flatbed deck
  c.addBox(2.38, 0.48, 6.45, 0, 0.05, 0, c.darkMat);
  // Forward cab
  c.addBox(2.46, 1.48, 2.25, 0, 1.02, 2.02, c.bodyMat);
  c.addBox(2.16, 0.62, 0.14, 0, 1.28, 3.12, c.glassMat, -0.08);
  // Heavy angled nose bumper
  c.addBox(2.58, 0.46, 0.4, 0, 0.24, 3.24, c.accentMat);
  // Twin vertical smokestacks
  for (const s of [-1, 1]) c.addBar(new THREE.Vector3(s * 1.18, 0.6, 0.72), new THREE.Vector3(s * 1.18, 2.15, 0.72), 0.11, c.metalMat);
  // Rear cargo flatbed with yellow rails & strapped desert supply crates
  c.addBox(2.46, 0.28, 3.9, 0, 0.44, -1.25, c.accentMat);
  c.addBox(2.1, 0.95, 1.6, 0, 1.05, -0.55, c.track(new THREE.MeshStandardMaterial({ color: '#9a7b56', roughness: 0.9 })));
  c.addBox(2.05, 0.72, 1.35, 0, 0.94, -2.2, c.track(new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.7 })));
  // Roof light rack
  c.addBox(1.5, 0.16, 0.18, 0, 1.84, 2.75, c.headMat);
  addLights(c, 3.16, -3.22, 0.6, 0.44, 0.88, 0.44, 0.22);
}
