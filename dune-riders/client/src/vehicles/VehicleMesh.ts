import * as THREE from 'three';
import type { VehicleSpec } from '@shared/types';
import type { DesertTextures } from '../world/ProceduralTextures';

export interface SuspensionLink {
  wheelIndex: number;
  armMesh: THREE.Mesh;
  shockMesh: THREE.Mesh;
  coilMesh: THREE.Mesh;
  chassisArmAnchor: THREE.Vector3;
  chassisCoilAnchor: THREE.Vector3;
}

export interface VehicleVisual {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  wheelMeshes: THREE.Group[];
  suspensionLinks: SuspensionLink[];
  contactShadow: THREE.Mesh | null;
  setBraking(braking: boolean): void;
  updateSuspension(
    wheelWorldPositions: Array<{ x: number; y: number; z: number }>,
    groundY?: number
  ): void;
  dispose(): void;
}

interface BuildCtx {
  bodyGroup: THREE.Group;
  bodyMat: THREE.MeshPhysicalMaterial;
  accentMat: THREE.MeshStandardMaterial;
  darkMat: THREE.MeshStandardMaterial;
  metalMat: THREE.MeshStandardMaterial;
  glassMat: THREE.MeshPhysicalMaterial;
  headMat: THREE.MeshStandardMaterial;
  tailMat: THREE.MeshStandardMaterial;
  tailHaloMat: THREE.MeshBasicMaterial;
  extrudeSide(pts: Array<[number, number]>, width: number, mat: THREE.Material, yOffset?: number, bevel?: number): THREE.Mesh;
  addTube(pts: THREE.Vector3[], radius: number, mat: THREE.Material, segs?: number): THREE.Mesh;
  addBox(w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, rx?: number): THREE.Mesh;
  addSpareWheel(x: number, y: number, z: number, r: number, w: number, rx?: number, ry?: number): void;
  track<T extends { dispose(): void }>(item: T): T;
}

/** Creates a genuine wound helical coil-over spring geometry along Y [0..1]. */
function createCoilSpringGeometry(turns = 6.5, coilRadius = 0.085, wireRadius = 0.022): THREE.TubeGeometry {
  const pts: THREE.Vector3[] = [];
  const samples = 54;
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const angle = t * turns * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(angle) * coilRadius, t - 0.5, Math.sin(angle) * coilRadius));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.TubeGeometry(curve, samples, wireRadius, 6, false);
}

/** Creates a sculpted, rounded off-road tire carcass profile using LatheGeometry (axis = X). */
function createTireCarcassGeometry(radius: number, width: number): THREE.LatheGeometry {
  const hw = width * 0.5;
  const ir = radius * 0.55;
  const sr = radius * 0.88;
  const pts = [
    new THREE.Vector2(ir, -hw * 0.82),
    new THREE.Vector2(sr, -hw * 0.96),
    new THREE.Vector2(radius * 0.97, -hw * 0.84),
    new THREE.Vector2(radius, -hw * 0.52),
    new THREE.Vector2(radius * 1.015, 0),
    new THREE.Vector2(radius, hw * 0.52),
    new THREE.Vector2(radius * 0.97, hw * 0.84),
    new THREE.Vector2(sr, hw * 0.96),
    new THREE.Vector2(ir, hw * 0.82),
  ];
  const geo = new THREE.LatheGeometry(pts, 28);
  geo.rotateZ(Math.PI / 2); // Align rotational axis with X (axle)
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates contoured, clearcoat-painted off-road vehicles with beveled ExtrudeGeometry hulls,
 * curved CatmullRom tubular cages, real helical coil-over suspension springs, LatheGeometry tires,
 * reactive LED brake lights, and grounded contact-AO shadow blobs.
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
      roughness: 0.24,
      metalness: 0.45,
      clearcoat: 1.0,
      clearcoatRoughness: 0.12,
      reflectivity: 1.0,
    })
  );
  const accentMat = track(new THREE.MeshStandardMaterial({ color: spec.accentColor, roughness: 0.42, metalness: 0.52 }));
  const darkMat = track(new THREE.MeshStandardMaterial({ color: '#171a21', roughness: 0.78, metalness: 0.22 }));
  const metalMat = track(new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.18, metalness: 0.92 }));
  const glassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: '#111827',
      roughness: 0.04,
      metalness: 0.88,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
    })
  );
  const headMat = track(new THREE.MeshStandardMaterial({ color: '#fffde8', emissive: '#ffebb0', emissiveIntensity: 2.2 }));
  const tailMat = track(new THREE.MeshStandardMaterial({ color: '#ff3b30', emissive: '#ff1c10', emissiveIntensity: 1.8 }));
  const tailHaloMat = track(
    new THREE.MeshBasicMaterial({ color: '#ff2b1c', transparent: true, opacity: 0.22, depthWrite: false })
  );

  // Extrudes a side-profile silhouette [z, y] symmetrically along X with smooth beveled edges!
  const extrudeSide = (
    pts: Array<[number, number]>,
    width: number,
    mat: THREE.Material,
    yOffset = 0,
    bevel = 0.08
  ) => {
    const shape = new THREE.Shape();
    shape.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
    shape.closePath();

    const innerDepth = Math.max(0.05, width - bevel * 2);
    const geo = track(
      new THREE.ExtrudeGeometry(shape, {
        depth: innerDepth,
        bevelEnabled: bevel > 0,
        bevelSegments: 3,
        bevelSize: bevel,
        bevelThickness: bevel,
      })
    );
    // Extrude places shape in XY, depth along +Z -> map shape X to world +Z, depth to X
    geo.translate(0, 0, -innerDepth / 2);
    geo.rotateY(-Math.PI / 2);
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = yOffset;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    bodyGroup.add(mesh);
    return mesh;
  };

  const addTube = (pts: THREE.Vector3[], radius: number, mat: THREE.Material, segs = 18) => {
    const curve = new THREE.CatmullRomCurve3(pts);
    const geo = track(new THREE.TubeGeometry(curve, segs, radius, 8, false));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    bodyGroup.add(mesh);
    return mesh;
  };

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

  const addSpareWheel = (x: number, y: number, z: number, r: number, w: number, rx = 0, ry = 0) => {
    const geo = track(createTireCarcassGeometry(r, w));
    const mesh = new THREE.Mesh(geo, darkMat);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, 0);
    mesh.castShadow = true;
    bodyGroup.add(mesh);
  };

  const ctx: BuildCtx = {
    bodyGroup, bodyMat, accentMat, darkMat, metalMat, glassMat, headMat, tailMat, tailHaloMat,
    extrudeSide, addTube, addBox, addSpareWheel, track,
  };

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

  // Sculpted LatheGeometry off-road wheels with deep-dish beadlock rims & brake discs
  const tireMat = track(
    new THREE.MeshStandardMaterial({
      color: '#191b20',
      bumpMap: textures?.treadBump,
      bumpScale: 0.16,
      roughness: 0.86,
      metalness: 0.1,
    })
  );
  const barrelMat = track(new THREE.MeshStandardMaterial({ color: '#1e232c', roughness: 0.3, metalness: 0.78 }));
  const beadMat = track(new THREE.MeshStandardMaterial({ color: spec.bodyColor, roughness: 0.28, metalness: 0.65 }));
  const discMat = track(new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.22, metalness: 0.9 }));
  const caliperMat = track(new THREE.MeshStandardMaterial({ color: '#e11d48', roughness: 0.35, metalness: 0.5 }));

  const wheelMeshes: THREE.Group[] = spec.wheels.map((w) => {
    const wg = new THREE.Group();

    const carcassGeo = track(createTireCarcassGeometry(w.radius, w.width));
    const tire = new THREE.Mesh(carcassGeo, tireMat);
    tire.castShadow = true;
    tire.receiveShadow = true;
    wg.add(tire);

    // Side knobby shoulder blocks wrapping tire circumference
    const lugGeo = track(new THREE.BoxGeometry(w.width * 0.92, Math.max(0.055, w.radius * 0.13), Math.max(0.075, w.radius * 0.17)));
    const lugCount = 12;
    for (let i = 0; i < lugCount; i++) {
      const a = (i / lugCount) * Math.PI * 2;
      const lug = new THREE.Mesh(lugGeo, tireMat);
      lug.position.set(0, Math.sin(a) * (w.radius - 0.005), Math.cos(a) * (w.radius - 0.005));
      lug.rotation.x = -a;
      wg.add(lug);
    }

    // Recessed rim barrel + beadlock ring + 5-spoke star + brake rotor/caliper
    const rimGeo = track(new THREE.CylinderGeometry(w.radius * 0.56, w.radius * 0.56, w.width * 0.66, 20));
    rimGeo.rotateZ(Math.PI / 2);
    wg.add(new THREE.Mesh(rimGeo, barrelMat));

    const beadGeo = track(new THREE.TorusGeometry(w.radius * 0.52, w.radius * 0.048, 8, 22));
    beadGeo.rotateY(Math.PI / 2);
    for (const s of [-1, 1]) {
      const ring = new THREE.Mesh(beadGeo, beadMat);
      ring.position.x = s * (w.width * 0.36);
      wg.add(ring);
    }

    const spokeGeo = track(new THREE.BoxGeometry(w.width * 0.72, w.radius * 0.95, Math.max(0.05, w.radius * 0.13)));
    for (let i = 0; i < 3; i++) {
      const sp = new THREE.Mesh(spokeGeo, discMat);
      sp.rotation.x = (i / 3) * Math.PI;
      wg.add(sp);
    }

    const discGeo = track(new THREE.CylinderGeometry(w.radius * 0.36, w.radius * 0.36, w.width * 0.24, 16));
    discGeo.rotateZ(Math.PI / 2);
    wg.add(new THREE.Mesh(discGeo, discMat));

    const calGeo = track(new THREE.BoxGeometry(w.width * 0.28, w.radius * 0.2, w.radius * 0.16));
    const cal = new THREE.Mesh(calGeo, caliperMat);
    cal.position.set(0, w.radius * 0.24, w.radius * 0.12);
    wg.add(cal);

    return wg;
  });

  // Live articulated A-arm control arms + chrome shock piston + wound HELICAL red coil spring!
  const armMat = track(new THREE.MeshStandardMaterial({ color: '#242934', roughness: 0.4, metalness: 0.78 }));
  const coilMat = track(new THREE.MeshStandardMaterial({ color: '#e11d48', roughness: 0.26, metalness: 0.62 }));
  const armGeo = track(new THREE.BoxGeometry(0.14, 0.07, 1));
  const shockGeo = track(new THREE.CylinderGeometry(0.036, 0.036, 1, 10));
  const coilGeo = track(createCoilSpringGeometry(6.5, 0.088, 0.022));
  disposables.push(armMat, coilMat, armGeo, shockGeo, coilGeo);

  const suspensionLinks: SuspensionLink[] = spec.wheels.map((w, idx) => {
    const signX = w.offset.x >= 0 ? 1 : -1;
    const armMesh = new THREE.Mesh(armGeo, armMat);
    const shockMesh = new THREE.Mesh(shockGeo, metalMat);
    const coilMesh = new THREE.Mesh(coilGeo, coilMat);
    armMesh.castShadow = true;
    coilMesh.castShadow = true;
    root.add(armMesh, shockMesh, coilMesh);

    return {
      wheelIndex: idx,
      armMesh,
      shockMesh,
      coilMesh,
      chassisArmAnchor: new THREE.Vector3(signX * Math.max(0.28, Math.abs(w.offset.x) * 0.36), w.offset.y - 0.08, w.offset.z),
      chassisCoilAnchor: new THREE.Vector3(signX * Math.max(0.36, Math.abs(w.offset.x) * 0.5), w.offset.y + 0.58, w.offset.z),
    };
  });

  // Grounded Contact-AO shadow blob tucked beneath chassis
  let contactShadow: THREE.Mesh | null = null;
  if (textures?.contactShadow) {
    const shadowGeo = track(new THREE.PlaneGeometry(spec.chassisHalfExtents.x * 2.9, spec.chassisHalfExtents.z * 2.45));
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = track(
      new THREE.MeshBasicMaterial({
        map: textures.contactShadow,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      })
    );
    contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
    contactShadow.position.y = -0.35;
    root.add(contactShadow);
  }

  const tmpWheelLocal = new THREE.Vector3();
  const tmpDir = new THREE.Vector3();
  const tmpMid = new THREE.Vector3();
  const zAxis = new THREE.Vector3(0, 0, 1);
  const yAxis = new THREE.Vector3(0, 1, 0);
  const invRootMat = new THREE.Matrix4();

  const updateSuspension = (
    wheelWorldPositions: Array<{ x: number; y: number; z: number }>,
    groundY?: number
  ) => {
    root.updateMatrixWorld();
    invRootMat.copy(root.matrixWorld).invert();

    for (const link of suspensionLinks) {
      const wp = wheelWorldPositions[link.wheelIndex];
      if (!wp) continue;
      tmpWheelLocal.set(wp.x, wp.y, wp.z).applyMatrix4(invRootMat);

      // Control arm
      tmpDir.subVectors(tmpWheelLocal, link.chassisArmAnchor);
      const armLen = Math.max(0.1, tmpDir.length());
      tmpMid.addVectors(link.chassisArmAnchor, tmpWheelLocal).multiplyScalar(0.5);
      link.armMesh.position.copy(tmpMid);
      link.armMesh.scale.set(1, 1, armLen);
      link.armMesh.quaternion.setFromUnitVectors(zAxis, tmpDir.divideScalar(armLen));

      // Shock piston + helical coil spring
      tmpDir.subVectors(tmpWheelLocal, link.chassisCoilAnchor);
      const coilLen = Math.max(0.12, tmpDir.length());
      tmpMid.addVectors(link.chassisCoilAnchor, tmpWheelLocal).multiplyScalar(0.5);
      const unitDir = tmpDir.divideScalar(coilLen);

      link.shockMesh.position.copy(tmpMid);
      link.shockMesh.scale.set(1, coilLen, 1);
      link.shockMesh.quaternion.setFromUnitVectors(yAxis, unitDir);

      link.coilMesh.position.copy(tmpMid);
      link.coilMesh.scale.set(1, coilLen * 0.72, 1);
      link.coilMesh.quaternion.setFromUnitVectors(yAxis, unitDir);
    }

    if (contactShadow && groundY !== undefined) {
      const distToGround = Math.max(0.1, root.position.y - groundY);
      const fade = Math.max(0.08, 1 - (distToGround - 0.8) / 6.0);
      (contactShadow.material as THREE.MeshBasicMaterial).opacity = fade * 0.72;
      contactShadow.position.y = Math.min(-0.18, groundY - root.position.y + 0.09);
    }
  };

  const setBraking = (braking: boolean) => {
    tailMat.emissiveIntensity = braking ? 4.2 : 1.75;
    tailHaloMat.opacity = braking ? 0.5 : 0.18;
  };

  return {
    root,
    bodyGroup,
    wheelMeshes,
    suspensionLinks,
    contactShadow,
    setBraking,
    updateSuspension,
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}

function addLights(c: BuildCtx, zFront: number, zRear: number, yFront: number, yRear: number, xSpread: number, w = 0.34, h = 0.15): void {
  for (const s of [-1, 1]) {
    c.addBox(w, h, 0.08, s * xSpread, yFront, zFront, c.headMat);
    c.addBox(w, h, 0.08, s * xSpread, yRear, zRear, c.tailMat);
    const halo = c.addBox(w * 1.9, h * 2.4, 0.03, s * xSpread, yRear, zRear - 0.05, c.tailHaloMat);
    halo.castShadow = false;
  }
}

function buildBuggy(c: BuildCtx): void {
  // Sculpted beveled Baja sandrail tub & swept nose
  c.extrudeSide(
    [
      [-1.58, -0.04], [1.62, -0.04], [1.86, 0.18], [1.46, 0.36],
      [0.82, 0.42], [0.22, 0.24], [-0.55, 0.24], [-0.95, 0.48], [-1.62, 0.46],
    ],
    1.56, c.darkMat, -0.02, 0.09
  );
  // Painted curved side body panels & nose hood
  c.extrudeSide(
    [[0.42, 0.18], [1.74, 0.14], [1.54, 0.36], [0.76, 0.48]],
    1.28, c.bodyMat, 0.02, 0.08
  );
  for (const s of [-1, 1]) {
    const pod = c.extrudeSide([[-0.88, 0.12], [0.85, 0.12], [0.95, 0.36], [-0.72, 0.42]], 0.26, c.bodyMat, 0.02, 0.06);
    pod.position.x = s * 0.72;
  }
  // Curved front skid plate & bullbar hoop
  c.addTube(
    [new THREE.Vector3(-0.62, 0.16, 1.72), new THREE.Vector3(-0.46, 0.46, 1.9), new THREE.Vector3(0.46, 0.46, 1.9), new THREE.Vector3(0.62, 0.16, 1.72)],
    0.048, c.darkMat
  );
  c.addBox(1.04, 0.08, 0.68, 0, 0.04, 1.66, c.metalMat, -0.5);

  // Smooth continuous CatmullRom tubular Baja roll cage
  for (const s of [-1, 1]) {
    const x = s * 0.64;
    c.addTube([
      new THREE.Vector3(x, 0.32, 0.96),
      new THREE.Vector3(x * 0.86, 0.98, 0.36),
      new THREE.Vector3(x * 0.82, 1.12, -0.18),
      new THREE.Vector3(x * 0.82, 1.06, -0.78),
      new THREE.Vector3(x * 0.96, 0.56, -1.58),
    ], 0.056, c.bodyMat, 24);
    // Diagonal structural rear brace
    c.addTube([new THREE.Vector3(x * 0.82, 1.06, -0.78), new THREE.Vector3(-x * 0.72, 0.4, -1.46)], 0.036, c.bodyMat, 8);
  }
  c.addTube([new THREE.Vector3(-0.54, 1.12, 0.2), new THREE.Vector3(0.54, 1.12, 0.2)], 0.056, c.bodyMat, 8);
  c.addTube([new THREE.Vector3(-0.54, 1.06, -0.78), new THREE.Vector3(0.54, 1.06, -0.78)], 0.056, c.bodyMat, 8);
  c.addTube([new THREE.Vector3(-0.66, 0.52, -1.62), new THREE.Vector3(0.66, 0.52, -1.62)], 0.052, c.darkMat, 8);

  // Exposed chrome V6 engine block & twin angled exhaust tips
  c.addBox(0.76, 0.36, 0.68, 0, 0.54, -1.16, c.metalMat);
  for (const s of [-1, 1]) {
    c.addTube([new THREE.Vector3(s * 0.28, 0.52, -1.3), new THREE.Vector3(s * 0.38, 0.46, -1.94)], 0.068, c.metalMat, 10);
  }
  // Angled full-size rear spare tire strapped inside rear cage
  c.addSpareWheel(0, 0.86, -0.96, 0.44, 0.3, 0.52, Math.PI / 2);

  // Roof LED light bar + seats + sleek racing helmet
  c.addBox(0.96, 0.11, 0.14, 0, 1.18, 0.24, c.headMat);
  for (const s of [-1, 1]) c.addBox(0.42, 0.54, 0.16, s * 0.3, 0.44, -0.22, c.darkMat, -0.22);
  const helmet = new THREE.Mesh(
    c.track(new THREE.SphereGeometry(0.19, 18, 14)),
    c.track(new THREE.MeshPhysicalMaterial({ color: '#f8fafc', roughness: 0.18, clearcoat: 1.0 }))
  );
  helmet.position.set(0.3, 0.8, -0.14);
  c.bodyGroup.add(helmet);

  addLights(c, 1.78, -1.66, 0.26, 0.48, 0.52, 0.34, 0.13);
}

function buildPickup(c: BuildCtx): void {
  // Sculpted beveled crew-cab pickup profile!
  c.extrudeSide(
    [
      [-2.26, 0.04], [2.28, 0.04], [2.36, 0.44], [1.95, 0.58], [1.28, 0.64],
      [0.84, 1.24], [-0.66, 1.26], [-0.84, 0.62], [-2.22, 0.6],
    ],
    2.06, c.bodyMat, -0.02, 0.12
  );
  // Tinted windshield, rear glass, side windows
  c.addBox(1.76, 0.58, 0.1, 0, 0.94, 1.06, c.glassMat, -0.62);
  c.addBox(1.74, 0.52, 0.09, 0, 0.94, -0.76, c.glassMat, 0.22);
  for (const s of [-1, 1]) {
    c.addBox(0.08, 0.46, 1.38, s * 0.99, 0.94, 0.06, c.glassMat);
    c.addBox(0.26, 0.14, 0.12, s * 1.15, 0.72, 0.92, c.darkMat);
    c.addBox(0.18, 0.26, 1.02, s * 1.07, 0.16, 1.52, c.darkMat);
    c.addBox(0.18, 0.26, 1.02, s * 1.07, 0.16, -1.52, c.darkMat);
  }
  // Curved bed rollbar & spare tire + chrome grille & bullbar
  c.addTube([
    new THREE.Vector3(-0.82, 0.58, -1.78),
    new THREE.Vector3(-0.78, 1.22, -0.96),
    new THREE.Vector3(0.78, 1.22, -0.96),
    new THREE.Vector3(0.82, 0.58, -1.78),
  ], 0.062, c.accentMat, 20);
  c.addBox(1.18, 0.12, 0.15, 0, 1.3, 0.78, c.headMat);
  c.addBox(1.56, 0.34, 0.12, 0, 0.32, 2.34, c.metalMat);
  c.addTube([new THREE.Vector3(-0.92, 0.08, 2.32), new THREE.Vector3(-0.76, 0.52, 2.42), new THREE.Vector3(0.76, 0.52, 2.42), new THREE.Vector3(0.92, 0.08, 2.32)], 0.065, c.darkMat);
  addLights(c, 2.32, -2.26, 0.32, 0.38, 0.78, 0.36, 0.2);
}

function buildMonster(c: BuildCtx): void {
  // Muscular lifted Baja Monster Truck profile
  c.extrudeSide(
    [
      [-2.35, 0.25], [2.36, 0.25], [2.46, 0.85], [1.22, 0.96],
      [0.86, 1.72], [-0.74, 1.74], [-0.94, 0.96], [-2.32, 0.92],
    ],
    2.4, c.bodyMat, 0.02, 0.14
  );
  c.addBox(2.04, 0.64, 0.12, 0, 1.36, 1.06, c.glassMat, -0.45);
  c.addBox(0.56, 0.06, 4.72, 0, 1.0, 0, c.accentMat);
  // Chrome supercharger blower + curved vertical exhaust stacks + heavy tubular frame
  c.addBox(0.76, 0.46, 0.92, 0, 1.18, 1.56, c.metalMat);
  c.addBox(2.0, 0.32, 3.85, 0, -0.02, 0, c.darkMat);
  for (const s of [-1, 1]) {
    c.addTube([new THREE.Vector3(s * 0.98, 0.72, -0.9), new THREE.Vector3(s * 1.02, 1.98, -0.92), new THREE.Vector3(s * 1.14, 2.18, -1.1)], 0.095, c.metalMat, 14);
    c.addTube([new THREE.Vector3(s * 0.88, 0.96, -1.96), new THREE.Vector3(s * 0.84, 1.76, -0.94)], 0.08, c.accentMat, 10);
  }
  c.addTube([new THREE.Vector3(-0.84, 1.76, -0.94), new THREE.Vector3(0.84, 1.76, -0.94)], 0.08, c.accentMat, 8);
  addLights(c, 2.42, -2.35, 0.66, 0.72, 0.88, 0.42, 0.22);
}

function buildRally(c: BuildCtx): void {
  // Sleek aerodynamic WRC coupe silhouette with beveled edges!
  c.extrudeSide(
    [
      [-2.02, -0.04], [2.04, -0.04], [2.1, 0.28], [1.45, 0.46],
      [0.86, 0.9], [-0.46, 0.92], [-1.32, 0.5], [-2.02, 0.46],
    ],
    1.88, c.bodyMat, -0.02, 0.11
  );
  c.addBox(1.56, 0.52, 0.1, 0, 0.72, 1.1, c.glassMat, -0.82);
  c.addBox(1.5, 0.52, 0.1, 0, 0.7, -0.92, c.glassMat, 0.92);
  for (const s of [-1, 1]) c.addBox(0.06, 0.34, 1.4, s * 0.86, 0.68, 0.05, c.glassMat);
  // Widebody fender flares & hood scoop
  c.addBox(2.08, 0.22, 0.88, 0, 0.08, 1.38, c.accentMat);
  c.addBox(2.08, 0.22, 0.88, 0, 0.08, -1.36, c.accentMat);
  c.addBox(0.56, 0.14, 0.64, 0, 0.46, 1.16, c.darkMat);
  for (const x of [-0.42, -0.14, 0.14, 0.42]) c.addBox(0.18, 0.18, 0.14, x, 0.36, 2.08, c.headMat);
  // Swept WRC dual-blade rear wing
  c.addBox(1.9, 0.08, 0.48, 0, 1.04, -1.84, c.accentMat, -0.12);
  for (const s of [-1, 1]) c.addBox(0.08, 0.62, 0.38, s * 0.68, 0.72, -1.82, c.bodyMat);
  addLights(c, 2.08, -2.04, 0.2, 0.32, 0.68, 0.34, 0.14);
}

function buildCrawler(c: BuildCtx): void {
  // Compact aggressive rock-crawling Jeep/Bronco profile with exo-cage
  c.extrudeSide(
    [
      [-1.84, 0.06], [1.88, 0.06], [1.92, 0.56], [1.0, 0.62],
      [0.74, 1.2], [-0.88, 1.2], [-1.02, 0.62], [-1.84, 0.58],
    ],
    1.76, c.bodyMat, 0.0, 0.1
  );
  c.addBox(1.52, 0.52, 0.1, 0, 0.9, 0.88, c.glassMat, -0.4);
  for (const s of [-1, 1]) {
    const x = s * 0.9;
    c.addTube([
      new THREE.Vector3(x, 0.38, 1.05),
      new THREE.Vector3(x, 1.26, 0.74),
      new THREE.Vector3(x, 1.26, -0.96),
      new THREE.Vector3(x, 0.38, -1.8),
    ], 0.056, c.accentMat, 20);
  }
  c.addTube([new THREE.Vector3(-0.9, 1.26, 0.74), new THREE.Vector3(0.9, 1.26, 0.74)], 0.056, c.accentMat, 8);
  c.addBox(1.16, 0.12, 0.14, 0, 1.32, 0.74, c.headMat);
  c.addSpareWheel(0, 0.64, -1.96, 0.46, 0.28, Math.PI / 2, 0);
  c.addBox(1.94, 0.24, 0.3, 0, 0.16, 1.98, c.darkMat);
  addLights(c, 1.92, -1.86, 0.4, 0.36, 0.56, 0.26, 0.18);
}

function buildQuad(c: BuildCtx): void {
  // Sculpted sport ATV fairings + rider leaning forward
  c.extrudeSide(
    [[-0.96, 0.08], [0.96, 0.08], [1.04, 0.42], [0.46, 0.52], [-0.45, 0.46], [-0.94, 0.48]],
    1.16, c.bodyMat, 0.02, 0.1
  );
  c.addTube([new THREE.Vector3(-0.56, 0.76, 0.46), new THREE.Vector3(0, 0.72, 0.52), new THREE.Vector3(0.56, 0.76, 0.46)], 0.045, c.metalMat, 12);
  c.addBox(0.46, 0.62, 0.32, 0, 0.84, -0.14, c.darkMat, 0.32);
  const helmet = new THREE.Mesh(
    c.track(new THREE.SphereGeometry(0.22, 18, 14)),
    c.track(new THREE.MeshPhysicalMaterial({ color: '#f8fafc', roughness: 0.18, clearcoat: 1.0 }))
  );
  helmet.position.set(0, 1.28, 0.02);
  helmet.castShadow = true;
  c.bodyGroup.add(helmet);
  addLights(c, 1.02, -0.96, 0.34, 0.38, 0.28, 0.2, 0.14);
}

function buildTrophy(c: BuildCtx): void {
  // Wide sculpted Baja Trophy Truck with sloped fastback tube rear & twin spares!
  c.extrudeSide(
    [
      [-2.48, 0.06], [2.48, 0.06], [2.58, 0.58], [1.34, 0.68],
      [0.88, 1.26], [-0.62, 1.28], [-1.05, 0.72], [-2.42, 0.6],
    ],
    2.36, c.bodyMat, 0.02, 0.14
  );
  c.addBox(1.94, 0.56, 0.12, 0, 0.96, 1.12, c.glassMat, -0.58);
  for (const s of [-1, 1]) {
    c.addBox(0.08, 0.38, 4.2, s * 1.2, 0.32, 0, c.accentMat);
    c.addTube([new THREE.Vector3(s * 0.96, 1.26, -0.6), new THREE.Vector3(s * 0.98, 0.54, -2.42)], 0.068, c.darkMat, 12);
  }
  c.addSpareWheel(-0.42, 0.74, -1.62, 0.52, 0.34, 0.55, Math.PI / 2);
  c.addSpareWheel(0.42, 0.74, -1.62, 0.52, 0.34, 0.55, Math.PI / 2);
  c.addBox(1.42, 0.14, 0.16, 0, 1.32, 0.92, c.headMat);
  addLights(c, 2.54, -2.46, 0.36, 0.42, 0.86, 0.42, 0.2);
}

function buildHauler(c: BuildCtx): void {
  // Armored 6x6 expedition cab + heavy flatbed deck + twin vertical exhaust stacks
  c.extrudeSide(
    [
      [0.72, 0.12], [3.26, 0.12], [3.32, 0.9], [3.08, 1.72],
      [0.88, 1.76], [0.72, 1.4],
    ],
    2.44, c.bodyMat, 0.06, 0.12
  );
  c.addBox(2.4, 0.46, 6.45, 0, 0.05, 0, c.darkMat);
  c.addBox(2.14, 0.6, 0.12, 0, 1.32, 3.22, c.glassMat, -0.18);
  c.addBox(2.6, 0.44, 0.4, 0, 0.28, 3.3, c.accentMat);
  for (const s of [-1, 1]) {
    c.addTube([new THREE.Vector3(s * 1.18, 0.58, 0.68), new THREE.Vector3(s * 1.2, 2.08, 0.68), new THREE.Vector3(s * 1.3, 2.28, 0.54)], 0.11, c.metalMat, 14);
  }
  c.addBox(2.46, 0.28, 3.92, 0, 0.44, -1.25, c.accentMat);
  c.addBox(2.1, 0.98, 1.62, 0, 1.06, -0.55, c.track(new THREE.MeshStandardMaterial({ color: '#9a7b56', roughness: 0.9 })));
  c.addBox(2.08, 0.74, 1.36, 0, 0.94, -2.2, c.track(new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.7 })));
  c.addBox(1.56, 0.16, 0.18, 0, 1.88, 2.75, c.headMat);
  addLights(c, 3.28, -3.22, 0.62, 0.44, 0.88, 0.44, 0.22);
}
