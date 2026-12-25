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
import { createDesertTextures, type DesertTextures } from './ProceduralTextures';
import { TerrainChunkManager } from './TerrainChunkManager';

export interface DesertSceneRig {
  sunLight: THREE.DirectionalLight;
  chunkManager: TerrainChunkManager;
  textures: DesertTextures;
  update(time: number, focusPos: THREE.Vector3, dt?: number): void;
  dispose(): void;
}

export function buildDesertScene(scene: THREE.Scene, map: DesertMap, renderer?: THREE.WebGLRenderer): DesertSceneRig {
  const disposables: Array<{ dispose(): void }> = [];
  const textures = createDesertTextures();

  // Golden-hour warm desert fog
  const fogColor = new THREE.Color('#de9362');
  scene.background = fogColor;
  scene.fog = new THREE.FogExp2('#de9362', 0.00145);

  const sunDir = new THREE.Vector3(-0.08, 0.2, 0.97).normalize(); // low radiant sun ahead just like reference!

  // Dramatic sunset sky dome with procedural FBM clouds & golden sun-rimmed edges
  const skyGeo = new THREE.SphereGeometry(1900, 40, 24);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSunDir: { value: sunDir.clone() },
      uTime: { value: 0 },
      uZenithColor: { value: new THREE.Color('#3b4682') },
      uMidColor: { value: new THREE.Color('#c86862') },
      uHorizonColor: { value: new THREE.Color('#ffd093') },
      uCloudTint: { value: new THREE.Color('#7a5375') },
      uSunColor: { value: new THREE.Color('#fff4cf') },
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
      uniform float uTime;
      uniform vec3 uZenithColor;
      uniform vec3 uMidColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uCloudTint;
      uniform vec3 uSunColor;
      varying vec3 vWorldDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p *= 2.04;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 col = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.28, h));
        col = mix(col, uZenithColor, smoothstep(0.2, 0.85, h));

        // Layered sunset cirrus clouds
        if (dir.y > 0.02) {
          vec2 uv = dir.xz / (dir.y + 0.16) * 0.9 + vec2(uTime * 0.004, 0.0);
          float c = fbm(uv * 1.45);
          float cMask = smoothstep(0.45, 0.78, c) * smoothstep(0.02, 0.18, dir.y) * (1.0 - smoothstep(0.65, 0.96, dir.y));
          float sunDot = max(dot(dir, uSunDir), 0.0);
          vec3 litCloud = mix(uCloudTint, vec3(1.0, 0.74, 0.52), 0.45 + pow(sunDot, 3.0) * 0.55);
          col = mix(col, litCloud, cMask * 0.78);
        }

        // Radiant sun halo & crisp disc
        float sunAmt = max(dot(dir, uSunDir), 0.0);
        col += uSunColor * pow(sunAmt, 10.0) * 0.45;
        col += vec3(1.0, 0.94, 0.8) * pow(sunAmt, 64.0) * 0.7;
        col += vec3(1.0, 0.98, 0.92) * smoothstep(0.9972, 0.999, sunAmt) * 1.65;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const sky = new THREE.Mesh(skyGeo, skyMat);
  scene.add(sky);
  disposables.push(skyGeo, skyMat);

  // Bake real PMREM Sunset Sky Environment Map so clearcoat car paint, chrome, glass & water reflect the sky!
  if (renderer) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const envScene = new THREE.Scene();
    const envSkyGeo = new THREE.SphereGeometry(50, 24, 16);
    const envSkyMat = skyMat.clone();
    const envSky = new THREE.Mesh(envSkyGeo, envSkyMat);
    envScene.add(envSky);
    // Warm golden desert sand floor bounce inside the reflection probe
    const bounceGeo = new THREE.CircleGeometry(48, 24);
    bounceGeo.rotateX(-Math.PI / 2);
    const bounceMat = new THREE.MeshBasicMaterial({ color: '#c48148' });
    const bounce = new THREE.Mesh(bounceGeo, bounceMat);
    bounce.position.y = -4;
    envScene.add(bounce);

    const envRT = pmrem.fromScene(envScene, 0.035);
    scene.environment = envRT.texture;
    disposables.push(envSkyGeo, envSkyMat, bounceGeo, bounceMat, envRT);
    pmrem.dispose();
  }

  // Balanced sunset lighting (warm key sun + cool lavender-blue sky bounce + warm sand ground bounce)
  const hemiLight = new THREE.HemisphereLight('#ffd1a3', '#6b4232', 1.25);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight('#ffd7a1', 2.65);
  sunLight.position.copy(sunDir).multiplyScalar(180);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 20;
  sunLight.shadow.camera.far = 420;
  const shadowExtent = 104;
  sunLight.shadow.camera.left = -shadowExtent;
  sunLight.shadow.camera.right = shadowExtent;
  sunLight.shadow.camera.top = shadowExtent;
  sunLight.shadow.camera.bottom = -shadowExtent;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.05;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // Soft cool fill light from opposite side for richer vehicle contours & suspension visibility
  const rimLight = new THREE.DirectionalLight('#93b4f5', 0.55);
  rimLight.position.set(80, 90, -140);
  scene.add(rimLight);

  // Smooth textured chunked terrain
  const chunkManager = new TerrainChunkManager(
    map,
    new THREE.Vector3(map.spawn.x, map.spawn.y, map.spawn.z),
    textures
  );
  scene.add(chunkManager.group);

  // Reflective shimmering Oasis water with real scrolling tangent-space normal map!
  const waterGeo = new THREE.CircleGeometry(map.oasis.waterRadius + 4.5, 48);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = new THREE.MeshPhysicalMaterial({
    color: '#1b8ea0',
    emissive: '#0c3a46',
    emissiveIntensity: 0.22,
    normalMap: textures.waterNormal,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.06,
    metalness: 0.82,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    transparent: true,
    opacity: 0.88,
  });
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.set(map.oasis.centerX, map.oasis.waterLevel, map.oasis.centerZ);
  waterMesh.receiveShadow = true;
  scene.add(waterMesh);
  disposables.push(waterGeo, waterMat);

  // Iconic massive Natural Stone Arch framing the desert vista right ahead-right of spawn!
  scene.add(createNaturalStoneArch(52, 165, -0.35, map, textures, disposables));
  // Second dramatic Stone Arch at the Rocky Canyon entrance
  scene.add(createNaturalStoneArch(map.canyon.centerX, -155, 0.2, map, textures, disposables));

  // Glowing neon-blue Holographic Start / Checkpoint Gate (matches reference!)
  const startGate = createHoloGate(0, 22, 0, map, textures, 15, disposables);
  scene.add(startGate);
  const stuntGate = createHoloGate(0, map.stuntPark.centerZ - 72, 0, map, textures, 18, disposables);
  scene.add(stuntGate);

  // Elevated platforms & ramps
  for (const plat of map.platforms) scene.add(createPlatformMesh(plat, map, disposables));
  for (const ramp of map.ramps) scene.add(createRampMesh(ramp, textures, disposables));

  // Abandoned Village adobe buildings
  scene.add(createVillageBuildings(map.buildings, textures, disposables));

  // Textured canyon rocks & spires
  scene.add(createRocksGroup(map.rocks, textures, disposables));

  // Lush Oasis palm grove
  scene.add(createPalmsGroup(map.palms, disposables));

  // Distant sun-baked mesas
  scene.add(createDistantMesas(map.seed, textures, disposables));

  // Roadside glowing directional chevrons
  for (const sign of [
    { x: -165, z: 32, yaw: -Math.PI / 2, color: '#ef4444' },
    { x: 145, z: 135, yaw: 0.72, color: '#14b8a6' },
    { x: 170, z: -150, yaw: 2.35, color: '#d97706' },
  ]) {
    scene.add(createChevronSign(sign.x, sign.z, sign.yaw, sign.color, map, disposables));
  }

  return {
    sunLight,
    chunkManager,
    textures,
    update(time: number, focusPos: THREE.Vector3, dt = 0.016) {
      sky.position.set(focusPos.x, 0, focusPos.z);
      skyMat.uniforms.uTime.value = time;
      chunkManager.update(dt, focusPos);

      // Animate scrolling water ripples
      textures.waterNormal.offset.x = (time * 0.025) % 1;
      textures.waterNormal.offset.y = (time * 0.018) % 1;

      const snap = 2.0;
      const fx = Math.round(focusPos.x / snap) * snap;
      const fz = Math.round(focusPos.z / snap) * snap;
      sunLight.target.position.set(fx, focusPos.y, fz);
      sunLight.position.set(
        fx + sunDir.x * 180,
        focusPos.y + sunDir.y * 180,
        fz + sunDir.z * 180
      );
    },
    dispose() {
      chunkManager.dispose();
      textures.dispose();
      for (const d of disposables) d.dispose();
    },
  };
}

function createNaturalStoneArch(
  x: number,
  z: number,
  yaw: number,
  map: DesertMap,
  textures: DesertTextures,
  disposables: Array<{ dispose(): void }>
): THREE.Group {
  const group = new THREE.Group();
  const baseY = map.getHeight(x, z) - 2.0;
  group.position.set(x, baseY, z);
  group.rotation.y = yaw;

  const archMat = new THREE.MeshStandardMaterial({
    color: '#9e5d40',
    normalMap: textures.rockNormal,
    normalScale: new THREE.Vector2(1.4, 1.4),
    roughness: 0.92,
    metalness: 0.02,
  });
  const segGeo = new THREE.DodecahedronGeometry(1, 1);
  disposables.push(archMat, segGeo);

  const span = 56;
  const height = 28;
  const count = 20;
  for (let i = 0; i <= count; i++) {
    const t = i / count; // 0..1 across arch
    const angle = Math.PI * (1 - t);
    const ax = Math.cos(angle) * (span * 0.5);
    const ay = Math.sin(angle) * height;
    const thickness = 4.6 + Math.pow(Math.abs(t - 0.5) * 2, 1.4) * 5.2;

    const rock = new THREE.Mesh(segGeo, archMat);
    rock.position.set(ax, ay, Math.sin(i * 1.9) * 1.2);
    rock.scale.set(thickness * 1.25, thickness * 0.78, thickness * 1.15);
    rock.rotation.set(i * 0.4, i * 0.7, angle - Math.PI / 2);
    rock.castShadow = true;
    rock.receiveShadow = true;
    group.add(rock);
  }

  // Heavy stepped base buttresses grounding both ends
  for (const side of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const base = new THREE.Mesh(segGeo, archMat);
      base.position.set(side * (span * 0.5 + k * 5.5), k * -1.2 + 2.5, (k % 2 - 0.5) * 4);
      base.scale.set(11 - k * 1.2, 8.5, 10 - k);
      base.rotation.set(0.2, k * 1.1, 0.1 * side);
      base.castShadow = true;
      base.receiveShadow = true;
      group.add(base);
    }
  }

  return group;
}

function createHoloGate(
  x: number,
  z: number,
  yaw: number,
  map: DesertMap,
  textures: DesertTextures,
  span: number,
  disposables: Array<{ dispose(): void }>
): THREE.Group {
  const group = new THREE.Group();
  group.position.set(x, map.getHeight(x, z), z);
  group.rotation.y = yaw;

  const trussMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.45, metalness: 0.75 });
  const glowMat = new THREE.MeshStandardMaterial({
    color: '#7dd3fc',
    emissive: '#38bdf8',
    emissiveIntensity: 2.2,
    roughness: 0.2,
  });
  const bannerMat = new THREE.MeshBasicMaterial({
    map: textures.gateChevron,
    transparent: true,
    opacity: 0.92,
    side: THREE.DoubleSide,
  });

  const postGeo = new THREE.BoxGeometry(0.65, 8.4, 0.65);
  const stripGeo = new THREE.BoxGeometry(0.18, 7.6, 0.75);
  const bannerGeo = new THREE.PlaneGeometry(span, 1.8);
  const topBarGeo = new THREE.BoxGeometry(span + 1.2, 0.55, 0.85);
  disposables.push(trussMat, glowMat, bannerMat, postGeo, stripGeo, bannerGeo, topBarGeo);

  for (const side of [-span / 2, span / 2]) {
    const post = new THREE.Mesh(postGeo, trussMat);
    post.position.set(side, 4.2, 0);
    post.castShadow = true;
    group.add(post);

    const glow = new THREE.Mesh(stripGeo, glowMat);
    glow.position.set(side, 4.0, 0);
    group.add(glow);
  }

  const topBar = new THREE.Mesh(topBarGeo, trussMat);
  topBar.position.set(0, 8.2, 0);
  topBar.castShadow = true;
  group.add(topBar);

  const banner = new THREE.Mesh(bannerGeo, bannerMat);
  banner.position.set(0, 7.2, 0);
  group.add(banner);

  return group;
}

function createPlatformMesh(plat: PlatformDef, map: DesertMap, disposables: Array<{ dispose(): void }>): THREE.Group {
  const group = new THREE.Group();
  group.position.set(plat.position.x, plat.position.y, plat.position.z);
  group.rotation.y = plat.yaw;

  const deckGeo = new THREE.BoxGeometry(plat.width, plat.thickness, plat.length);
  const deckColor = plat.material === 'steel' ? '#475569' : plat.material === 'wood' ? '#7c4f2b' : '#9c563a';
  const deckMat = new THREE.MeshStandardMaterial({
    color: deckColor,
    roughness: plat.material === 'steel' ? 0.52 : 0.88,
    metalness: plat.material === 'steel' ? 0.5 : 0.05,
  });
  const deck = new THREE.Mesh(deckGeo, deckMat);
  deck.castShadow = true;
  deck.receiveShadow = true;
  group.add(deck);
  disposables.push(deckGeo, deckMat);

  const railGeo = new THREE.BoxGeometry(0.32, 0.42, plat.length);
  const railMat = new THREE.MeshStandardMaterial({ color: plat.material === 'steel' ? '#f59e0b' : '#a86e3b', roughness: 0.72 });
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(railGeo, railMat);
    rail.position.set(side * (plat.width / 2 - 0.16), plat.thickness / 2 + 0.16, 0);
    rail.castShadow = true;
    group.add(rail);
  }
  disposables.push(railGeo, railMat);

  const groundY = map.getHeight(plat.position.x, plat.position.z) - 2.0;
  const pillarH = Math.max(2.0, plat.position.y - groundY);
  const pillarGeo = new THREE.BoxGeometry(0.7, pillarH, 0.7);
  const pillarMat = new THREE.MeshStandardMaterial({ color: plat.material === 'steel' ? '#334155' : '#5e3c22', roughness: 0.85 });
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

function createRampMesh(ramp: RampDef, textures: DesertTextures, disposables: Array<{ dispose(): void }>): THREE.Group {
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

  const color = ramp.material === 'steel' ? '#475569' : ramp.material === 'wood' ? '#8c552b' : '#945338';
  const mainMat = new THREE.MeshStandardMaterial({
    color,
    normalMap: ramp.material === 'rock' ? textures.rockNormal : undefined,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: ramp.material === 'steel' ? 0.42 : 0.88,
    metalness: ramp.material === 'steel' ? 0.62 : 0.04,
  });
  const wedge = new THREE.Mesh(wedgeGeo, mainMat);
  wedge.castShadow = true;
  wedge.receiveShadow = true;
  group.add(wedge);
  disposables.push(wedgeGeo, mainMat);

  const slopeLen = Math.hypot(length, height);
  const slopeAngle = Math.atan2(height, length);
  const stripeGeo = new THREE.BoxGeometry(width - 0.5, 0.08, 1.4);
  const stripeMat = new THREE.MeshStandardMaterial({ color: '#f59e0b', emissive: '#78350f', emissiveIntensity: 0.3, roughness: 0.55 });
  const lipStripe = new THREE.Mesh(stripeGeo, stripeMat);
  lipStripe.position.set(0, height * 0.92 + 0.04, hl - Math.cos(slopeAngle) * (slopeLen * 0.08));
  lipStripe.rotation.x = -slopeAngle;
  group.add(lipStripe);
  disposables.push(stripeGeo, stripeMat);

  const railGeo = new THREE.BoxGeometry(0.28, 0.36, slopeLen);
  const railMat = new THREE.MeshStandardMaterial({ color: ramp.material === 'steel' ? '#fbbf24' : '#c27034', roughness: 0.78 });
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

function createVillageBuildings(buildings: BuildingDef[], textures: DesertTextures, disposables: Array<{ dispose(): void }>): THREE.Group {
  const group = new THREE.Group();
  const adobeLight = new THREE.MeshStandardMaterial({ color: '#cf9f70', normalMap: textures.rockNormal, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.94 });
  const adobeWarm = new THREE.MeshStandardMaterial({ color: '#b88458', normalMap: textures.rockNormal, normalScale: new THREE.Vector2(0.65, 0.65), roughness: 0.95 });
  const trimWood = new THREE.MeshStandardMaterial({ color: '#6b4226', roughness: 0.9 });
  const awningMat = new THREE.MeshStandardMaterial({ color: '#a84136', roughness: 0.85, side: THREE.DoubleSide });
  const doorMat = new THREE.MeshStandardMaterial({ color: '#3b2416', roughness: 0.95 });
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  disposables.push(adobeLight, adobeWarm, trimWood, awningMat, doorMat, boxGeo);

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

function createRocksGroup(rocks: RockDef[], textures: DesertTextures, disposables: Array<{ dispose(): void }>): THREE.Group {
  const group = new THREE.Group();
  const mats = [
    new THREE.MeshStandardMaterial({ color: '#9c5238', normalMap: textures.rockNormal, normalScale: new THREE.Vector2(1.2, 1.2), roughness: 0.92 }),
    new THREE.MeshStandardMaterial({ color: '#7a3f2d', normalMap: textures.rockNormal, normalScale: new THREE.Vector2(1.3, 1.3), roughness: 0.95 }),
    new THREE.MeshStandardMaterial({ color: '#b36643', normalMap: textures.rockNormal, normalScale: new THREE.Vector2(1.1, 1.1), roughness: 0.9 }),
  ];
  const rockGeos = [
    new THREE.DodecahedronGeometry(1, 1),
    new THREE.OctahedronGeometry(1, 1),
    new THREE.CylinderGeometry(0.62, 1.0, 1.4, 9),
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
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#754e32', roughness: 0.94 });
  const frondMat = new THREE.MeshStandardMaterial({ color: '#397d3a', roughness: 0.72, side: THREE.DoubleSide });
  const segGeo = new THREE.CylinderGeometry(0.24, 0.34, 1.5, 8);
  const frondGeo = new THREE.ConeGeometry(0.72, 3.6, 5);
  frondGeo.scale(1, 1, 0.14);
  frondGeo.rotateX(Math.PI * 0.44);
  frondGeo.translate(0, 0, 1.6);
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
      const shrink = 1 - s * 0.1;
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
    for (let f = 0; f < 9; f++) {
      const frond = new THREE.Mesh(frondGeo, frondMat);
      frond.rotation.y = (f / 9) * Math.PI * 2;
      frond.rotation.x = 0.24 + (f % 3) * 0.14;
      frond.castShadow = true;
      crown.add(frond);
    }
    tree.add(crown);
    group.add(tree);
  }
  return group;
}

function createDistantMesas(seed: number, textures: DesertTextures, disposables: Array<{ dispose(): void }>): THREE.Group {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: '#9c563f',
    normalMap: textures.rockNormal,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughness: 0.96,
  });
  const geo = new THREE.CylinderGeometry(24, 62, 1, 10);
  disposables.push(mat, geo);

  const count = 28;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + ((seed + i * 37) % 10) * 0.03;
    const dist = WORLD_HALF + 205 + ((i * 73) % 150);
    const h = 88 + ((i * 29) % 98);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(Math.cos(a) * dist, h * 0.42, Math.sin(a) * dist);
    mesh.scale.set(1.8 + (i % 3) * 0.85, h, 1.4 + ((i + 1) % 3) * 0.7);
    mesh.rotation.y = i * 1.1;
    group.add(mesh);
  }
  return group;
}

function createChevronSign(x: number, z: number, yaw: number, color: string, map: DesertMap, disposables: Array<{ dispose(): void }>): THREE.Group {
  const group = new THREE.Group();
  group.position.set(x, map.getHeight(x, z), z);
  group.rotation.y = yaw;
  const poleGeo = new THREE.CylinderGeometry(0.16, 0.2, 4.2, 8);
  const poleMat = new THREE.MeshStandardMaterial({ color: '#3f322c', roughness: 0.85 });
  const boardGeo = new THREE.ConeGeometry(1.1, 2.2, 3);
  boardGeo.rotateZ(-Math.PI / 2);
  const boardMat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.25, roughness: 0.45 });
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
