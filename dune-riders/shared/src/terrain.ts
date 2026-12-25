import type { SurfaceType, Vec3 } from './types';

export const WORLD_SIZE = 1536; // ~1.54 km x 1.54 km
export const WORLD_HALF = WORLD_SIZE / 2; // 768m
export const PLAYABLE_HALF = WORLD_HALF - 44; // 724m — hard perimeter inside outer rim cliffs

export const CHUNK_COUNT_PER_AXIS = 8; // 8 x 8 = 64 terrain chunks
export const CHUNK_SIZE = WORLD_SIZE / CHUNK_COUNT_PER_AXIS; // 192m per chunk
export const CHUNK_SEGMENTS_HI = 32; // 6.0m vertex spacing (LOD0)
export const CHUNK_SEGMENTS_MID = 16; // 12.0m vertex spacing (LOD1)
export const CHUNK_SEGMENTS_LOW = 8; // 24.0m vertex spacing (LOD2)

export const GRID_SEGMENTS = CHUNK_COUNT_PER_AXIS * CHUNK_SEGMENTS_HI; // 256
export const GRID_VERTS = GRID_SEGMENTS + 1; // 257 (257x257 = 66,049 height samples)
export const CELL_SIZE = WORLD_SIZE / GRID_SEGMENTS; // 6.0m
export const DEFAULT_SEED = 4242;

export type ZoneId = 'dunes' | 'canyon' | 'oasis' | 'village' | 'stunt_park';

export interface ZoneLabelDef {
  id: ZoneId;
  name: string;
  x: number;
  z: number;
  radius: number;
  color: string;
}

export interface RampDef {
  id: string;
  position: Vec3; // base center at ground level
  width: number;
  length: number;
  height: number;
  /** Y rotation in radians (0 = climbs toward +Z). */
  yaw: number;
  material: 'wood' | 'rock' | 'steel';
}

export interface PlatformDef {
  id: string;
  position: Vec3; // center of top-ish slab
  width: number;
  length: number;
  thickness: number;
  yaw: number;
  material: 'wood' | 'steel' | 'rock';
}

export interface BuildingDef {
  id: string;
  x: number;
  y: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  rotY: number;
  kind: 'house' | 'tower' | 'wall' | 'ruin';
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

export interface RouteLineDef {
  id: string;
  kind: 'main' | 'shortcut';
  points: Array<[number, number]>; // [x, z]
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

export interface VillageDef {
  centerX: number;
  centerZ: number;
  radius: number;
}

export interface StuntParkDef {
  centerX: number;
  centerZ: number;
  radius: number;
}

export interface DesertMap {
  seed: number;
  oasis: OasisDef;
  canyon: CanyonDef;
  village: VillageDef;
  stuntPark: StuntParkDef;
  zones: ZoneLabelDef[];
  routes: RouteLineDef[];
  spawn: { x: number; y: number; z: number; yaw: number };
  ramps: RampDef[];
  platforms: PlatformDef[];
  buildings: BuildingDef[];
  rocks: RockDef[];
  palms: PalmDef[];
  /** Grid heights stored as heights[ix + iz * GRID_VERTS]. */
  heights: Float32Array;
  getHeight(x: number, z: number): number;
  getSurface(x: number, z: number): SurfaceType;
  getZone(x: number, z: number): ZoneId;
  getZoneName(x: number, z: number): string;
  getNormal(x: number, z: number): Vec3;
}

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

export const ZONE_NAMES: Record<ZoneId, string> = {
  dunes: 'Open Dunes',
  canyon: 'Rocky Canyon',
  oasis: 'Oasis',
  village: 'Abandoned Village',
  stunt_park: 'Stunt Park',
};

export function generateDesertMap(seed = DEFAULT_SEED): DesertMap {
  const rng = createRng(seed);

  // 1. Oasis (Northeast sector)
  const oasis: OasisDef = {
    centerX: 300 + (rng() - 0.5) * 60,
    centerZ: 270 + (rng() - 0.5) * 50,
    waterRadius: 48,
    greenRadius: 105,
    waterLevel: -0.6,
  };

  // 2. Rocky Canyon (Western N-S winding corridor)
  const canyon: CanyonDef = {
    centerX: -320 + (rng() - 0.5) * 50,
    startZ: -490,
    endZ: 490,
    width: 26,
    amplitude: 56 + rng() * 20,
    frequency: 0.0095,
    phase: rng() * Math.PI * 2,
  };

  const canyonCenterAtZ = (z: number): number =>
    canyon.centerX + Math.sin(z * canyon.frequency + canyon.phase) * canyon.amplitude;

  // 3. Abandoned Village (Southeast sector)
  const village: VillageDef = {
    centerX: 310 + (rng() - 0.5) * 50,
    centerZ: -290 + (rng() - 0.5) * 50,
    radius: 108,
  };

  // 4. Stunt Park (North-Central, directly ahead beyond the opening dunes!)
  const stuntPark: StuntParkDef = {
    centerX: 0,
    centerZ: 290,
    radius: 118,
  };

  const zones: ZoneLabelDef[] = [
    { id: 'dunes', name: 'OPEN DUNES', x: 0, z: -220, radius: 180, color: '#eab308' },
    { id: 'canyon', name: 'ROCKY CANYON', x: canyon.centerX, z: 0, radius: 95, color: '#ea580c' },
    { id: 'oasis', name: 'OASIS', x: oasis.centerX, z: oasis.centerZ, radius: oasis.greenRadius, color: '#14b8a6' },
    { id: 'village', name: 'ABANDONED VILLAGE', x: village.centerX, z: village.centerZ, radius: village.radius, color: '#d97706' },
    { id: 'stunt_park', name: 'STUNT PARK', x: stuntPark.centerX, z: stuntPark.centerZ, radius: stuntPark.radius, color: '#f97316' },
  ];

  // Height function shared deterministically by physics & chunked terrain meshes
  const rawHeight = (x: number, z: number): number => {
    // Sweeping golden desert dune seas across the 1.54km map
    const macro = fbm(x * 0.0052 + 11.3, z * 0.0052 - 7.1, seed, 4);
    const windRidges = ridgedFbm(x * 0.011 - 4.2, z * 0.0068 + 9.4, seed + 17, 3);
    const ripples = (fbm(x * 0.032, z * 0.032, seed + 53, 2) - 0.5) * 1.4;
    let h = (macro - 0.42) * 20.0 + windRidges * 9.5 + ripples;

    // Scenic flat hub around spawn (0, 0) pointing straight toward the Stunt Park
    const spawnDist = Math.hypot(x * 0.85, (z - 16) * 0.72);
    const spawnFlat = 1 - smoothRange(26, 72, spawnDist);
    h = lerp(h, 2.4, spawnFlat);

    // Stunt Park: wide flat packed bowl ringed by gentle sculpted banks
    const spDist = Math.hypot(x - stuntPark.centerX, z - stuntPark.centerZ);
    if (spDist < stuntPark.radius + 36) {
      const bowlT = 1 - smoothRange(stuntPark.radius - 14, stuntPark.radius + 32, spDist);
      h = lerp(h, 2.2, bowlT * 0.96);
    }

    // Abandoned Village: dusty plateau flat for adobe ruins & alley shortcut
    const vDist = Math.hypot(x - village.centerX, z - village.centerZ);
    if (vDist < village.radius + 36) {
      const vT = 1 - smoothRange(village.radius - 18, village.radius + 32, vDist);
      h = lerp(h, 4.6, vT * 0.93);
    }

    // Rocky Canyon: deep flat floor + steep terraced walls + EAST RIM SHORTCUT ledge!
    if (z > canyon.startZ - 60 && z < canyon.endZ + 60) {
      const zMask =
        smoothRange(canyon.startZ - 60, canyon.startZ + 12, z) *
        (1 - smoothRange(canyon.endZ - 12, canyon.endZ + 60, z));
      const offsetFromCenter = x - canyonCenterAtZ(z);
      const dx = Math.abs(offsetFromCenter);
      const wallStart = canyon.width;
      const wallPeak = canyon.width + 26;
      const wallOuter = canyon.width + 78;

      if (dx < wallOuter) {
        const floorFactor = 1 - smoothRange(wallStart - 6, wallStart + 4, dx);
        h = lerp(h, 1.0 + Math.sin(z * 0.035) * 0.6, floorFactor * zMask * 0.95);

        const rise = smoothRange(wallStart - 2, wallPeak, dx);
        const fall = 1 - smoothRange(wallPeak + 14, wallOuter, dx);
        const rough = 0.78 + 0.42 * ridgedFbm(x * 0.036, z * 0.036, seed + 99, 2);
        const rawWall = rise * fall * zMask * 34 * rough;
        const terraced = Math.floor(rawWall / 5.2) * 5.2 + (rawWall % 5.2) * 0.5;
        h += lerp(rawWall, terraced, 0.35);

        // Risky Canyon Rim Shortcut shelf along the east rim (+side)
        if (offsetFromCenter > canyon.width + 18 && offsetFromCenter < canyon.width + 44) {
          const ledgeT =
            smoothRange(canyon.width + 18, canyon.width + 24, offsetFromCenter) *
            (1 - smoothRange(canyon.width + 38, canyon.width + 44, offsetFromCenter));
          h = lerp(h, 17.5, ledgeT * zMask * 0.78);
        }
      }
    }

    // Oasis depression with shallow turquoise lagoon & lush banks
    const oDist = Math.hypot(x - oasis.centerX, z - oasis.centerZ);
    if (oDist < oasis.greenRadius + 44) {
      const basinT = 1 - smoothRange(oasis.waterRadius - 8, oasis.greenRadius + 36, oDist);
      const targetH =
        oDist < oasis.waterRadius
          ? oasis.waterLevel - 1.35 * (1 - oDist / oasis.waterRadius)
          : oasis.waterLevel + 0.85 + (oDist - oasis.waterRadius) * 0.065;
      h = lerp(h, targetH, basinT * 0.96);
    }

    // Towering unclimbable outer desert mesa rim framing the 1.54km world
    const edgeDist = Math.max(Math.abs(x), Math.abs(z));
    const rimT = smoothRange(WORLD_HALF - 78, WORLD_HALF - 16, edgeDist);
    if (rimT > 0) {
      const rimNoise = 0.78 + 0.48 * fbm(x * 0.018, z * 0.018, seed + 303, 3);
      h += rimT * rimT * 86 * rimNoise;
    }

    return h;
  };

  // Bake master heightfield (exact 1:1 source for both Rapier physics and LOD0 chunks)
  const heights = new Float32Array(GRID_VERTS * GRID_VERTS);
  for (let iz = 0; iz < GRID_VERTS; iz++) {
    const z = -WORLD_HALF + iz * CELL_SIZE;
    for (let ix = 0; ix < GRID_VERTS; ix++) {
      const x = -WORLD_HALF + ix * CELL_SIZE;
      heights[ix + iz * GRID_VERTS] = rawHeight(x, z);
    }
  }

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
    const eps = 2.0;
    const nx = getHeight(x - eps, z) - getHeight(x + eps, z);
    const ny = 2 * eps;
    const nz = getHeight(x, z - eps) - getHeight(x, z + eps);
    const len = Math.hypot(nx, ny, nz) || 1;
    return { x: nx / len, y: ny / len, z: nz / len };
  };

  const getZone = (x: number, z: number): ZoneId => {
    if (Math.hypot(x - oasis.centerX, z - oasis.centerZ) < oasis.greenRadius) return 'oasis';
    if (Math.hypot(x - village.centerX, z - village.centerZ) < village.radius) return 'village';
    if (Math.hypot(x - stuntPark.centerX, z - stuntPark.centerZ) < stuntPark.radius) return 'stunt_park';
    if (z > canyon.startZ && z < canyon.endZ && Math.abs(x - canyonCenterAtZ(z)) < canyon.width + 58) return 'canyon';
    return 'dunes';
  };

  const getZoneName = (x: number, z: number): string => ZONE_NAMES[getZone(x, z)];

  const getSurface = (x: number, z: number): SurfaceType => {
    const zone = getZone(x, z);
    if (zone === 'oasis') return 'oasis';
    if (zone === 'stunt_park') return 'packed';
    if (zone === 'village') return 'packed';
    if (zone === 'canyon') {
      const dx = Math.abs(x - canyonCenterAtZ(z));
      if (dx < canyon.width + 3) return 'packed';
      return 'rock';
    }
    if (getNormal(x, z).y < 0.84) return 'rock';
    if (Math.hypot(x, z - 16) < 42) return 'packed';
    return 'sand';
  };

  // Spawn slightly south of origin facing +Z directly toward first jump & Stunt Park
  const spawn = {
    x: 0,
    y: getHeight(0, 0) + 1.8,
    z: 0,
    yaw: 0,
  };

  // Elevated platforms (Stunt Park tabletop/skybridge + Oasis fast wooden causeway!)
  const spY = getHeight(stuntPark.centerX, stuntPark.centerZ);
  const platforms: PlatformDef[] = [
    // Stunt Park central tabletop deck
    {
      id: 'sp-tabletop',
      position: { x: 0, y: spY + 4.0, z: stuntPark.centerZ },
      width: 16,
      length: 34,
      thickness: 1.0,
      yaw: 0,
      material: 'steel',
    },
    // Stunt Park high narrow risky skybridge
    {
      id: 'sp-skybridge',
      position: { x: -34, y: spY + 6.4, z: stuntPark.centerZ + 18 },
      width: 8.5,
      length: 38,
      thickness: 0.9,
      yaw: 0,
      material: 'steel',
    },
    // Oasis wooden shortcut causeway skimming straight across the lagoon!
    {
      id: 'oasis-causeway',
      position: { x: oasis.centerX, y: oasis.waterLevel + 0.65, z: oasis.centerZ },
      width: 9.0,
      length: oasis.waterRadius * 2 + 18,
      thickness: 0.65,
      yaw: 0.52,
      material: 'wood',
    },
  ];

  // Stunt ramps connecting zones, stunt park lines & risky shortcuts (18 total!)
  const rampDefsRaw: Array<{ id: string; x: number; z: number; width: number; length: number; height: number; yaw: number; material: 'wood' | 'rock' | 'steel' }> = [
    // Opening highway
    { id: 'spawn-jump', x: 0, z: 36, width: 8.5, length: 13, height: 3.1, yaw: 0, material: 'wood' },
    { id: 'mid-dune-kicker', x: 24, z: 120, width: 9.5, length: 15, height: 4.0, yaw: 0.12, material: 'wood' },

    // Stunt Park centerpiece (tabletop entry/exit + risky skybridge + twin side kickers)
    { id: 'sp-table-in', x: 0, z: stuntPark.centerZ - 26, width: 16, length: 18, height: 4.5, yaw: 0, material: 'steel' },
    { id: 'sp-table-out', x: 0, z: stuntPark.centerZ + 26, width: 16, length: 18, height: 4.5, yaw: Math.PI, material: 'steel' },
    { id: 'sp-sky-in', x: -34, z: stuntPark.centerZ - 14, width: 8.5, length: 24, height: 6.8, yaw: 0, material: 'steel' },
    { id: 'sp-sky-out', x: -34, z: stuntPark.centerZ + 50, width: 8.5, length: 24, height: 6.8, yaw: Math.PI, material: 'steel' },
    { id: 'sp-east-mega', x: 42, z: stuntPark.centerZ - 8, width: 10, length: 18, height: 6.2, yaw: 0, material: 'steel' },
    { id: 'sp-east-return', x: 42, z: stuntPark.centerZ + 48, width: 10, length: 16, height: 5.0, yaw: Math.PI, material: 'wood' },
    { id: 'sp-west-quarter', x: -68, z: stuntPark.centerZ + 12, width: 10, length: 15, height: 4.8, yaw: Math.PI / 2, material: 'wood' },

    // Rocky Canyon floor & rim shortcut launchers
    { id: 'canyon-south-in', x: canyonCenterAtZ(-340), z: -340, width: 10, length: 15, height: 4.2, yaw: 0, material: 'rock' },
    { id: 'canyon-mid-jump', x: canyonCenterAtZ(0), z: 0, width: 9.5, length: 16, height: 4.6, yaw: 0.08, material: 'rock' },
    { id: 'canyon-north-out', x: canyonCenterAtZ(310), z: 310, width: 10, length: 16, height: 4.5, yaw: -0.1, material: 'rock' },
    { id: 'canyon-rim-kicker', x: canyonCenterAtZ(-60) + canyon.width + 31, z: -60, width: 8.5, length: 15, height: 4.0, yaw: 0, material: 'rock' },

    // Oasis launchers
    { id: 'oasis-shore-in', x: oasis.centerX - 66, z: oasis.centerZ - 32, width: 9, length: 14, height: 3.8, yaw: 1.0, material: 'wood' },
    { id: 'oasis-shore-out', x: oasis.centerX + 68, z: oasis.centerZ + 46, width: 9, length: 14, height: 3.8, yaw: 0.7, material: 'wood' },

    // Abandoned Village bypass & dunes
    { id: 'village-plaza-jump', x: village.centerX + 26, z: village.centerZ + 52, width: 9, length: 14, height: 3.9, yaw: -2.6, material: 'wood' },
    { id: 'open-dunes-mega', x: 85, z: -310, width: 11, length: 18, height: 5.8, yaw: -0.4, material: 'rock' },
    { id: 'far-south-ridge', x: -120, z: -480, width: 10, length: 17, height: 5.4, yaw: 0.7, material: 'rock' },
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

  // Abandoned Village low-poly mud-brick ruins (arranged with a clear central alley shortcut!)
  const buildings: BuildingDef[] = [];
  const vX = village.centerX;
  const vZ = village.centerZ;
  const alleyAngle = -0.35;
  const cosA = Math.cos(alleyAngle);
  const sinA = Math.sin(alleyAngle);
  const localToWorld = (lx: number, lz: number): [number, number] => [
    vX + lx * cosA - lz * sinA,
    vZ + lx * sinA + lz * cosA,
  ];

  const villageLayout: Array<{ lx: number; lz: number; w: number; d: number; h: number; kind: BuildingDef['kind'] }> = [
    // Left side of alley
    { lx: -24, lz: -52, w: 12, d: 10, h: 6.5, kind: 'house' },
    { lx: -28, lz: -28, w: 14, d: 12, h: 5.5, kind: 'ruin' },
    { lx: -22, lz: -4, w: 10, d: 14, h: 7.2, kind: 'house' },
    { lx: -26, lz: 24, w: 10, d: 10, h: 15.0, kind: 'tower' }, // iconic watchtower landmark
    { lx: -24, lz: 48, w: 14, d: 10, h: 5.2, kind: 'ruin' },
    { lx: -56, lz: -18, w: 16, d: 11, h: 6.0, kind: 'house' },
    { lx: -54, lz: 18, w: 13, d: 12, h: 5.0, kind: 'ruin' },
    // Right side of alley
    { lx: 24, lz: -50, w: 14, d: 11, h: 6.0, kind: 'house' },
    { lx: 26, lz: -22, w: 11, d: 15, h: 7.0, kind: 'house' },
    { lx: 24, lz: 8, w: 13, d: 10, h: 5.0, kind: 'ruin' },
    { lx: 28, lz: 34, w: 12, d: 12, h: 6.8, kind: 'house' },
    { lx: 56, lz: -30, w: 15, d: 11, h: 5.8, kind: 'house' },
    { lx: 54, lz: 14, w: 14, d: 12, h: 4.8, kind: 'ruin' },
    // Crumbling outer market walls
    { lx: -40, lz: -66, w: 16, d: 2.4, h: 3.4, kind: 'wall' },
    { lx: 40, lz: 60, w: 18, d: 2.4, h: 3.6, kind: 'wall' },
  ];

  villageLayout.forEach((b, idx) => {
    const [bx, bz] = localToWorld(b.lx, b.lz);
    buildings.push({
      id: `v-bldg-${idx}`,
      x: bx,
      y: getHeight(bx, bz),
      z: bz,
      width: b.w,
      depth: b.d,
      height: b.h,
      rotY: -alleyAngle,
      kind: b.kind,
    });
  });

  // Minimap main loop & risky shortcut overlays
  const routes: RouteLineDef[] = [
    // Main grand desert loop connecting all 5 zones
    {
      id: 'main-loop',
      kind: 'main',
      points: [
        [0, 0],
        [0, stuntPark.centerZ - 110],
        [135, stuntPark.centerZ],
        [oasis.centerX - 80, oasis.centerZ + 40],
        [oasis.centerX + 85, oasis.centerZ - 40],
        [village.centerX + 95, village.centerZ + 30],
        [village.centerX + 10, village.centerZ - 105],
        [40, -340],
        [canyonCenterAtZ(-340), -340],
        [canyonCenterAtZ(-120), -120],
        [canyonCenterAtZ(120), 120],
        [canyonCenterAtZ(330), 330],
        [-140, 290],
        [0, stuntPark.centerZ - 110],
      ],
    },
    // Risky shortcut 1: Canyon East Rim ridge
    {
      id: 'shortcut-canyon-rim',
      kind: 'shortcut',
      points: [
        [canyonCenterAtZ(-260) + canyon.width + 31, -260],
        [canyonCenterAtZ(-60) + canyon.width + 31, -60],
        [canyonCenterAtZ(140) + canyon.width + 31, 140],
        [canyonCenterAtZ(300) + canyon.width + 31, 300],
      ],
    },
    // Risky shortcut 2: Oasis lagoon causeway
    {
      id: 'shortcut-oasis-bridge',
      kind: 'shortcut',
      points: [
        [oasis.centerX - 42, oasis.centerZ - 64],
        [oasis.centerX, oasis.centerZ],
        [oasis.centerX + 42, oasis.centerZ + 64],
      ],
    },
    // Risky shortcut 3: Abandoned Village tight central alley
    {
      id: 'shortcut-village-alley',
      kind: 'shortcut',
      points: [
        localToWorld(0, -76),
        localToWorld(0, 0),
        localToWorld(0, 76),
      ],
    },
    // Risky shortcut 4: Stunt Park Skybridge
    {
      id: 'shortcut-stunt-skybridge',
      kind: 'shortcut',
      points: [
        [-34, stuntPark.centerZ - 55],
        [-34, stuntPark.centerZ + 78],
      ],
    },
  ];

  // Deterministic rock spires & boulders (340 across the 1.54km desert)
  const rocks: RockDef[] = [];
  for (let i = 0; i < 340; i++) {
    const x = (rng() - 0.5) * (WORLD_SIZE - 180);
    const z = (rng() - 0.5) * (WORLD_SIZE - 180);
    if (Math.hypot(x, z - 18) < 55) continue;
    if (Math.hypot(x - oasis.centerX, z - oasis.centerZ) < oasis.greenRadius + 8) continue;
    if (Math.hypot(x - stuntPark.centerX, z - stuntPark.centerZ) < stuntPark.radius + 14) continue;
    if (Math.hypot(x - village.centerX, z - village.centerZ) < village.radius + 12) continue;
    if (z > canyon.startZ && z < canyon.endZ && Math.abs(x - canyonCenterAtZ(z)) < canyon.width + 12) continue;
    if (ramps.some((r) => Math.hypot(x - r.position.x, z - r.position.z) < 26)) continue;

    const nearCanyonWall =
      z > canyon.startZ - 35 &&
      z < canyon.endZ + 35 &&
      Math.abs(x - canyonCenterAtZ(z)) > canyon.width + 14 &&
      Math.abs(x - canyonCenterAtZ(z)) < canyon.width + 78;

    const radius = nearCanyonWall ? 5.0 + rng() * 8.5 : 2.2 + rng() * 5.8;
    const height = nearCanyonWall ? 8.0 + rng() * 19.0 : 2.4 + rng() * 9.0;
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

  // Palm grove ringing the Oasis shore (58 palms)
  const palms: PalmDef[] = [];
  const palmCount = 58;
  for (let i = 0; i < palmCount; i++) {
    const angle = (i / palmCount) * Math.PI * 2 + (rng() - 0.5) * 0.25;
    const dist = oasis.waterRadius + 6.0 + rng() * 36.0;
    const x = oasis.centerX + Math.cos(angle) * dist;
    const z = oasis.centerZ + Math.sin(angle) * dist;
    // Keep causeway landing clear
    if (Math.hypot(x - oasis.centerX, z - oasis.centerZ) < oasis.waterRadius + 10 && Math.abs(Math.sin(angle - 0.52)) < 0.28) continue;
    palms.push({
      x,
      y: getHeight(x, z),
      z,
      scale: 0.85 + rng() * 0.72,
      leanX: (rng() - 0.5) * 0.22,
      leanZ: (rng() - 0.5) * 0.22,
      rotY: rng() * Math.PI * 2,
    });
  }

  return {
    seed,
    oasis,
    canyon,
    village,
    stuntPark,
    zones,
    routes,
    spawn,
    ramps,
    platforms,
    buildings,
    rocks,
    palms,
    heights,
    getHeight,
    getSurface,
    getZone,
    getZoneName,
    getNormal,
  };
}
