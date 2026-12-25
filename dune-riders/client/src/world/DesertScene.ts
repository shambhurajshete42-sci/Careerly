import * as THREE from 'three';
import {
  CELL_SIZE,
  GRID_SEGMENTS,
  GRID_VERTS,
  WORLD_HALF,
  type DesertMap,
  type PalmDef,
  type RampDef,
  type RockDef,
} from '@shared/terrain';

export interface DesertSceneRig {
  sunLight: THREE.DirectionalLight;
  update(time: number, focusPos: THREE.Vector3): void;
  dispose(): void;
}

export function buildDesertScene(scene: THREE.Scene, map: DesertMap): DesertSceneRig {
  const disposables: Array<{ dispose(): void }> = [];

  // Warm sunset distance fog (softened for the huge 960x960m desert)
  const fogColor = new THREE.Color('#df8b57');
  scene.background = fogColor;
  scene.fog = new THREE.FogExp2('#df8b57', 0.0025);

  // Sun direction (low golden-hour sunset ahead-right/left for dramatic dune relief)
  const sunDir = new THREE.Vector3(-0.62, 0.31, 0.72).normalize();

  // Procedural sunset sky dome
  const skyGeo = new THREE.SphereGeometry(1280, 32, 20);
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
  const hemiLight = new THREE.HemisphereLight('#ffc68d', '#6e3a24', 1.1);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight('#ffd096', 2.45);
  sunLight.position.copy(sunDir).multiplyScalar(140);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 20;
  sunLight.shadow.camera.far = 320;
  const shadowExtent = 78;
  sunLight.shadow.camera.left = -shadowExtent;
  sunLight.shadow.camera.right = shadowExtent;
  sunLight.shadow.camera.top = shadowExtent;
  sunLight.shadow.camera.bottom = -shadowExtent;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.04;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // Terrain geometry built directly from map.heights for 1:1 physics alignment
  const terrainGeo = buildTerrainGeometry(map);
  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.02,
    flatShading: true,
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  terrainMesh.castShadow = false;
  scene.add(terrainMesh);
  disposables.push(terrainGeo, terrainMat);

  // Oasis shimmering water
  const waterGeo = new THREE.CircleGeometry(map.oasis.waterRadius + 2.5, 28);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = new THREE.MeshStandardMaterial({
    color: '#1da6a6',
    emissive: '#0c3e45',
    emissiveIntensity: 0.35,
    roughness: 0.16,
    metalness: 0.25,
    transparent: true,
    opacity: 0.84,
    flatShading: true,
  });
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.set(map.oasis.centerX, map.oasis.waterLevel, map.oasis.centerZ);
  waterMesh.receiveShadow = true;
  scene.add(waterMesh);
  disposables.push(waterGeo, waterMat);

  // Store original water vertices for gentle bobbing ripple
  const waterPosAttr = waterGeo.attributes.position as THREE.BufferAttribute;
  const waterBaseY = new Float32Array(waterPosAttr.count);
  for (let i = 0; i < waterPosAttr.count; i++) {
    waterBaseY[i] = waterPosAttr.getY(i);
  }

  // Build stunt ramps
  for (const ramp of map.ramps) {
    const group = createRampMesh(ramp, disposables);
    scene.add(group);
  }

  // Build rocky canyon spires & desert boulders
  const rocksGroup = createRocksGroup(map.rocks, disposables);
  scene.add(rocksGroup);

  // Build oasis palm grove
  const palmsGroup = createPalmsGroup(map.palms, disposables);
  scene.add(palmsGroup);

  // Simple distant sun-baked mesas outside the playable rim for rich horizon depth
  const mesasGroup = createDistantMesas(map.seed, disposables);
  scene.add(mesasGroup);

  // Small spawn arch / start banner marker to orient player toward ramp 1
  const banner = createSpawnBanner(map, disposables);
  scene.add(banner);

  return {
    sunLight,
    update(time: number, focusPos: THREE.Vector3) {
      // Keep sky centered on camera/focus so it never clips
      sky.position.set(focusPos.x, 0, focusPos.z);

      // Move directional shadow frustum to follow player smoothly (snapped to avoid shadow shimmer)
      const snap = 2.0;
      const fx = Math.round(focusPos.x / snap) * snap;
      const fz = Math.round(focusPos.z / snap) * snap;
      sunLight.target.position.set(fx, focusPos.y, fz);
      sunLight.position.set(
        fx + sunDir.x * 140,
        focusPos.y + sunDir.y * 140,
        fz + sunDir.z * 140
      );

      // Gentle oasis water shimmer
      for (let i = 0; i < waterPosAttr.count; i++) {
        const vx = waterPosAttr.getX(i);
        const vz = waterPosAttr.getZ(i);
        if (Math.hypot(vx, vz) < map.oasis.waterRadius + 0.8) {
          waterPosAttr.setY(
            i,
            waterBaseY[i] + Math.sin(time * 1.9 + vx * 0.25 + vz * 0.22) * 0.08
          );
        }
      }
      waterPosAttr.needsUpdate = true;
    },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}

function buildTerrainGeometry(map: DesertMap): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const quadCount = GRID_SEGMENTS * GRID_SEGMENTS;
  const vertCount = quadCount * 6;
  const positions = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 3);

  const sandLight = new THREE.Color('#ebb16d');
  const sandWarm = new THREE.Color('#d98d4c');
  const sandShadow = new THREE.Color('#bd6d39');
  const packedColor = new THREE.Color('#c88854');
  const rockLight = new THREE.Color('#a4583c');
  const rockDark = new THREE.Color('#703929');
  const grassColor = new THREE.Color('#5f8743');
  const beachColor = new THREE.Color('#cfa369');
  const triColor = new THREE.Color();

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const n = new THREE.Vector3();

  let ptr = 0;

  const pushTri = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number) => {
    positions[ptr] = ax;
    positions[ptr + 1] = ay;
    positions[ptr + 2] = az;
    positions[ptr + 3] = bx;
    positions[ptr + 4] = by;
    positions[ptr + 5] = bz;
    positions[ptr + 6] = cx;
    positions[ptr + 7] = cy;
    positions[ptr + 8] = cz;

    vA.set(ax, ay, az);
    vB.set(bx, by, bz);
    vC.set(cx, cy, cz);
    e1.subVectors(vB, vA);
    e2.subVectors(vC, vA);
    n.crossVectors(e1, e2).normalize();

    const midX = (ax + bx + cx) / 3;
    const midY = (ay + by + cy) / 3;
    const midZ = (az + bz + cz) / 3;

    const surface = map.getSurface(midX, midZ);
    const oasisDist = Math.hypot(midX - map.oasis.centerX, midZ - map.oasis.centerZ);

    if (surface === 'oasis') {
      if (midY < map.oasis.waterLevel + 0.55) {
        triColor.copy(beachColor);
      } else {
        const greenBlend = Math.min(1, Math.max(0, 1 - (oasisDist - map.oasis.waterRadius) / 22));
        triColor.copy(sandLight).lerp(grassColor, 0.35 + greenBlend * 0.55);
      }
    } else if (surface === 'rock' || n.y < 0.85) {
      const rockMix = Math.min(1, Math.max(0, (0.9 - n.y) * 2.5));
      const stripe = Math.sin(midY * 0.85) * 0.5 + 0.5;
      triColor.copy(rockLight).lerp(rockDark, rockMix * 0.6 + stripe * 0.25);
    } else if (surface === 'packed') {
      triColor.copy(packedColor).lerp(sandWarm, 0.25);
    } else {
      const hBlend = Math.min(1, Math.max(0, (midY + 2) / 14));
      const ripple = Math.sin(midX * 0.08 + midZ * 0.06) * 0.5 + 0.5;
      triColor.copy(sandShadow).lerp(sandWarm, 0.45 + hBlend * 0.35).lerp(sandLight, ripple * 0.32 + hBlend * 0.28);
    }

    // Subtle per-triangle brightness jitter for crisp low-poly desert facets
    const jitter = 0.96 + ((Math.sin(midX * 12.9898 + midZ * 78.233) * 43758.5453) % 1 + 1) % 1 * 0.08;
    const r = Math.min(1, triColor.r * jitter);
    const g = Math.min(1, triColor.g * jitter);
    const b = Math.min(1, triColor.b * jitter);

    colors[ptr] = r;
    colors[ptr + 1] = g;
    colors[ptr + 2] = b;
    colors[ptr + 3] = r;
    colors[ptr + 4] = g;
    colors[ptr + 5] = b;
    colors[ptr + 6] = r;
    colors[ptr + 7] = g;
    colors[ptr + 8] = b;

    ptr += 9;
  };

  for (let iz = 0; iz < GRID_SEGMENTS; iz++) {
    const z0 = -WORLD_HALF + iz * CELL_SIZE;
    const z1 = z0 + CELL_SIZE;
    for (let ix = 0; ix < GRID_SEGMENTS; ix++) {
      const x0 = -WORLD_HALF + ix * CELL_SIZE;
      const x1 = x0 + CELL_SIZE;

      const h00 = map.heights[ix + iz * GRID_VERTS];
      const h10 = map.heights[ix + 1 + iz * GRID_VERTS];
      const h01 = map.heights[ix + (iz + 1) * GRID_VERTS];
      const h11 = map.heights[ix + 1 + (iz + 1) * GRID_VERTS];

      // Counter-clockwise winding when viewed from +Y (normals point up)
      pushTri(x0, h00, z0, x0, h01, z1, x1, h10, z0);
      pushTri(x1, h10, z0, x0, h01, z1, x1, h11, z1);
    }
  }

  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

function createRampMesh(ramp: RampDef, disposables: Array<{ dispose(): void }>): THREE.Group {
  const group = new THREE.Group();
  group.position.set(ramp.position.x, ramp.position.y, ramp.position.z);
  group.rotation.y = ramp.yaw;

  const { width, length, height } = ramp;
  const hw = width / 2;
  const hl = length / 2;

  // Wedge shape oriented so it climbs from z = -hl (y=0) up to z = +hl (y=height)
  const shape = new THREE.Shape();
  shape.moveTo(-hl, 0);
  shape.lineTo(hl, 0);
  shape.lineTo(hl, height);
  shape.closePath();

  const wedgeGeo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: false,
  });
  // ExtrudeGeometry puts shape in XY and depth in +Z; rotate so shape X -> world Z, depth -> world X
  wedgeGeo.translate(0, 0, -hw);
  wedgeGeo.rotateY(-Math.PI / 2);

  const mainMat = new THREE.MeshStandardMaterial({
    color: ramp.material === 'wood' ? '#9e6234' : '#9c563a',
    roughness: 0.88,
    flatShading: true,
  });
  const wedge = new THREE.Mesh(wedgeGeo, mainMat);
  wedge.castShadow = true;
  wedge.receiveShadow = true;
  group.add(wedge);
  disposables.push(wedgeGeo, mainMat);

  // High-contrast top launch stripe so ramps are easy to spot from across the dunes
  const slopeLen = Math.hypot(length, height);
  const slopeAngle = Math.atan2(height, length);
  const stripeGeo = new THREE.BoxGeometry(width - 0.5, 0.08, 1.35);
  const stripeMat = new THREE.MeshStandardMaterial({
    color: '#ffb703',
    emissive: '#7a4200',
    emissiveIntensity: 0.25,
    roughness: 0.6,
  });
  const lipStripe = new THREE.Mesh(stripeGeo, stripeMat);
  const edgeDist = slopeLen * 0.42;
  lipStripe.position.set(0, height * 0.92 + 0.04, hl - Math.cos(slopeAngle) * (slopeLen * 0.5 - edgeDist));
  lipStripe.rotation.x = -slopeAngle;
  group.add(lipStripe);
  disposables.push(stripeGeo, stripeMat);

  // Side rails for unmistakable ramp silhouette
  const railGeo = new THREE.BoxGeometry(0.28, 0.35, slopeLen);
  const railMat = new THREE.MeshStandardMaterial({
    color: ramp.material === 'wood' ? '#d97706' : '#c06c44',
    roughness: 0.8,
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

function createRocksGroup(rocks: RockDef[], disposables: Array<{ dispose(): void }>): THREE.Group {
  const group = new THREE.Group();
  const matA = new THREE.MeshStandardMaterial({ color: '#9e5035', roughness: 0.92, flatShading: true });
  const matB = new THREE.MeshStandardMaterial({ color: '#7e3f2d', roughness: 0.95, flatShading: true });
  const matC = new THREE.MeshStandardMaterial({ color: '#b86843', roughness: 0.9, flatShading: true });
  const mats = [matA, matB, matC];
  disposables.push(matA, matB, matC);

  const rockGeos = [
    new THREE.DodecahedronGeometry(1, 0),
    new THREE.OctahedronGeometry(1, 1),
    new THREE.CylinderGeometry(0.58, 1.0, 1.4, 7),
  ];
  disposables.push(...rockGeos);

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
  const frondMat = new THREE.MeshStandardMaterial({
    color: '#3d8b40',
    roughness: 0.78,
    flatShading: true,
    side: THREE.DoubleSide,
  });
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
    const segments = 5;
    for (let s = 0; s < segments; s++) {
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
    const frondCount = 7;
    for (let f = 0; f < frondCount; f++) {
      const frond = new THREE.Mesh(frondGeo, frondMat);
      frond.rotation.y = (f / frondCount) * Math.PI * 2;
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
  const geo = new THREE.CylinderGeometry(14, 34, 1, 7);
  disposables.push(mat, geo);

  const count = 24;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + ((seed + i * 37) % 10) * 0.03;
    const dist = WORLD_HALF + 135 + ((i * 53) % 110);
    const h = 58 + ((i * 29) % 68);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(Math.cos(a) * dist, h * 0.42, Math.sin(a) * dist);
    mesh.scale.set(1.8 + (i % 3) * 0.7, h, 1.4 + ((i + 1) % 3) * 0.6);
    mesh.rotation.y = i * 1.1;
    group.add(mesh);
  }

  return group;
}

function createSpawnBanner(map: DesertMap, disposables: Array<{ dispose(): void }>): THREE.Group {
  const group = new THREE.Group();
  const z = 14;
  const y = map.getHeight(0, z);
  group.position.set(0, y, z);

  const postGeo = new THREE.BoxGeometry(0.45, 7.2, 0.45);
  const postMat = new THREE.MeshStandardMaterial({ color: '#3b2c26', roughness: 0.8 });
  const bannerGeo = new THREE.BoxGeometry(11.6, 1.3, 0.3);
  const bannerMat = new THREE.MeshStandardMaterial({ color: '#ff7a29', roughness: 0.55 });
  const stripeGeo = new THREE.BoxGeometry(11.62, 0.25, 0.34);
  const stripeMat = new THREE.MeshStandardMaterial({ color: '#fff3d6', roughness: 0.5 });

  disposables.push(postGeo, postMat, bannerGeo, bannerMat, stripeGeo, stripeMat);

  for (const side of [-5.8, 5.8]) {
    const post = new THREE.Mesh(postGeo, postMat);
    post.position.set(side, 3.6, 0);
    post.castShadow = true;
    group.add(post);
  }

  const banner = new THREE.Mesh(bannerGeo, bannerMat);
  banner.position.set(0, 6.8, 0);
  banner.castShadow = true;
  group.add(banner);

  const stripe = new THREE.Mesh(stripeGeo, stripeMat);
  stripe.position.set(0, 6.8, 0);
  group.add(stripe);

  return group;
}
