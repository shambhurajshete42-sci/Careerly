import * as THREE from 'three';
import type { VehicleSpec } from '@shared/types';

export interface VehicleVisual {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  wheelMeshes: THREE.Group[];
  dispose(): void;
}

/**
 * Low-poly procedural Dune Buggy mesh aligned with Rapier's local frame:
 * +Z forward, +Y up, +X left, -X right.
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

  const bodyMat = track(
    new THREE.MeshStandardMaterial({
      color: spec.bodyColor,
      roughness: 0.42,
      metalness: 0.22,
      flatShading: true,
    })
  );
  const frameMat = track(
    new THREE.MeshStandardMaterial({
      color: spec.accentColor,
      roughness: 0.55,
      metalness: 0.45,
      flatShading: true,
    })
  );
  const seatMat = track(new THREE.MeshStandardMaterial({ color: '#1b1d22', roughness: 0.85 }));
  const metalMat = track(new THREE.MeshStandardMaterial({ color: '#cfd6de', roughness: 0.28, metalness: 0.78 }));
  const headLightMat = track(
    new THREE.MeshStandardMaterial({ color: '#fff7d1', emissive: '#ffe89e', emissiveIntensity: 1.5 })
  );
  const tailLightMat = track(
    new THREE.MeshStandardMaterial({ color: '#ff3b30', emissive: '#d61f15', emissiveIntensity: 1.25 })
  );

  // Lower tub / floorpan
  const tubGeo = track(new THREE.BoxGeometry(1.52, 0.32, 2.75));
  const tub = new THREE.Mesh(tubGeo, frameMat);
  tub.position.set(0, -0.05, 0.02);
  tub.castShadow = true;
  tub.receiveShadow = true;
  bodyGroup.add(tub);

  // Sloped front nose hood (+Z)
  const noseGeo = track(new THREE.BoxGeometry(1.18, 0.32, 1.48));
  const nose = new THREE.Mesh(noseGeo, bodyMat);
  nose.position.set(0, 0.22, 1.05);
  nose.rotation.x = 0.22;
  nose.castShadow = true;
  bodyGroup.add(nose);

  // Nose skid plate
  const skidGeo = track(new THREE.BoxGeometry(0.95, 0.1, 0.72));
  const skid = new THREE.Mesh(skidGeo, metalMat);
  skid.position.set(0, 0.02, 1.62);
  skid.rotation.x = -0.5;
  bodyGroup.add(skid);

  // Side body pods
  const sideGeo = track(new THREE.BoxGeometry(0.32, 0.36, 1.85));
  for (const side of [-1, 1]) {
    const pod = new THREE.Mesh(sideGeo, bodyMat);
    pod.position.set(side * 0.76, 0.16, 0.08);
    pod.castShadow = true;
    bodyGroup.add(pod);
  }

  // Rear engine deck (-Z)
  const rearGeo = track(new THREE.BoxGeometry(1.36, 0.56, 1.15));
  const rearDeck = new THREE.Mesh(rearGeo, bodyMat);
  rearDeck.position.set(0, 0.25, -1.06);
  rearDeck.castShadow = true;
  bodyGroup.add(rearDeck);

  // Exposed engine block & twin exhaust pipes
  const engineGeo = track(new THREE.BoxGeometry(0.76, 0.38, 0.65));
  const engine = new THREE.Mesh(engineGeo, metalMat);
  engine.position.set(0, 0.62, -1.16);
  engine.castShadow = true;
  bodyGroup.add(engine);

  const pipeGeo = track(new THREE.CylinderGeometry(0.06, 0.075, 0.85, 6));
  pipeGeo.rotateX(Math.PI * 0.42);
  for (const side of [-1, 1]) {
    const pipe = new THREE.Mesh(pipeGeo, metalMat);
    pipe.position.set(side * 0.28, 0.66, -1.62);
    bodyGroup.add(pipe);
  }

  // Roll cage pillars & roof bar
  const barGeo = track(new THREE.CylinderGeometry(0.055, 0.055, 1, 6));
  const addBar = (p1: THREE.Vector3, p2: THREE.Vector3) => {
    const dir = new THREE.Vector3().subVectors(p2, p1);
    const len = dir.length();
    const bar = new THREE.Mesh(barGeo, frameMat);
    bar.scale.set(1, len, 1);
    bar.position.addVectors(p1, p2).multiplyScalar(0.5);
    bar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    bar.castShadow = true;
    bodyGroup.add(bar);
  };

  for (const side of [-1, 1]) {
    const x = side * 0.64;
    const frontLow = new THREE.Vector3(x, 0.34, 0.88);
    const frontTop = new THREE.Vector3(x * 0.82, 1.06, 0.25);
    const rearTop = new THREE.Vector3(x * 0.82, 1.06, -0.68);
    const rearLow = new THREE.Vector3(x, 0.36, -1.45);
    addBar(frontLow, frontTop);
    addBar(frontTop, rearTop);
    addBar(rearTop, rearLow);
  }
  addBar(new THREE.Vector3(-0.52, 1.06, 0.25), new THREE.Vector3(0.52, 1.06, 0.25));
  addBar(new THREE.Vector3(-0.52, 1.06, -0.68), new THREE.Vector3(0.52, 1.06, -0.68));

  // Roof light bar
  const roofLightGeo = track(new THREE.BoxGeometry(0.82, 0.12, 0.12));
  const roofLight = new THREE.Mesh(roofLightGeo, headLightMat);
  roofLight.position.set(0, 1.15, 0.25);
  bodyGroup.add(roofLight);

  // Twin bucket seats & simple driver helmet
  const seatGeo = track(new THREE.BoxGeometry(0.46, 0.56, 0.18));
  for (const side of [-1, 1]) {
    const seat = new THREE.Mesh(seatGeo, seatMat);
    seat.position.set(side * 0.32, 0.42, -0.28);
    seat.rotation.x = -0.2;
    bodyGroup.add(seat);
  }
  const helmetGeo = track(new THREE.IcosahedronGeometry(0.19, 1));
  const helmetMat = track(new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.35 }));
  const helmet = new THREE.Mesh(helmetGeo, helmetMat);
  helmet.position.set(0.32, 0.78, -0.18);
  bodyGroup.add(helmet);

  // Rear spoiler wing
  const wingGeo = track(new THREE.BoxGeometry(1.62, 0.08, 0.42));
  const wing = new THREE.Mesh(wingGeo, bodyMat);
  wing.position.set(0, 1.02, -1.56);
  wing.rotation.x = -0.18;
  wing.castShadow = true;
  bodyGroup.add(wing);
  const strutGeo = track(new THREE.BoxGeometry(0.08, 0.48, 0.28));
  for (const side of [-1, 1]) {
    const strut = new THREE.Mesh(strutGeo, frameMat);
    strut.position.set(side * 0.46, 0.78, -1.48);
    bodyGroup.add(strut);
  }

  // Front bumper, headlights, rear taillights
  const bumperGeo = track(new THREE.BoxGeometry(1.48, 0.14, 0.18));
  const bumper = new THREE.Mesh(bumperGeo, frameMat);
  bumper.position.set(0, 0.14, 1.82);
  bodyGroup.add(bumper);

  const headGeo = track(new THREE.BoxGeometry(0.28, 0.14, 0.08));
  for (const side of [-1, 1]) {
    const hl = new THREE.Mesh(headGeo, headLightMat);
    hl.position.set(side * 0.46, 0.26, 1.76);
    bodyGroup.add(hl);

    const tl = new THREE.Mesh(headGeo, tailLightMat);
    tl.position.set(side * 0.46, 0.38, -1.66);
    bodyGroup.add(tl);
  }

  // Wheels (positioned independently in world space each physics frame from Rapier controller)
  const tireMat = track(new THREE.MeshStandardMaterial({ color: '#1f2226', roughness: 0.9, flatShading: true }));
  const rimMat = track(new THREE.MeshStandardMaterial({ color: spec.bodyColor, roughness: 0.4, metalness: 0.45 }));
  const hubMat = track(new THREE.MeshStandardMaterial({ color: '#e5e7eb', roughness: 0.3, metalness: 0.7 }));

  const wheelMeshes: THREE.Group[] = spec.wheels.map((w) => {
    const wg = new THREE.Group();

    const tireGeo = track(new THREE.CylinderGeometry(w.radius, w.radius, w.width, 14));
    tireGeo.rotateZ(Math.PI / 2);
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = true;
    tire.receiveShadow = true;
    wg.add(tire);

    // Side tread lugs so spinning wheel rotation is visually unmistakable
    const lugGeo = track(new THREE.BoxGeometry(w.width * 1.03, 0.09, 0.11));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const lug = new THREE.Mesh(lugGeo, tireMat);
      lug.position.set(0, Math.sin(a) * (w.radius - 0.02), Math.cos(a) * (w.radius - 0.02));
      lug.rotation.x = -a;
      wg.add(lug);
    }

    const rimGeo = track(new THREE.CylinderGeometry(w.radius * 0.56, w.radius * 0.56, w.width + 0.03, 8));
    rimGeo.rotateZ(Math.PI / 2);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    wg.add(rim);

    // Spoke bar so wheel roll is super clear
    const spokeGeo = track(new THREE.BoxGeometry(w.width + 0.05, w.radius * 0.95, 0.12));
    const spoke = new THREE.Mesh(spokeGeo, hubMat);
    wg.add(spoke);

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
