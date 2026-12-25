import * as THREE from 'three';
import {
  CELL_SIZE,
  CHUNK_COUNT_PER_AXIS,
  CHUNK_SEGMENTS_HI,
  CHUNK_SEGMENTS_LOW,
  CHUNK_SEGMENTS_MID,
  CHUNK_SIZE,
  GRID_VERTS,
  WORLD_HALF,
  type DesertMap,
} from '@shared/terrain';

const LOD0_DIST = 340;
const LOD1_DIST = 680;
const LOD_HYSTERESIS = 35;
const SKIRT_DEPTH = 10;

interface TerrainChunk {
  cx: number;
  cz: number;
  centerX: number;
  centerZ: number;
  currentLod: 0 | 1 | 2;
  mesh: THREE.Mesh;
  geometries: Array<THREE.BufferGeometry | null>; // [LOD0, LOD1, LOD2]
}

const LOD_SEGMENTS: [number, number, number] = [
  CHUNK_SEGMENTS_HI,
  CHUNK_SEGMENTS_MID,
  CHUNK_SEGMENTS_LOW,
];

export class TerrainChunkManager {
  readonly group = new THREE.Group();
  private map: DesertMap;
  private material: THREE.MeshStandardMaterial;
  private chunks: TerrainChunk[] = [];
  private updateTimer = 0;

  // Shared color palette (reused across all chunk builds)
  private sandLight = new THREE.Color('#ebb16d');
  private sandWarm = new THREE.Color('#d98d4c');
  private sandShadow = new THREE.Color('#bd6d39');
  private packedColor = new THREE.Color('#c88854');
  private villageDust = new THREE.Color('#c59261');
  private stuntClay = new THREE.Color('#b87d52');
  private rockLight = new THREE.Color('#a4583c');
  private rockDark = new THREE.Color('#703929');
  private grassColor = new THREE.Color('#5f8743');
  private beachColor = new THREE.Color('#cfa369');
  private skirtColor = new THREE.Color('#8c5335');

  // Reusable temporaries
  private triColor = new THREE.Color();
  private vA = new THREE.Vector3();
  private vB = new THREE.Vector3();
  private vC = new THREE.Vector3();
  private e1 = new THREE.Vector3();
  private e2 = new THREE.Vector3();
  private n = new THREE.Vector3();

  constructor(map: DesertMap, initialFocus: THREE.Vector3) {
    this.map = map;
    this.material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.02,
      flatShading: true,
    });

    for (let cz = 0; cz < CHUNK_COUNT_PER_AXIS; cz++) {
      for (let cx = 0; cx < CHUNK_COUNT_PER_AXIS; cx++) {
        const centerX = -WORLD_HALF + (cx + 0.5) * CHUNK_SIZE;
        const centerZ = -WORLD_HALF + (cz + 0.5) * CHUNK_SIZE;
        const dist = Math.hypot(centerX - initialFocus.x, centerZ - initialFocus.z);
        const lod: 0 | 1 | 2 = dist < LOD0_DIST ? 0 : dist < LOD1_DIST ? 1 : 2;

        const geo = this.buildChunkGeometry(cx, cz, lod);
        const mesh = new THREE.Mesh(geo, this.material);
        mesh.receiveShadow = true;
        mesh.castShadow = false;
        mesh.frustumCulled = true;
        mesh.matrixAutoUpdate = false;
        mesh.updateMatrix();
        this.group.add(mesh);

        const geometries: Array<THREE.BufferGeometry | null> = [null, null, null];
        geometries[lod] = geo;

        this.chunks.push({ cx, cz, centerX, centerZ, currentLod: lod, mesh, geometries });
      }
    }
  }

  getStats(): { totalChunks: number; lod0: number; lod1: number; lod2: number; triangles: number } {
    let lod0 = 0;
    let lod1 = 0;
    let lod2 = 0;
    let triangles = 0;
    for (const c of this.chunks) {
      if (c.currentLod === 0) {
        lod0++;
        triangles += CHUNK_SEGMENTS_HI * CHUNK_SEGMENTS_HI * 2;
      } else if (c.currentLod === 1) {
        lod1++;
        triangles += CHUNK_SEGMENTS_MID * CHUNK_SEGMENTS_MID * 2;
      } else {
        lod2++;
        triangles += CHUNK_SEGMENTS_LOW * CHUNK_SEGMENTS_LOW * 2;
      }
    }
    return { totalChunks: this.chunks.length, lod0, lod1, lod2, triangles };
  }

  update(dt: number, focusPos: THREE.Vector3): void {
    this.updateTimer += dt;
    if (this.updateTimer < 0.25) return;
    this.updateTimer = 0;

    for (const chunk of this.chunks) {
      const dist = Math.hypot(chunk.centerX - focusPos.x, chunk.centerZ - focusPos.z);
      let desired: 0 | 1 | 2 = chunk.currentLod;

      if (chunk.currentLod === 0) {
        if (dist > LOD0_DIST + LOD_HYSTERESIS) desired = dist > LOD1_DIST ? 2 : 1;
      } else if (chunk.currentLod === 1) {
        if (dist < LOD0_DIST - LOD_HYSTERESIS) desired = 0;
        else if (dist > LOD1_DIST + LOD_HYSTERESIS) desired = 2;
      } else {
        if (dist < LOD0_DIST - LOD_HYSTERESIS) desired = 0;
        else if (dist < LOD1_DIST - LOD_HYSTERESIS) desired = 1;
      }

      if (desired !== chunk.currentLod) {
        let geo = chunk.geometries[desired];
        if (!geo) {
          geo = this.buildChunkGeometry(chunk.cx, chunk.cz, desired);
          chunk.geometries[desired] = geo;
        }
        chunk.mesh.geometry = geo;
        chunk.currentLod = desired;
      }
    }
  }

  private buildChunkGeometry(cx: number, cz: number, lod: 0 | 1 | 2): THREE.BufferGeometry {
    const segs = LOD_SEGMENTS[lod];
    const step = CHUNK_SEGMENTS_HI / segs; // 1 for LOD0, 2 for LOD1, 4 for LOD2
    const ixBase = cx * CHUNK_SEGMENTS_HI;
    const izBase = cz * CHUNK_SEGMENTS_HI;

    const surfaceQuads = segs * segs;
    const skirtQuads = segs * 4;
    const totalTris = (surfaceQuads + skirtQuads) * 2;
    const positions = new Float32Array(totalTris * 9);
    const colors = new Float32Array(totalTris * 9);

    let ptr = 0;

    const writeTri = (
      ax: number, ay: number, az: number,
      bx: number, by: number, bz: number,
      cxp: number, cyp: number, czp: number,
      isSkirt = false
    ) => {
      positions[ptr] = ax; positions[ptr + 1] = ay; positions[ptr + 2] = az;
      positions[ptr + 3] = bx; positions[ptr + 4] = by; positions[ptr + 5] = bz;
      positions[ptr + 6] = cxp; positions[ptr + 7] = cyp; positions[ptr + 8] = czp;

      if (isSkirt) {
        const r = this.skirtColor.r;
        const g = this.skirtColor.g;
        const b = this.skirtColor.b;
        colors[ptr] = r; colors[ptr + 1] = g; colors[ptr + 2] = b;
        colors[ptr + 3] = r; colors[ptr + 4] = g; colors[ptr + 5] = b;
        colors[ptr + 6] = r; colors[ptr + 7] = g; colors[ptr + 8] = b;
        ptr += 9;
        return;
      }

      this.vA.set(ax, ay, az);
      this.vB.set(bx, by, bz);
      this.vC.set(cxp, cyp, czp);
      this.e1.subVectors(this.vB, this.vA);
      this.e2.subVectors(this.vC, this.vA);
      this.n.crossVectors(this.e1, this.e2).normalize();

      const midX = (ax + bx + cxp) / 3;
      const midY = (ay + by + cyp) / 3;
      const midZ = (az + bz + czp) / 3;

      const zone = this.map.getZone(midX, midZ);
      const surface = this.map.getSurface(midX, midZ);

      if (surface === 'oasis') {
        if (midY < this.map.oasis.waterLevel + 0.65) {
          this.triColor.copy(this.beachColor);
        } else {
          const d = Math.hypot(midX - this.map.oasis.centerX, midZ - this.map.oasis.centerZ);
          const gBlend = Math.min(1, Math.max(0, 1 - (d - this.map.oasis.waterRadius) / 48));
          this.triColor.copy(this.sandLight).lerp(this.grassColor, 0.35 + gBlend * 0.58);
        }
      } else if (surface === 'rock' || this.n.y < 0.85) {
        const rockMix = Math.min(1, Math.max(0, (0.9 - this.n.y) * 2.5));
        const stripe = Math.sin(midY * 0.65) * 0.5 + 0.5;
        this.triColor.copy(this.rockLight).lerp(this.rockDark, rockMix * 0.6 + stripe * 0.25);
      } else if (zone === 'stunt_park') {
        this.triColor.copy(this.stuntClay).lerp(this.sandWarm, 0.25);
      } else if (zone === 'village') {
        this.triColor.copy(this.villageDust).lerp(this.packedColor, 0.3);
      } else if (surface === 'packed') {
        this.triColor.copy(this.packedColor).lerp(this.sandWarm, 0.25);
      } else {
        const hBlend = Math.min(1, Math.max(0, (midY + 2) / 18));
        const ripple = Math.sin(midX * 0.055 + midZ * 0.04) * 0.5 + 0.5;
        this.triColor
          .copy(this.sandShadow)
          .lerp(this.sandWarm, 0.45 + hBlend * 0.35)
          .lerp(this.sandLight, ripple * 0.3 + hBlend * 0.28);
      }

      const jitter = 0.96 + (((Math.sin(midX * 12.9898 + midZ * 78.233) * 43758.5453) % 1 + 1) % 1) * 0.08;
      const r = Math.min(1, this.triColor.r * jitter);
      const g = Math.min(1, this.triColor.g * jitter);
      const b = Math.min(1, this.triColor.b * jitter);

      colors[ptr] = r; colors[ptr + 1] = g; colors[ptr + 2] = b;
      colors[ptr + 3] = r; colors[ptr + 4] = g; colors[ptr + 5] = b;
      colors[ptr + 6] = r; colors[ptr + 7] = g; colors[ptr + 8] = b;
      ptr += 9;
    };

    const getH = (ix: number, iz: number) => this.map.heights[ix + iz * GRID_VERTS];
    const worldX = (ix: number) => -WORLD_HALF + ix * CELL_SIZE;
    const worldZ = (iz: number) => -WORLD_HALF + iz * CELL_SIZE;

    // Main surface quads
    for (let sz = 0; sz < segs; sz++) {
      const iz0 = izBase + sz * step;
      const iz1 = iz0 + step;
      const z0 = worldZ(iz0);
      const z1 = worldZ(iz1);
      for (let sx = 0; sx < segs; sx++) {
        const ix0 = ixBase + sx * step;
        const ix1 = ix0 + step;
        const x0 = worldX(ix0);
        const x1 = worldX(ix1);
        const h00 = getH(ix0, iz0);
        const h10 = getH(ix1, iz0);
        const h01 = getH(ix0, iz1);
        const h11 = getH(ix1, iz1);
        writeTri(x0, h00, z0, x0, h01, z1, x1, h10, z0);
        writeTri(x1, h10, z0, x0, h01, z1, x1, h11, z1);
      }
    }

    // Downward edge skirts prevent hairline cracks between neighboring LOD levels
    for (let s = 0; s < segs; s++) {
      const ix0 = ixBase + s * step;
      const ix1 = ix0 + step;
      const iz0 = izBase + s * step;
      const iz1 = iz0 + step;

      // North edge (iz = izBase)
      const zN = worldZ(izBase);
      const hn0 = getH(ix0, izBase);
      const hn1 = getH(ix1, izBase);
      writeTri(worldX(ix0), hn0, zN, worldX(ix1), hn1, zN, worldX(ix0), hn0 - SKIRT_DEPTH, zN, true);
      writeTri(worldX(ix1), hn1, zN, worldX(ix1), hn1 - SKIRT_DEPTH, zN, worldX(ix0), hn0 - SKIRT_DEPTH, zN, true);

      // South edge (iz = izBase + CHUNK_SEGMENTS_HI)
      const izS = izBase + CHUNK_SEGMENTS_HI;
      const zS = worldZ(izS);
      const hs0 = getH(ix0, izS);
      const hs1 = getH(ix1, izS);
      writeTri(worldX(ix1), hs1, zS, worldX(ix0), hs0, zS, worldX(ix1), hs1 - SKIRT_DEPTH, zS, true);
      writeTri(worldX(ix0), hs0, zS, worldX(ix0), hs0 - SKIRT_DEPTH, zS, worldX(ix1), hs1 - SKIRT_DEPTH, zS, true);

      // West edge (ix = ixBase)
      const xW = worldX(ixBase);
      const hw0 = getH(ixBase, iz0);
      const hw1 = getH(ixBase, iz1);
      writeTri(xW, hw1, worldZ(iz1), xW, hw0, worldZ(iz0), xW, hw1 - SKIRT_DEPTH, worldZ(iz1), true);
      writeTri(xW, hw0, worldZ(iz0), xW, hw0 - SKIRT_DEPTH, worldZ(iz0), xW, hw1 - SKIRT_DEPTH, worldZ(iz1), true);

      // East edge (ix = ixBase + CHUNK_SEGMENTS_HI)
      const ixE = ixBase + CHUNK_SEGMENTS_HI;
      const xE = worldX(ixE);
      const he0 = getH(ixE, iz0);
      const he1 = getH(ixE, iz1);
      writeTri(xE, he0, worldZ(iz0), xE, he1, worldZ(iz1), xE, he0 - SKIRT_DEPTH, worldZ(iz0), true);
      writeTri(xE, he1, worldZ(iz1), xE, he1 - SKIRT_DEPTH, worldZ(iz1), xE, he0 - SKIRT_DEPTH, worldZ(iz0), true);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    return geo;
  }

  dispose(): void {
    for (const chunk of this.chunks) {
      for (const geo of chunk.geometries) {
        geo?.dispose();
      }
    }
    this.material.dispose();
  }
}
