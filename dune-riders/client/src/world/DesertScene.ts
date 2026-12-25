import * as THREE from 'three';
import {
  WORLD_HALF,
  type BuildingDef,
  type DesertMap,
  type PalmDef,
  type PlatformDef,
  type RampDef,
  type RockDef,
} from '@shared/terrain';
import { TerrainChunkManager } from './TerrainChunkManager';

export interface DesertSceneRig {
  sunLight: THREE.DirectionalLight;
  chunkManager: TerrainChunkManager;
  update(time: number, focusPos: THREE.Vector3, dt?: number): void;
  dispose(): void;
}

export function buildDesertScene(scene: THREE.Scene, map: DesertMap): DesertSceneRig {
  const disposables: Array<{ dispose(): void }> = [];

  // Warm sunset distance fog tuned for a huge 1.54km x 1.54km open desert
  const fogColor = new THREE.Color('#df8b57');
  scene.background = fogColor;
  scene.fog = new THREE.FogExp2('#df8b57', 0.00175);

  const sunDir = new THREE.Vector3(-0.62, 0.31, 0.72).normalize();

  // Procedural sunset sky dome
  const skyGeo = new THREE.SphereGeometry(1850, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSunDir: { value: sunDir.clone() },
      uZenithColor: { value: new THREE.Color('#2c325e') },
      uMidColor: { value: new THREE.Color('#c85f4b') },
      uHorizonColor: { value: new THREE.Color('#f7b16a') },
      uSunColor: { value: new THREE.Color('#fff2c4') },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(worldPos.xyz - cameraPosition);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uSunDir;
      uniform vec3 uZenithColor;
      uniform vec3 uMidColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uSunColor;
      varying vec3 vWorldDir;
      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.32, h));
        col = mix(col, uZenithColor, smoothstep(0.24, 0.88, h));
        float sunAmt = max(dot(dir, uSunDir), 0.0);
        col += uSunColor * pow(sunAmt, 14.0) * 0.38;
        col += vec3(1.0, 0.96, 0.86) * smoothstep(0.9965, 0.9988, sunAmt) * 1.4;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const sky = new THREE.Mesh(skyGeo, skyMat);
  scene.add(sky);
  disposables.push(skyGeo, skyMat);

  // Lights
  const hemiLight = new THREE.HemisphereLight('#ffc68d', '#6e3a24', 1.15);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight('#ffd096', 2.4);
  sunLight.position.copy(sunDir).multiplyScalar(160);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 20;
  sunLight.shadow.camera.far = 380;
  const shadowExtent = 96;
  sunLight.shadow.camera.left = -shadowExtent;
  sunLight.shadow.camera.right = shadowExtent;
  sunLight.shadow.camera.top = shadowExtent;
  sunLight.shadow.camera.bottom = -shadowExtent;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.04;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // Chunked LOD terrain (8x8 = 64 chunks, 3 LOD levels, crack-free skirts)
  const chunkManager = new TerrainChunkManager(map, new THREE.Vector3(map.spawn.x, map.spawn.y, map.spawn.z));
  scene.add(chunkManager.group);

  // Oasis shimmering water
  const waterGeo = new THREE.CircleGeometry(map.oasis.waterRadius + 4.5, 32);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = new THREE.MeshStandardMaterial({
    color: '#1da6a6',
    emissive: '#0c3e45',
    emissiveIntensity: 0.35,
    roughness: 0.16,
    metalness: 0.25,
    transparent: true,
    opacity: 0.85,
    flatShading: true,
  });
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.set(map.oasis.centerX, map.oasis.waterLevel, map.oasis.centerZ);
  waterMesh.receiveShadow = true;
  scene.add(waterMesh);
  disposables.push(waterGeo, waterMat);

  const waterPosAttr = waterGeo.attributes.position as THREE.BufferAttribute;
  const waterBaseY = new Float32Array(waterPosAttr.count);
  for (let i = 0; i < waterPosAttr.count; i++) {
    waterBaseY[i] = waterPosAttr.getY(i);
  }

  // Elevated platforms (Stunt Park tabletop, skybridge, Oasis wooden causeway)
  for (const plat of map.platforms) {
    scene.add(createPlatformMesh(plat, map, disposables));
  }

  // Stunt ramps across all 5 zones
  for (const ramp of map.ramps) {
    scene.add(createRampMesh(ramp, disposables));
  }

  // Abandoned Village mud-brick adobe ruins & watchtower
  scene.add(createVillageBuildings(map.buildings, disposables));

  // Rocky canyon spires & desert boulders
  scene.add(createRocksGroup(map.rocks, disposables));

  // Oasis palm grove
  scene.add(createPalmsGroup(map.palms, disposables));

  // Distant sun-baked mesas outside the playable 1.54km rim
  scene.add(createDistantMesas(map.seed, disposables));

  // Start banner & Stunt Park entrance arch
  scene.add(createArch(0, 18, 0, map, '#ff7a29', 13, disposables));
  scene.add(createArch(0, map.stuntPark.centerZ - 72, 0, map, '#f59e0b', 18, disposables));

  // Zone / shortcut chevron signposts
  for (const sign of [
    { x: -165, z: 32, yaw: -Math.PI / 2, color: '#ef4444' }, // Canyon sign
    { x: 145, z: 135, yaw: 0.72, color: '#14b8a6' },         // Oasis sign
    { x: 170, z: -150, yaw: 2.35, color: '#d97706' },        // Village sign
  ]) {
    scene.add(createChevronSign(sign.x, sign.z, sign.yaw, sign.color, map, disposables));
  }

  return {
    sunLight,
    chunkManager,
    update(time: number, focusPos: THREE.Vector3, dt = 0.016) {
      sky.position.set(focusPos.x, 0, focusPos.z);
      chunkManager.update(dt, focusPos);

      const snap = 2.0;
      const fx = Math.round(focusPos.x / snap) * snap;
      const fz = Math.round(focusPos.z / snap) * snap;
      sunLight.target.position.set(fx, focusPos.y, fz);
      sunLight.position.set(
        fx + sunDir.x * 160,
        focusPos.y + sunDir.y * 160,
        fz + sunDir.z * 160
      );

      for (let i = 0; i < waterPosAttr.count; i++) {
        const vx = waterPosAttr.getX(i);
        const vz = waterPosAttr.getZ(i);
        if (Math.hypot(vx, vz) < map.oasis.waterRadius + 1.2) {
          waterPosAttr.setY(
            i,
            waterBaseY[i] + Math.sin(time * 1.9 + vx * 0.16 + vz * 0.14) * 0.1
          );
        }
      }
      waterPosAttr.needsUpdate = true;
    },
    dispose() {
      chunkManager.dispose();
      for (const d of disposables) d.dispose();
    },
  };
}

function createPlatformMesh(
  plat: PlatformDef,
  map: DesertMap,
  disposables: Array<{ dispose(): void }>
): THREE.Group {
  const group = new THREE.Group();
  group.position.set(plat.position.x, plat.position.y, plat.position.z);
  group.rotation.y = plat.yaw;

  const deckGeo = new THREE.BoxGeometry(plat.width, plat.thickness, plat.length);
  const deckColor =
    plat.material === 'steel' ? '#475569' : plat.material === 'wood' ? '#8c5a32' : '#9c563a';
  const deckMat = new THREE.MeshStandardMaterial({
    color: deckColor,
    roughness: plat.material === 'steel' ? 0.55 : 0.9,
    metalness: plat.material === 'steel' ? 0.45 : 0.05,
    flatShading: true,
  });
  const deck = new THREE.Mesh(deckGeo, deckMat);
  deck.castShadow = true;
  deck.receiveShadow = true;
  group.add(deck);
  disposables.push(deckGeo, deckMat);

  // Side accent trim rails
  const railGeo = new THREE.BoxGeometry(0.32, 0.42, plat.length);
  const railMat = new THREE.MeshStandardMaterial({
    color: plat.material === 'steel' ? '#f59e0b' : '#b47842',
    roughness: 0.72,
  });
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(railGeo, railMat);
    rail.position.set(side * (plat.width / 2 - 0.16), plat.thickness / 2 + 0.16, 0);
    rail.castShadow = true;
    group.add(rail);
  }
  disposables.push(railGeo, railMat);

  // Support pillars down into terrain/lagoon bed
  const groundY = map.getHeight(plat.position.x, plat.position.z) - 2.0;
  const pillarH = Math.max(2.0, plat.position.y - groundY);
  const pillarGeo = new THREE.BoxGeometry(0.7, pillarH, 0.7);
  const pillarMat = new THREE.MeshStandardMaterial({
    color: plat.material === 'steel' ? '#334155' : '#5e3c22',
    roughness: 0.85,
  });
  const zSteps = Math.max(2, Math.round(plat.length / 18));
  for (let i = 0; i <= zSteps; i++) {
    const pz = -plat.length / 2 + 2 + (i / zSteps) * (plat.length - 4);
    for (const side of [-1, 1]) {
      const p = new THREE.Mesh(pillarGeo, pillarMat);
      p.position.set(side * (plat.width / 2 - 0.8), -pillarH / 2 - plat.thickness / 2 + 0.1, pz);
      p.castShadow = true;
      group.add(p);
    }
  }
  disposables.push(pillarGeo, pillarMat);

  return group;
}

function createRampMesh(ramp: RampDef, disposables: Array<{ dispose(): void }>): THREE.Group {
  const group = new THREE.Group();
  group.position.set(ramp.position.x, ramp.position.y, ramp.position.z);
  group.rotation.y = ramp.yaw;

  const { width, length, height } = ramp;
  const hw = width / 2;
  const hl = length / 2;

  const shape = new THREE.Shape();
  shape.moveTo(-hl, 0);
  shape.lineTo(hl, 0);
  shape.lineTo(hl, height);
  shape.closePath();

  const wedgeGeo = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
  wedgeGeo.translate(0, 0, -hw);
  wedgeGeo.rotateY(-Math.PI / 2);

  const color = ramp.material === 'steel' ? '#4b5563' : ramp.material === 'wood' ? '#9e6234' : '#9c563a';
  const mainMat = new THREE.MeshStandardMaterial({
    color,
    roughness: ramp.material === 'steel' ? 0.52 : 0.88,
    metalness: ramp.material === 'steel' ? 0.42 : 0.04,
    flatShading: true,
  });
  const wedge = new THREE.Mesh(wedgeGeo, mainMat);
  wedge.castShadow = true;
  wedge.receiveShadow = true;
  group.add(wedge);
  disposables.push(wedgeGeo, mainMat);

  const slopeLen = Math.hypot(length, height);
  const slopeAngle = Math.atan2(height, length);
  const stripeGeo = new THREE.BoxGeometry(width - 0.5, 0.08, 1.4);
  const stripeMat = new THREE.MeshStandardMaterial({
    color: ramp.material === 'steel' ? '#f97316' : '#ffb703',
    emissive: '#7a4200',
    emissiveIntensity: 0.28,
    roughness: 0.6,
  });
  const lipStripe = new THREE.Mesh(stripeGeo, stripeMat);
  const edgeDist = slopeLen * 0.42;
  lipStripe.position.set(0, height * 0.92 + 0.04, hl - Math.cos(slopeAngle) * (slopeLen * 0.5 - edgeDist));
  lipStripe.rotation.x = -slopeAngle;
  group.add(lipStripe);
  disposables.push(stripeGeo, stripeMat);

  const railGeo = new THREE.BoxGeometry(0.28, 0.36, slopeLen);
  const railMat = new THREE.MeshStandardMaterial({
    color: ramp.material === 'steel' ? '#fbbf24' : ramp.material === 'wood' ? '#d97706' : '#c06c44',
    roughness: 0.78,
  });
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(railGeo, railMat);
    rail.position.set(side * (hw - 0.14), height * 0.5 + 0.12, 0);
    rail.rotation.x = -slopeAngle;
    rail.castShadow = true;
    group.add(rail);
  }
  disposables.push(railGeo, railMat);

  return group;
}

function createVillageBuildings(
  buildings: BuildingDef[],
  disposables: Array<{ dispose(): void }>
): THREE.Group {
  const group = new THREE.Group();
  const adobeLight = new THREE.MeshStandardMaterial({ color: '#d5a87a', roughness: 0.94, flatShading: true });
  const adobeWarm = new THREE.MeshStandardMaterial({ color: '#bf8c5f', roughness: 0.95, flatShading: true });
  const trimWood = new THREE.MeshStandardMaterial({ color: '#6b4226', roughness: 0.9 });
  const awningMat = new THREE.MeshStandardMaterial({ color: '#b94a3e', roughness: 0.85, side: THREE.DoubleSide });
  const doorMat = new THREE.MeshStandardMaterial({ color: '#3b2416', roughness: 0.95 });
  disposables.push(adobeLight, adobeWarm, trimWood, awningMat, doorMat);

  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  disposables.push(boxGeo);

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const bGroup = new THREE.Group();
    bGroup.position.set(b.x, b.y, b.z);
    bGroup.rotation.y = b.rotY;

    const main = new THREE.Mesh(boxGeo, i % 2 === 0 ? adobeLight : adobeWarm);
    main.scale.set(b.width, b.height, b.depth);
    main.position.y = b.height * 0.5 - 0.6;
    main.castShadow = true;
    main.receiveShadow = true;
    bGroup.add(main);

    if (b.kind === 'tower') {
      // Crenelated watchtower cap
      const cap = new THREE.Mesh(boxGeo, adobeWarm);
      cap.scale.set(b.width + 1.4, 1.4, b.depth + 1.4);
      cap.position.y = b.height - 0.2;
      cap.castShadow = true;
      bGroup.add(cap);

      const topRoom = new THREE.Mesh(boxGeo, adobeLight);
      topRoom.scale.set(b.width * 0.72, 2.2, b.depth * 0.72);
      topRoom.position.y = b.height + 1.4;
      topRoom.castShadow = true;
      bGroup.add(topRoom);
    } else if (b.kind === 'house') {
      // Roof parapet & dark doorway + market cloth awning
      const roof = new THREE.Mesh(boxGeo, trimWood);
      roof.scale.set(b.width + 0.5, 0.45, b.depth + 0.5);
      roof.position.y = b.height - 0.55;
      bGroup.add(roof);

      const door = new THREE.Mesh(boxGeo, doorMat);
      door.scale.set(2.4, 3.0, 0.25);
      door.position.set(0, 1.2, b.depth * 0.5 + 0.05);
      bGroup.add(door);

      if (i % 3 === 0) {
        const awning = new THREE.Mesh(boxGeo, awningMat);
        awning.scale.set(b.width * 0.75, 0.14, 3.4);
        awning.position.set(0, 3.4, b.depth * 0.5 + 1.6);
        awning.rotation.x = 0.22;
        awning.castShadow = true;
        bGroup.add(awning);
      }
    }

    group.add(bGroup);
  }

  return group;
}

function createRocksGroup(rocks: RockDef[], disposables: Array<{ dispose(): void }>): THREE.Group {
  const group = new THREE.Group();
  const mats = [
    new THREE.MeshStandardMaterial({ color: '#9e5035', roughness: 0.92, flatShading: true }),
    new THREE.MeshStandardMaterial({ color: '#7e3f2d', roughness: 0.95, flatShading: true }),
    new THREE.MeshStandardMaterial({ color: '#b86843', roughness: 0.9, flatShading: true }),
  ];
  const rockGeos = [
    new THREE.DodecahedronGeometry(1, 0),
    new THREE.OctahedronGeometry(1, 1),
    new THREE.CylinderGeometry(0.58, 1.0, 1.4, 7),
  ];
  disposables.push(...mats, ...rockGeos);

  for (const r of rocks) {
    const mesh = new THREE.Mesh(rockGeos[r.variant % rockGeos.length], mats[r.variant % mats.length]);
    mesh.position.set(r.x, r.y + r.height * 0.32, r.z);
    mesh.scale.set(r.radius, r.height * 0.62, r.radius * (0.85 + (r.variant % 2) * 0.28));
    mesh.rotation.set(0.08 * (r.variant - 1), r.rotY, 0.06 * (r.variant - 1));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

function createPalmsGroup(palms: PalmDef[], disposables: Array<{ dispose(): void }>): THREE.Group {
  const group = new THREE.Group();
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#7c5233', roughness: 0.95, flatShading: true });
  const frondMat = new THREE.MeshStandardMaterial({ color: '#3d8b40', roughness: 0.78, flatShading: true, side: THREE.DoubleSide });
  const segGeo = new THREE.CylinderGeometry(0.24, 0.32, 1.45, 6);
  const frondGeo = new THREE.ConeGeometry(0.65, 3.3, 4);
  frondGeo.scale(1, 1, 0.16);
  frondGeo.rotateX(Math.PI * 0.42);
  frondGeo.translate(0, 0, 1.45);
  disposables.push(trunkMat, frondMat, segGeo, frondGeo);

  for (const p of palms) {
    const tree = new THREE.Group();
    tree.position.set(p.x, p.y - 0.15, p.z);
    tree.rotation.y = p.rotY;
    tree.scale.setScalar(p.scale);

    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let s = 0; s < 5; s++) {
      const seg = new THREE.Mesh(segGeo, trunkMat);
      const shrink = 1 - s * 0.11;
      seg.scale.set(shrink, 1, shrink);
      seg.position.set(cx, cy + 0.65, cz);
      seg.rotation.z = p.leanX * (s + 1) * 0.6;
      seg.rotation.x = p.leanZ * (s + 1) * 0.6;
      seg.castShadow = true;
      tree.add(seg);
      cx -= Math.sin(seg.rotation.z) * 1.15;
      cz += Math.sin(seg.rotation.x) * 1.15;
      cy += 1.25;
    }

    const crown = new THREE.Group();
    crown.position.set(cx, cy, cz);
    for (let f = 0; f < 7; f++) {
      const frond = new THREE.Mesh(frondGeo, frondMat);
      frond.rotation.y = (f / 7) * Math.PI * 2;
      frond.rotation.x = 0.28 + (f % 2) * 0.16;
      frond.castShadow = true;
      crown.add(frond);
    }
    tree.add(crown);
    group.add(tree);
  }
  return group;
}

function createDistantMesas(seed: number, disposables: Array<{ dispose(): void }>): THREE.Group {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: '#9c563f', roughness: 0.96, flatShading: true });
  const geo = new THREE.CylinderGeometry(24, 58, 1, 7);
  disposables.push(mat, geo);

  const count = 28;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + ((seed + i * 37) % 10) * 0.03;
    const dist = WORLD_HALF + 205 + ((i * 73) % 150);
    const h = 85 + ((i * 29) % 95);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(Math.cos(a) * dist, h * 0.42, Math.sin(a) * dist);
    mesh.scale.set(1.8 + (i % 3) * 0.85, h, 1.4 + ((i + 1) % 3) * 0.7);
    mesh.rotation.y = i * 1.1;
    group.add(mesh);
  }
  return group;
}

function createArch(
  x: number,
  z: number,
  yaw: number,
  map: DesertMap,
  color: string,
  span: number,
  disposables: Array<{ dispose(): void }>
): THREE.Group {
  const group = new THREE.Group();
  group.position.set(x, map.getHeight(x, z), z);
  group.rotation.y = yaw;

  const postGeo = new THREE.BoxGeometry(0.55, 8.2, 0.55);
  const postMat = new THREE.MeshStandardMaterial({ color: '#3b2c26', roughness: 0.8 });
  const bannerGeo = new THREE.BoxGeometry(span, 1.45, 0.36);
  const bannerMat = new THREE.MeshStandardMaterial({ color, roughness: 0.52 });
  const stripeGeo = new THREE.BoxGeometry(span + 0.04, 0.28, 0.4);
  const stripeMat = new THREE.MeshStandardMaterial({ color: '#fff3d6', roughness: 0.5 });
  disposables.push(postGeo, postMat, bannerGeo, bannerMat, stripeGeo, stripeMat);

  for (const side of [-span / 2, span / 2]) {
    const post = new THREE.Mesh(postGeo, postMat);
    post.position.set(side, 4.1, 0);
    post.castShadow = true;
    group.add(post);
  }
  const banner = new THREE.Mesh(bannerGeo, bannerMat);
  banner.position.set(0, 7.6, 0);
  banner.castShadow = true;
  group.add(banner);
  const stripe = new THREE.Mesh(stripeGeo, stripeMat);
  stripe.position.set(0, 7.6, 0);
  group.add(stripe);
  return group;
}

function createChevronSign(
  x: number,
  z: number,
  yaw: number,
  color: string,
  map: DesertMap,
  disposables: Array<{ dispose(): void }>
): THREE.Group {
  const group = new THREE.Group();
  group.position.set(x, map.getHeight(x, z), z);
  group.rotation.y = yaw;

  const poleGeo = new THREE.CylinderGeometry(0.16, 0.2, 4.2, 6);
  const poleMat = new THREE.MeshStandardMaterial({ color: '#3f322c', roughness: 0.85 });
  const boardGeo = new THREE.ConeGeometry(1.1, 2.2, 3);
  boardGeo.rotateZ(-Math.PI / 2);
  const boardMat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.15, roughness: 0.5 });
  disposables.push(poleGeo, poleMat, boardGeo, boardMat);

  const pole = new THREE.Mesh(poleGeo, poleMat);
  pole.position.y = 2.1;
  group.add(pole);

  const board = new THREE.Mesh(boardGeo, boardMat);
  board.position.set(0, 4.3, 0);
  board.scale.set(1, 0.8, 0.25);
  group.add(board);

  return group;
}
