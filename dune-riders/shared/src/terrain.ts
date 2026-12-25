import type { SurfaceType, Vec3 } from './types';

export const WORLD_SIZE = 960;
export const WORLD_HALF = WORLD_SIZE / 2;
export const PLAYABLE_HALF = WORLD_HALF - 28; // Hard invisible boundary stays safely inside the outer rim cliffs
export const GRID_SEGMENTS = 192; // 193 x 193 heightfield vertices (5.0m cell size)
export const GRID_VERTS = GRID_SEGMENTS + 1;
export const CELL_SIZE = WORLD_SIZE / GRID_SEGMENTS;
export const DEFAULT_SEED = 4242;

export interface RampDef {
  id: string;
  position: Vec3; // base center at ground level
  width: number;
  length: number;
  height: number;
  /** Y rotation in radians (0 = climbs toward +Z). */
  yaw: number;
  material: 'wood' | 'rock';
}

export interface RockDef {
  x: number;
  y: number;
  z: number;
  radius: number;
  height: number;
  rotY: number;
  variant: number;
}

export interface PalmDef {
  x: number;
  y: number;
  z: number;
  scale: number;
  leanX: number;
  leanZ: number;
  rotY: number;
}

export interface OasisDef {
  centerX: number;
  centerZ: number;
  waterRadius: number;
  greenRadius: number;
  waterLevel: number;
}

export interface CanyonDef {
  centerX: number;
  startZ: number;
  endZ: number;
  width: number;
  amplitude: number;
  frequency: number;
  phase: number;
}

export interface DesertMap {
  seed: number;
  oasis: OasisDef;
  canyon: CanyonDef;
  spawn: { x: number; y: number; z: number; yaw: number };
  ramps: RampDef[];
  rocks: RockDef[];
  palms: PalmDef[];
  /** Grid heights stored as heights[ix + iz * GRID_VERTS] (also matches row/col conversion). */
  heights: Float32Array;
  getHeight(x: number, z: number): number;
  getSurface(x: number, z: number): SurfaceType;
  getNormal(x: number, z: number): Vec3;
}

/** Fast deterministic PRNG (Mulberry32). */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2D(ix: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothRange(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function valueNoise2D(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = smoothstep(x - ix);
  const fz = smoothstep(z - iz);

  const v00 = hash2D(ix, iz, seed);
  const v10 = hash2D(ix + 1, iz, seed);
  const v01 = hash2D(ix, iz + 1, seed);
  const v11 = hash2D(ix + 1, iz + 1, seed);

  return lerp(lerp(v00, v10, fx), lerp(v01, v11, fx), fz);
}

function fbm(x: number, z: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2D(x * freq, z * freq, seed + i * 101) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.02;
  }
  return sum / norm;
}

function ridgedFbm(x: number, z: number, seed: number, octaves = 3): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = valueNoise2D(x * freq, z * freq, seed + i * 233);
    const ridge = 1 - Math.abs(n * 2 - 1);
    sum += ridge * ridge * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.0;
  }
  return sum / norm;
}

export function generateDesertMap(seed = DEFAULT_SEED): DesertMap {
  const rng = createRng(seed);

  // Place oasis in the forward-right quadrant so players glimpse palms from spawn
  const oasisAngle = 0.55 + (rng() - 0.5) * 0.45;
  const oasisDist = 185 + rng() * 55;
  const oasis: OasisDef = {
    centerX: Math.sin(oasisAngle) * oasisDist,
    centerZ: Math.cos(oasisAngle) * oasisDist,
    waterRadius: 34,
    greenRadius: 68,
    waterLevel: -0.6,
  };

  // Place a dramatic rocky canyon corridor along the left sector stretching deep across the desert
  const canyon: CanyonDef = {
    centerX: -165 - rng() * 45,
    startZ: -310,
    endZ: 310,
    width: 22,
    amplitude: 38 + rng() * 16,
    frequency: 0.015,
    phase: rng() * Math.PI * 2,
  };

  const canyonCenterAtZ = (z: number): number =>
    canyon.centerX + Math.sin(z * canyon.frequency + canyon.phase) * canyon.amplitude;

  // Deterministic height function (shared identically between server & client)
  const rawHeight = (x: number, z: number): number => {
    // Base rolling sand dunes + wind-carved ridges
    const macro = fbm(x * 0.0085 + 11.3, z * 0.0085 - 7.1, seed, 4);
    const windRidges = ridgedFbm(x * 0.016 - 4.2, z * 0.009 + 9.4, seed + 17, 3);
    const ripples = (fbm(x * 0.045, z * 0.045, seed + 53, 2) - 0.5) * 1.1;
    let h = (macro - 0.42) * 14.5 + windRidges * 6.8 + ripples;

    // Flat scenic spawn basin near (0, 0) extending ahead along +Z toward first ramp
    const spawnDist = Math.hypot(x * 0.85, (z - 12) * 0.72);
    const spawnFlatten = 1 - smoothRange(18, 46, spawnDist);
    h = lerp(h, 2.2, spawnFlatten);

    // Gentle canyon corridor & towering terraced canyon walls
    if (z > canyon.startZ - 40 && z < canyon.endZ + 40) {
      const zMask =
        smoothRange(canyon.startZ - 40, canyon.startZ + 5, z) *
        (1 - smoothRange(canyon.endZ - 5, canyon.endZ + 40, z));
      const dx = Math.abs(x - canyonCenterAtZ(z));
      const wallStart = canyon.width;
      const wallPeak = canyon.width + 18;
      const wallOuter = canyon.width + 46;

      if (dx < wallOuter) {
        // Smooth flat-ish canyon floor
        const floorFactor = 1 - smoothRange(wallStart - 5, wallStart + 2, dx);
        h = lerp(h, 1.0 + Math.sin(z * 0.05) * 0.5, floorFactor * zMask * 0.92);

        // Steep canyon walls rising sharply on both sides
        const rise = smoothRange(wallStart - 1, wallPeak, dx);
        const fall = 1 - smoothRange(wallPeak + 8, wallOuter, dx);
        const rough = 0.78 + 0.45 * ridgedFbm(x * 0.045, z * 0.045, seed + 99, 2);
        // Subtle mesa terrace stepping
        const rawWall = rise * fall * zMask * 24 * rough;
        const terraced = Math.floor(rawWall / 4.2) * 4.2 + (rawWall % 4.2) * 0.55;
        h += lerp(rawWall, terraced, 0.35);
      }
    }

    // Oasis depression with smooth sandy beach
    const oasisDistLocal = Math.hypot(x - oasis.centerX, z - oasis.centerZ);
    if (oasisDistLocal < oasis.greenRadius + 28) {
      const basinT = 1 - smoothRange(oasis.waterRadius - 6, oasis.greenRadius + 22, oasisDistLocal);
      const targetH = oasisDistLocal < oasis.waterRadius
        ? oasis.waterLevel - 0.95 * (1 - oasisDistLocal / oasis.waterRadius)
        : oasis.waterLevel + 0.8 + (oasisDistLocal - oasis.waterRadius) * 0.08;
      h = lerp(h, targetH, basinT * 0.95);
    }

    // Outer towering desert mesa rim so the world feels naturally walled in
    const edgeDist = Math.max(Math.abs(x), Math.abs(z));
    const rimT = smoothRange(WORLD_HALF - 58, WORLD_HALF - 10, edgeDist);
    if (rimT > 0) {
      const rimNoise = 0.78 + 0.48 * fbm(x * 0.022, z * 0.022, seed + 303, 3);
      h += rimT * rimT * 62 * rimNoise;
    }

    return h;
  };

  // Bake grid heightfield so physics collider & visual mesh share exact vertices
  const heights = new Float32Array(GRID_VERTS * GRID_VERTS);
  for (let iz = 0; iz < GRID_VERTS; iz++) {
    const z = -WORLD_HALF + iz * CELL_SIZE;
    for (let ix = 0; ix < GRID_VERTS; ix++) {
      const x = -WORLD_HALF + ix * CELL_SIZE;
      heights[ix + iz * GRID_VERTS] = rawHeight(x, z);
    }
  }

  // Bilinear interpolation matching the heightfield surface triangles closely
  const getHeight = (x: number, z: number): number => {
    const gx = clamp01((x + WORLD_HALF) / WORLD_SIZE) * GRID_SEGMENTS;
    const gz = clamp01((z + WORLD_HALF) / WORLD_SIZE) * GRID_SEGMENTS;
    const x0 = Math.min(GRID_SEGMENTS - 1, Math.floor(gx));
    const z0 = Math.min(GRID_SEGMENTS - 1, Math.floor(gz));
    const fx = gx - x0;
    const fz = gz - z0;

    const h00 = heights[x0 + z0 * GRID_VERTS];
    const h10 = heights[x0 + 1 + z0 * GRID_VERTS];
    const h01 = heights[x0 + (z0 + 1) * GRID_VERTS];
    const h11 = heights[x0 + 1 + (z0 + 1) * GRID_VERTS];

    return lerp(lerp(h00, h10, fx), lerp(h01, h11, fx), fz);
  };

  const getNormal = (x: number, z: number): Vec3 => {
    const eps = 1.5;
    const hL = getHeight(x - eps, z);
    const hR = getHeight(x + eps, z);
    const hD = getHeight(x, z - eps);
    const hU = getHeight(x, z + eps);
    const nx = hL - hR;
    const ny = 2 * eps;
    const nz = hD - hU;
    const len = Math.hypot(nx, ny, nz) || 1;
    return { x: nx / len, y: ny / len, z: nz / len };
  };

  const getSurface = (x: number, z: number): SurfaceType => {
    const oasisDistLocal = Math.hypot(x - oasis.centerX, z - oasis.centerZ);
    if (oasisDistLocal < oasis.greenRadius - 4) {
      return 'oasis';
    }
    if (z > canyon.startZ && z < canyon.endZ) {
      const dx = Math.abs(x - canyonCenterAtZ(z));
      if (dx < canyon.width + 2) {
        return 'packed';
      }
      if (dx < canyon.width + 42) {
        return 'rock';
      }
    }
    const normal = getNormal(x, z);
    if (normal.y < 0.84) {
      return 'rock';
    }
    // Slight packed tracks around spawn hub
    if (Math.hypot(x, z - 10) < 28) {
      return 'packed';
    }
    return 'sand';
  };

  // Spawn slightly south of origin facing +Z directly toward a welcoming stunt ramp & dunes
  const spawnX = 0;
  const spawnZ = 0;
  const spawn = {
    x: spawnX,
    y: getHeight(spawnX, spawnZ) + 1.8,
    z: spawnZ,
    yaw: 0, // facing +Z
  };

  // Stunt ramps placed across landmarks (first ramp directly ahead of spawn!)
  const rampDefsRaw: Array<{ id: string; x: number; z: number; width: number; length: number; height: number; yaw: number; material: 'wood' | 'rock' }> = [
    { id: 'spawn-jump', x: 0, z: 32, width: 7.5, length: 12, height: 3.1, yaw: 0, material: 'wood' },
    { id: 'dune-kicker', x: 32, z: 95, width: 8.5, length: 14, height: 4.1, yaw: 0.35, material: 'wood' },
    { id: 'oasis-launch', x: oasis.centerX - 42, z: oasis.centerZ - 36, width: 8, length: 14, height: 3.9, yaw: 0.72, material: 'wood' },
    { id: 'oasis-exit', x: oasis.centerX + 46, z: oasis.centerZ + 38, width: 8.5, length: 14, height: 4.2, yaw: 0.85, material: 'rock' },
    { id: 'canyon-entry', x: canyonCenterAtZ(-125), z: -125, width: 9, length: 14, height: 3.8, yaw: 0, material: 'rock' },
    { id: 'canyon-mid', x: canyonCenterAtZ(28), z: 28, width: 8.5, length: 14, height: 4.2, yaw: 0.12, material: 'rock' },
    { id: 'canyon-exit', x: canyonCenterAtZ(185), z: 185, width: 9, length: 15, height: 4.5, yaw: -0.08, material: 'rock' },
    { id: 'north-mega', x: 145, z: -110, width: 10, length: 17, height: 5.5, yaw: -0.9, material: 'rock' },
    { id: 'east-roller', x: 245, z: 20, width: 9, length: 15, height: 4.6, yaw: 0.1, material: 'wood' },
    { id: 'south-dune', x: -38, z: 245, width: 9, length: 15, height: 4.4, yaw: 2.9, material: 'wood' },
    { id: 'far-west', x: -305, z: -40, width: 9.5, length: 16, height: 5.0, yaw: 1.4, material: 'rock' },
    { id: 'south-east', x: 220, z: -260, width: 9.5, length: 16, height: 4.8, yaw: -2.2, material: 'wood' },
  ];

  const ramps: RampDef[] = rampDefsRaw.map((r) => ({
    id: r.id,
    position: { x: r.x, y: getHeight(r.x, r.z) - 0.15, z: r.z },
    width: r.width,
    length: r.length,
    height: r.height,
    yaw: r.yaw,
    material: r.material,
  }));

  // Deterministic rock spires and boulders around canyon rim & desert outcrops
  const rocks: RockDef[] = [];
  for (let i = 0; i < 230; i++) {
    const x = (rng() - 0.5) * (WORLD_SIZE - 130);
    const z = (rng() - 0.5) * (WORLD_SIZE - 130);
    // Keep spawn area and ramp lanes clear
    if (Math.hypot(x, z - 16) < 42) continue;
    if (Math.hypot(x - oasis.centerX, z - oasis.centerZ) < oasis.greenRadius) continue;
    if (z > canyon.startZ && z < canyon.endZ && Math.abs(x - canyonCenterAtZ(z)) < canyon.width + 8) continue;
    if (ramps.some((r) => Math.hypot(x - r.position.x, z - r.position.z) < 20)) continue;

    const nearCanyonWall =
      z > canyon.startZ - 25 &&
      z < canyon.endZ + 25 &&
      Math.abs(x - canyonCenterAtZ(z)) > canyon.width + 10 &&
      Math.abs(x - canyonCenterAtZ(z)) < canyon.width + 58;

    const radius = nearCanyonWall ? 4.0 + rng() * 6.5 : 1.8 + rng() * 4.5;
    const height = nearCanyonWall ? 6.0 + rng() * 14.0 : 2.0 + rng() * 6.8;
    rocks.push({
      x,
      y: getHeight(x, z),
      z,
      radius,
      height,
      rotY: rng() * Math.PI * 2,
      variant: Math.floor(rng() * 3),
    });
  }

  // Deterministic palm grove ringing the larger oasis shore
  const palms: PalmDef[] = [];
  const palmCount = 40;
  for (let i = 0; i < palmCount; i++) {
    const angle = (i / palmCount) * Math.PI * 2 + (rng() - 0.5) * 0.28;
    const dist = oasis.waterRadius + 4.0 + rng() * 22.0;
    const x = oasis.centerX + Math.cos(angle) * dist;
    const z = oasis.centerZ + Math.sin(angle) * dist;
    palms.push({
      x,
      y: getHeight(x, z),
      z,
      scale: 0.8 + rng() * 0.65,
      leanX: (rng() - 0.5) * 0.22,
      leanZ: (rng() - 0.5) * 0.22,
      rotY: rng() * Math.PI * 2,
    });
  }

  return {
    seed,
    oasis,
    canyon,
    spawn,
    ramps,
    rocks,
    palms,
    heights,
    getHeight,
    getSurface,
    getNormal,
  };
}
