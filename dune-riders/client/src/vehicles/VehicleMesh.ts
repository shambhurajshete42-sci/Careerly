import * as THREE from 'three';
import type { VehicleSpec } from '@shared/types';
import type { DesertTextures } from '../world/ProceduralTextures';

export interface SuspensionLink {
  wheelIndex: number;
  armMesh: THREE.Mesh;
  coilMesh: THREE.Mesh;
  chassisArmAnchor: THREE.Vector3;
  chassisCoilAnchor: THREE.Vector3;
}

export interface VehicleVisual {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  wheelMeshes: THREE.Group[];
  suspensionLinks: SuspensionLink[];
  updateSuspension(wheelWorldPositions: Array<{ x: number; y: number; z: number }>): void;
  dispose(): void;
}

interface BuildCtx {
  bodyGroup: THREE.Group;
  bodyMat: THREE.MeshPhysicalMaterial;
  accentMat: THREE.MeshStandardMaterial;
  darkMat: THREE.MeshStandardMaterial;
  metalMat: THREE.MeshStandardMaterial;
  glassMat: THREE.MeshStandardMaterial;
  headMat: THREE.MeshStandardMaterial;
  tailMat: THREE.MeshStandardMaterial;
  tailHaloMat: THREE.MeshBasicMaterial;
  addBox(w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, rx?: number): THREE.Mesh;
  addBar(p1: THREE.Vector3, p2: THREE.Vector3, radius: number, mat: THREE.Material): void;
  track<T extends { dispose(): void }>(item: T): T;
}

/**
 * Generates detailed realistic-styled off-road vehicles with clearcoat paint,
 * knobby beadlock tires, LED taillights, spare tires, tubular cages, and
 * LIVE animated control arms & coil-over suspension struts.
 */
export function createVehicleVisual(spec: VehicleSpec, textures?: DesertTextures): VehicleVisual {
  const disposables: Array<{ dispose(): void }> = [];
  const track = <T extends { dispose(): void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  bodyGroup.position.y = spec.chassisVisualOffsetY;
  root.add(bodyGroup);

  const bodyMat = track(
    new THREE.MeshPhysicalMaterial({
      color: spec.bodyColor,
      roughness: 0.34,
      metalness: 0.36,
      clearcoat: 0.72,
      clearcoatRoughness: 0.2,
    })
  );
  const accentMat = track(new THREE.MeshStandardMaterial({ color: spec.accentColor, roughness: 0.48, metalness: 0.45 }));
  const darkMat = track(new THREE.MeshStandardMaterial({ color: '#171a20', roughness: 0.82, metalness: 0.15 }));
  const metalMat = track(new THREE.MeshStandardMaterial({ color: '#d5dde6', roughness: 0.24, metalness: 0.86 }));
  const glassMat = track(
    new THREE.MeshStandardMaterial({ color: '#1c2838', roughness: 0.08, metalness: 0.92 })
  );
  const headMat = track(new THREE.MeshStandardMaterial({ color: '#fffbe0', emissive: '#ffebb0', emissiveIntensity: 2.0 }));
  const tailMat = track(new THREE.MeshStandardMaterial({ color: '#ff3b30', emissive: '#ff2216', emissiveIntensity: 2.6 }));
  const tailHaloMat = track(
    new THREE.MeshBasicMaterial({ color: '#ff3a28', transparent: true, opacity: 0.28, depthWrite: false })
  );

  const barGeo = track(new THREE.CylinderGeometry(1, 1, 1, 8));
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

  const ctx: BuildCtx = { bodyGroup, bodyMat, accentMat, darkMat, metalMat, glassMat, headMat, tailMat, tailHaloMat, addBox, addBar, track };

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

  // Detailed off-road beadlock tires & deep tread bump map
  const tireMat = track(
    new THREE.MeshStandardMaterial({
      color: '#1b1d22',
      bumpMap: textures?.treadBump,
      bumpScale: 0.14,
      roughness: 0.88,
      metalness: 0.08,
    })
  );
  const sideMat = track(new THREE.MeshStandardMaterial({ color: '#24272e', roughness: 0.86, metalness: 0.08 }));
  const rimMat = track(new THREE.MeshStandardMaterial({ color: '#1f232b', roughness: 0.35, metalness: 0.72 }));
  const beadMat = track(new THREE.MeshStandardMaterial({ color: spec.bodyColor, roughness: 0.32, metalness: 0.6 }));
  const discMat = track(new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.25, metalness: 0.85 }));

  const wheelMeshes: THREE.Group[] = spec.wheels.map((w) => {
    const wg = new THREE.Group();

    // Main cylinder tread drum
    const tireGeo = track(new THREE.CylinderGeometry(w.radius, w.radius, w.width, 20));
    tireGeo.rotateZ(Math.PI / 2);
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = true;
    tire.receiveShadow = true;
    wg.add(tire);

    // Rounded off-road sidewall shoulders (gives chunky real-tire silhouette!)
    const shoulderGeo = track(new THREE.TorusGeometry(w.radius * 0.82, w.radius * 0.19, 8, 20));
    shoulderGeo.rotateY(Math.PI / 2);
    for (const s of [-1, 1]) {
      const sh = new THREE.Mesh(shoulderGeo, sideMat);
      sh.position.x = s * (w.width * 0.34);
      sh.castShadow = true;
      wg.add(sh);
    }

    // Side knobby shoulder blocks so wheel rotation pops cleanly
    const lugGeo = track(new THREE.BoxGeometry(w.width * 1.04, Math.max(0.06, w.radius * 0.15), Math.max(0.08, w.radius * 0.18)));
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const lug = new THREE.Mesh(lugGeo, tireMat);
      lug.position.set(0, Math.sin(a) * (w.radius - 0.015), Math.cos(a) * (w.radius - 0.015));
      lug.rotation.x = -a;
      wg.add(lug);
    }

    // Recessed rim barrel + colored beadlock ring + spokes + central hub
    const rimGeo = track(new THREE.CylinderGeometry(w.radius * 0.56, w.radius * 0.56, w.width * 0.72, 16));
    rimGeo.rotateZ(Math.PI / 2);
    wg.add(new THREE.Mesh(rimGeo, rimMat));

    const beadGeo = track(new THREE.TorusGeometry(w.radius * 0.52, w.radius * 0.05, 6, 16));
    beadGeo.rotateY(Math.PI / 2);
    for (const s of [-1, 1]) {
      const ring = new THREE.Mesh(beadGeo, beadMat);
      ring.position.x = s * (w.width * 0.37);
      wg.add(ring);
    }

    const spokeGeo = track(new THREE.BoxGeometry(w.width * 0.78, w.radius * 0.96, Math.max(0.06, w.radius * 0.14)));
    for (let i = 0; i < 3; i++) {
      const spoke = new THREE.Mesh(spokeGeo, discMat);
      spoke.rotation.x = (i / 3) * Math.PI;
      wg.add(spoke);
    }

    const hubGeo = track(new THREE.CylinderGeometry(w.radius * 0.18, w.radius * 0.18, w.width * 0.84, 10));
    hubGeo.rotateZ(Math.PI / 2);
    wg.add(new THREE.Mesh(hubGeo, discMat));

    return wg;
  });

  // Live articulated suspension arms & coil-over struts connecting chassis to EVERY wheel!
  const armMat = track(new THREE.MeshStandardMaterial({ color: '#272c36', roughness: 0.45, metalness: 0.72 }));
  const coilMat = track(new THREE.MeshStandardMaterial({ color: '#e11d48', roughness: 0.32, metalness: 0.55 }));
  const armGeo = track(new THREE.BoxGeometry(0.11, 0.075, 1));
  const coilGeo = track(new THREE.CylinderGeometry(0.065, 0.065, 1, 8));
  disposables.push(armMat, coilMat, armGeo, coilGeo);

  const suspensionLinks: SuspensionLink[] = spec.wheels.map((w, idx) => {
    const signX = w.offset.x >= 0 ? 1 : -1;
    const armMesh = new THREE.Mesh(armGeo, armMat);
    const coilMesh = new THREE.Mesh(coilGeo, coilMat);
    armMesh.castShadow = true;
    coilMesh.castShadow = true;
    root.add(armMesh);
    root.add(coilMesh);

    return {
      wheelIndex: idx,
      armMesh,
      coilMesh,
      chassisArmAnchor: new THREE.Vector3(signX * Math.max(0.28, Math.abs(w.offset.x) * 0.38), w.offset.y - 0.05, w.offset.z),
      chassisCoilAnchor: new THREE.Vector3(signX * Math.max(0.36, Math.abs(w.offset.x) * 0.5), w.offset.y + 0.55, w.offset.z),
    };
  });

  const tmpWheelLocal = new THREE.Vector3();
  const tmpDir = new THREE.Vector3();
  const tmpMid = new THREE.Vector3();
  const zAxis = new THREE.Vector3(0, 0, 1);
  const yAxis = new THREE.Vector3(0, 1, 0);
  const invRootMat = new THREE.Matrix4();

  const updateSuspension = (wheelWorldPositions: Array<{ x: number; y: number; z: number }>) => {
    root.updateMatrixWorld();
    invRootMat.copy(root.matrixWorld).invert();

    for (const link of suspensionLinks) {
      const wp = wheelWorldPositions[link.wheelIndex];
      if (!wp) continue;
      tmpWheelLocal.set(wp.x, wp.y, wp.z).applyMatrix4(invRootMat);

      // Control arm (oriented box along Z axis)
      tmpDir.subVectors(tmpWheelLocal, link.chassisArmAnchor);
      const armLen = Math.max(0.1, tmpDir.length());
      tmpMid.addVectors(link.chassisArmAnchor, tmpWheelLocal).multiplyScalar(0.5);
      link.armMesh.position.copy(tmpMid);
      link.armMesh.scale.set(1, 1, armLen);
      link.armMesh.quaternion.setFromUnitVectors(zAxis, tmpDir.divideScalar(armLen));

      // Coil-over shock absorber (red cylinder along Y axis)
      tmpDir.subVectors(tmpWheelLocal, link.chassisCoilAnchor);
      const coilLen = Math.max(0.1, tmpDir.length());
      tmpMid.addVectors(link.chassisCoilAnchor, tmpWheelLocal).multiplyScalar(0.5);
      link.coilMesh.position.copy(tmpMid);
      link.coilMesh.scale.set(1, coilLen, 1);
      link.coilMesh.quaternion.setFromUnitVectors(yAxis, tmpDir.divideScalar(coilLen));
    }
  };

  return {
    root,
    bodyGroup,
    wheelMeshes,
    suspensionLinks,
    updateSuspension,
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}

function addLights(c: BuildCtx, zFront: number, zRear: number, yFront: number, yRear: number, xSpread: number, w = 0.34, h = 0.16): void {
  for (const s of [-1, 1]) {
    c.addBox(w, h, 0.08, s * xSpread, yFront, zFront, c.headMat);
    c.addBox(w, h, 0.08, s * xSpread, yRear, zRear, c.tailMat);
    // Soft glowing red taillight halo
    const halo = c.addBox(w * 1.65, h * 1.9, 0.04, s * xSpread, yRear, zRear - 0.04, c.tailHaloMat);
    halo.castShadow = false;
  }
}

function buildBuggy(c: BuildCtx): void {
  // Muscular Baja dune-buggy silhouette inspired by reference!
  c.addBox(1.56, 0.3, 2.9, 0, -0.05, 0.02, c.darkMat);
  c.addBox(1.24, 0.28, 1.55, 0, 0.22, 1.05, c.bodyMat, 0.2);
  c.addBox(1.02, 0.1, 0.78, 0, 0.04, 1.66, c.metalMat, -0.52);
  for (const s of [-1, 1]) {
    c.addBox(0.32, 0.34, 1.9, s * 0.78, 0.18, 0.08, c.bodyMat);
    // Rear cooling fins & side grab bars
    c.addBar(new THREE.Vector3(s * 0.72, 0.32, 0.75), new THREE.Vector3(s * 0.72, 0.32, -0.95), 0.05, c.metalMat);
  }
  c.addBox(1.42, 0.52, 1.18, 0, 0.28, -1.06, c.darkMat);
  c.addBox(1.36, 0.16, 0.85, 0, 0.54, -1.42, c.bodyMat, -0.2);
  // Exposed chrome engine block & twin angled exhaust tips
  c.addBox(0.76, 0.38, 0.65, 0, 0.56, -1.12, c.metalMat);
  for (const s of [-1, 1]) {
    c.addBar(new THREE.Vector3(s * 0.32, 0.44, -1.35), new THREE.Vector3(s * 0.38, 0.56, -1.92), 0.065, c.metalMat);
  }
  // Angled rear-mounted spare tire inside tubular roll cage (iconic Baja look!)
  const spareGeo = c.track(new THREE.CylinderGeometry(0.45, 0.45, 0.3, 14));
  spareGeo.rotateZ(Math.PI / 2);
  const spare = new THREE.Mesh(spareGeo, c.darkMat);
  spare.position.set(0, 0.84, -0.95);
  spare.rotation.x = 0.52;
  spare.castShadow = true;
  c.bodyGroup.add(spare);

  // Sculpted tubular roll cage (painted body color like the reference buggy!)
  for (const s of [-1, 1]) {
    const x = s * 0.66;
    c.addBar(new THREE.Vector3(x, 0.32, 0.92), new THREE.Vector3(x * 0.84, 1.1, 0.24), 0.058, c.bodyMat);
    c.addBar(new THREE.Vector3(x * 0.84, 1.1, 0.24), new THREE.Vector3(x * 0.84, 1.1, -0.68), 0.058, c.bodyMat);
    c.addBar(new THREE.Vector3(x * 0.84, 1.1, -0.68), new THREE.Vector3(x, 0.38, -1.56), 0.058, c.bodyMat);
    // Diagonal X-brace
    c.addBar(new THREE.Vector3(x * 0.84, 1.1, -0.68), new THREE.Vector3(-x * 0.72, 0.38, -1.48), 0.04, c.bodyMat);
  }
  c.addBar(new THREE.Vector3(-0.56, 1.1, 0.24), new THREE.Vector3(0.56, 1.1, 0.24), 0.058, c.bodyMat);
  c.addBar(new THREE.Vector3(-0.56, 1.1, -0.68), new THREE.Vector3(0.56, 1.1, -0.68), 0.058, c.bodyMat);
  c.addBar(new THREE.Vector3(-0.62, 0.38, -1.56), new THREE.Vector3(0.62, 0.38, -1.56), 0.05, c.darkMat);

  // Roof LED light bar
  c.addBox(0.92, 0.12, 0.14, 0, 1.18, 0.24, c.headMat);
  // Twin bucket seats & driver helmet
  for (const s of [-1, 1]) c.addBox(0.42, 0.52, 0.16, s * 0.3, 0.44, -0.22, c.darkMat, -0.2);
  const helmet = new THREE.Mesh(
    c.track(new THREE.IcosahedronGeometry(0.19, 2)),
    c.track(new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.28, metalness: 0.2 }))
  );
  helmet.position.set(0.3, 0.78, -0.14);
  c.bodyGroup.add(helmet);

  addLights(c, 1.78, -1.66, 0.26, 0.46, 0.52, 0.32, 0.14);
}

function buildPickup(c: BuildCtx): void {
  c.addBox(2.08, 0.58, 4.5, 0, 0.14, 0, c.bodyMat);
  c.addBox(1.9, 0.8, 2.08, 0, 0.8, 0.25, c.bodyMat);
  c.addBox(1.74, 0.58, 0.12, 0, 0.8, 1.26, c.glassMat, -0.22);
  c.addBox(1.72, 0.5, 0.1, 0, 0.8, -0.79, c.glassMat);
  for (const s of [-1, 1]) {
    c.addBox(0.08, 0.48, 1.56, s * 0.95, 0.82, 0.22, c.glassMat);
    // Side wing mirrors
    c.addBox(0.24, 0.16, 0.12, s * 1.12, 0.68, 0.98, c.darkMat);
    // Wheel arch flares
    c.addBox(0.16, 0.24, 0.98, s * 1.06, 0.12, 1.52, c.darkMat);
    c.addBox(0.16, 0.24, 0.98, s * 1.06, 0.12, -1.52, c.darkMat);
  }
  c.addBox(1.68, 0.12, 1.5, 0, 0.44, -1.42, c.darkMat);
  for (const s of [-1, 1]) {
    c.addBar(new THREE.Vector3(s * 0.82, 0.44, -0.9), new THREE.Vector3(s * 0.72, 1.18, -0.9), 0.06, c.accentMat);
    c.addBar(new THREE.Vector3(s * 0.72, 1.18, -0.9), new THREE.Vector3(s * 0.82, 0.44, -1.7), 0.055, c.accentMat);
  }
  c.addBar(new THREE.Vector3(-0.72, 1.18, -0.9), new THREE.Vector3(0.72, 1.18, -0.9), 0.06, c.accentMat);
  c.addBox(1.16, 0.14, 0.16, 0, 1.26, 0.96, c.headMat);
  c.addBox(2.14, 0.22, 0.24, 0, 0.05, 2.3, c.darkMat);
  c.addBox(1.52, 0.36, 0.14, 0, 0.28, 2.34, c.metalMat);
  addLights(c, 2.28, -2.26, 0.24, 0.32, 0.74, 0.38, 0.2);
}

function buildMonster(c: BuildCtx): void {
  c.addBox(2.12, 0.44, 4.15, 0, -0.05, 0, c.darkMat);
  c.addBox(2.44, 0.78, 4.7, 0, 0.56, 0, c.bodyMat);
  c.addBox(2.12, 0.92, 2.18, 0, 1.34, 0.15, c.bodyMat);
  c.addBox(1.92, 0.66, 0.12, 0, 1.34, 1.24, c.glassMat, -0.18);
  c.addBox(0.58, 0.06, 4.72, 0, 0.98, 0, c.accentMat);
  c.addBox(0.74, 0.48, 0.88, 0, 1.14, 1.56, c.metalMat);
  for (const s of [-1, 1]) {
    c.addBar(new THREE.Vector3(s * 0.9, 0.92, -0.95), new THREE.Vector3(s * 0.85, 1.76, -0.95), 0.085, c.accentMat);
    c.addBar(new THREE.Vector3(s * 0.85, 1.76, -0.95), new THREE.Vector3(s * 0.9, 0.92, -2.08), 0.08, c.accentMat);
    c.addBar(new THREE.Vector3(s * 1.0, 0.65, -0.85), new THREE.Vector3(s * 1.0, 2.08, -0.85), 0.095, c.metalMat);
  }
  c.addBar(new THREE.Vector3(-0.85, 1.76, -0.95), new THREE.Vector3(0.85, 1.76, -0.95), 0.085, c.accentMat);
  c.addBox(2.46, 0.3, 0.3, 0, 0.36, 2.44, c.accentMat);
  addLights(c, 2.36, -2.36, 0.68, 0.68, 0.88, 0.42, 0.22);
}

function buildRally(c: BuildCtx): void {
  c.addBox(1.88, 0.48, 4.08, 0, 0.1, 0, c.bodyMat);
  c.addBox(1.64, 0.56, 2.02, 0, 0.6, -0.1, c.bodyMat);
  c.addBox(1.5, 0.48, 0.12, 0, 0.6, 0.98, c.glassMat, -0.42);
  c.addBox(1.46, 0.46, 0.1, 0, 0.6, -1.16, c.glassMat, 0.38);
  for (const s of [-1, 1]) c.addBox(0.06, 0.36, 1.48, s * 0.83, 0.62, -0.1, c.glassMat);
  c.addBox(2.06, 0.22, 0.92, 0, 0.06, 1.38, c.accentMat);
  c.addBox(2.06, 0.22, 0.92, 0, 0.06, -1.36, c.accentMat);
  c.addBox(0.56, 0.14, 0.66, 0, 0.4, 1.15, c.darkMat);
  for (const x of [-0.45, -0.15, 0.15, 0.45]) c.addBox(0.2, 0.18, 0.14, x, 0.36, 2.05, c.headMat);
  c.addBox(1.88, 0.09, 0.48, 0, 1.04, -1.84, c.accentMat, -0.1);
  for (const s of [-1, 1]) c.addBox(0.08, 0.68, 0.36, s * 0.68, 0.68, -1.82, c.bodyMat);
  addLights(c, 2.05, -2.05, 0.18, 0.28, 0.68, 0.34, 0.14);
}

function buildCrawler(c: BuildCtx): void {
  c.addBox(1.8, 0.48, 3.74, 0, 0.12, 0, c.bodyMat);
  c.addBox(1.68, 0.82, 1.92, 0, 0.72, -0.05, c.accentMat);
  c.addBox(1.52, 0.56, 0.1, 0, 0.72, 0.94, c.glassMat, -0.1);
  c.addBox(1.54, 0.34, 1.26, 0, 0.42, 1.28, c.bodyMat, 0.08);
  c.addBox(1.92, 0.24, 0.3, 0, 0.16, 1.98, c.darkMat);
  c.addBox(0.56, 0.22, 0.28, 0, 0.32, 2.02, c.metalMat);
  for (const s of [-1, 1]) {
    const x = s * 0.88;
    c.addBar(new THREE.Vector3(x, 0.35, 1.05), new THREE.Vector3(x, 1.18, 0.82), 0.058, c.bodyMat);
    c.addBar(new THREE.Vector3(x, 1.18, 0.82), new THREE.Vector3(x, 1.18, -1.02), 0.058, c.bodyMat);
    c.addBar(new THREE.Vector3(x, 1.18, -1.02), new THREE.Vector3(x, 0.35, -1.78), 0.058, c.bodyMat);
  }
  c.addBar(new THREE.Vector3(-0.88, 1.18, 0.82), new THREE.Vector3(0.88, 1.18, 0.82), 0.058, c.bodyMat);
  c.addBox(1.12, 0.12, 0.14, 0, 1.24, 0.82, c.headMat);
  const spareGeo = c.track(new THREE.CylinderGeometry(0.46, 0.46, 0.28, 14));
  spareGeo.rotateX(Math.PI / 2);
  const spare = new THREE.Mesh(spareGeo, c.darkMat);
  spare.position.set(0, 0.62, -1.98);
  c.bodyGroup.add(spare);
  addLights(c, 1.94, -1.88, 0.38, 0.34, 0.56, 0.26, 0.2);
}

function buildQuad(c: BuildCtx): void {
  c.addBox(1.14, 0.34, 1.88, 0, 0.06, 0, c.accentMat);
  c.addBox(0.88, 0.3, 1.38, 0, 0.34, 0.12, c.bodyMat);
  c.addBox(1.24, 0.16, 0.68, 0, 0.36, 0.68, c.bodyMat, 0.12);
  c.addBox(1.28, 0.16, 0.64, 0, 0.34, -0.74, c.bodyMat, -0.1);
  c.addBar(new THREE.Vector3(-0.56, 0.72, 0.48), new THREE.Vector3(0.56, 0.72, 0.48), 0.048, c.metalMat);
  c.addBar(new THREE.Vector3(0, 0.42, 0.56), new THREE.Vector3(0, 0.72, 0.48), 0.048, c.metalMat);
  c.addBox(0.46, 0.58, 0.34, 0, 0.78, -0.16, c.darkMat, 0.28);
  const helmet = new THREE.Mesh(c.track(new THREE.IcosahedronGeometry(0.22, 2)), c.track(new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.28 })));
  helmet.position.set(0, 1.24, -0.02);
  helmet.castShadow = true;
  c.bodyGroup.add(helmet);
  addLights(c, 0.96, -0.96, 0.42, 0.38, 0.28, 0.2, 0.14);
}

function buildTrophy(c: BuildCtx): void {
  c.addBox(2.4, 0.6, 5.0, 0, 0.2, 0, c.bodyMat);
  c.addBox(2.08, 0.76, 1.92, 0, 0.84, 0.35, c.bodyMat);
  c.addBox(1.9, 0.56, 0.12, 0, 0.84, 1.3, c.glassMat, -0.28);
  for (const s of [-1, 1]) c.addBox(0.08, 0.38, 4.25, s * 1.21, 0.24, 0, c.accentMat);
  const spareGeo = c.track(new THREE.CylinderGeometry(0.52, 0.52, 0.34, 16));
  spareGeo.rotateZ(Math.PI / 2);
  for (const s of [-0.42, 0.42]) {
    const spare = new THREE.Mesh(spareGeo, c.darkMat);
    spare.position.set(s, 0.68, -1.62);
    spare.rotation.x = 0.55;
    c.bodyGroup.add(spare);
  }
  for (const s of [-1, 1]) c.addBar(new THREE.Vector3(s * 0.95, 1.2, -0.6), new THREE.Vector3(s * 0.95, 0.52, -2.4), 0.068, c.darkMat);
  c.addBox(1.4, 0.14, 0.16, 0, 1.28, 1.0, c.headMat);
  c.addBox(2.42, 0.26, 0.28, 0, 0.06, 2.54, c.darkMat);
  addLights(c, 2.5, -2.5, 0.32, 0.42, 0.86, 0.42, 0.2);
}

function buildHauler(c: BuildCtx): void {
  c.addBox(2.4, 0.48, 6.48, 0, 0.05, 0, c.darkMat);
  c.addBox(2.48, 1.48, 2.28, 0, 1.02, 2.02, c.bodyMat);
  c.addBox(2.18, 0.62, 0.14, 0, 1.28, 3.14, c.glassMat, -0.08);
  c.addBox(2.6, 0.46, 0.4, 0, 0.24, 3.26, c.accentMat);
  for (const s of [-1, 1]) c.addBar(new THREE.Vector3(s * 1.18, 0.6, 0.72), new THREE.Vector3(s * 1.18, 2.18, 0.72), 0.115, c.metalMat);
  c.addBox(2.48, 0.28, 3.92, 0, 0.44, -1.25, c.accentMat);
  c.addBox(2.12, 0.96, 1.6, 0, 1.06, -0.55, c.track(new THREE.MeshStandardMaterial({ color: '#9a7b56', roughness: 0.9 })));
  c.addBox(2.08, 0.72, 1.36, 0, 0.94, -2.2, c.track(new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.7 })));
  c.addBox(1.52, 0.16, 0.18, 0, 1.84, 2.75, c.headMat);
  addLights(c, 3.18, -3.24, 0.6, 0.44, 0.88, 0.44, 0.22);
}
