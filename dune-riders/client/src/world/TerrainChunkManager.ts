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
  WORLD_SIZE,
  type DesertMap,
} from '@shared/terrain';
import type { DesertTextures } from './ProceduralTextures';

const LOD0_DIST = 340;
const LOD1_DIST = 680;
const LOD_HYSTERESIS = 35;
const SKIRT_DEPTH = 12;

interface TerrainChunk {
  cx: number;
  cz: number;
  centerX: number;
  centerZ: number;
  currentLod: 0 | 1 | 2;
  mesh: THREE.Mesh;
  geometries: Array<THREE.BufferGeometry | null>;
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

  // Natural photoreal-inspired desert palette matching golden-hour sunset
  private sandLight = new THREE.Color('#e4a868');
  private sandWarm = new THREE.Color('#cc8449');
  private sandShadow = new THREE.Color('#a86334');
  private packedColor = new THREE.Color('#be7f4c');
  private trailColor = new THREE.Color('#9f6438');
  private villageDust = new THREE.Color('#bd8856');
  private stuntClay = new THREE.Color('#ae7247');
  private rockLight = new THREE.Color('#9c5a3e');
  private rockDark = new THREE.Color('#663626');
  private grassColor = new THREE.Color('#5a7e3a');
  private beachColor = new THREE.Color('#c89c63');
  private skirtColor = new THREE.Color('#7a452a');

  private triColor = new THREE.Color();

  constructor(map: DesertMap, initialFocus: THREE.Vector3, textures: DesertTextures) {
    this.map = map;
    this.material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: textures.sandGrain,
      normalMap: textures.sandNormal,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughness: 0.88,
      metalness: 0.03,
      flatShading: false,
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
      if (c.currentLod === 0) { lod0++; triangles += CHUNK_SEGMENTS_HI * CHUNK_SEGMENTS_HI * 2; }
      else if (c.currentLod === 1) { lod1++; triangles += CHUNK_SEGMENTS_MID * CHUNK_SEGMENTS_MID * 2; }
      else { lod2++; triangles += CHUNK_SEGMENTS_LOW * CHUNK_SEGMENTS_LOW * 2; }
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

  private sampleVertexColor(x: number, y: number, z: number, ny: number): THREE.Color {
    const zone = this.map.getZone(x, z);
    const surface = this.map.getSurface(x, z);

    if (surface === 'oasis') {
      if (y < this.map.oasis.waterLevel + 0.75) {
        return this.triColor.copy(this.beachColor);
      }
      const d = Math.hypot(x - this.map.oasis.centerX, z - this.map.oasis.centerZ);
      const gBlend = Math.min(1, Math.max(0, 1 - (d - this.map.oasis.waterRadius) / 48));
      return this.triColor.copy(this.sandLight).lerp(this.grassColor, 0.3 + gBlend * 0.62);
    }
    if (surface === 'rock' || ny < 0.85) {
      const rockMix = Math.min(1, Math.max(0, (0.9 - ny) * 2.4));
      const stripe = Math.sin(y * 0.58) * 0.5 + 0.5;
      return this.triColor.copy(this.rockLight).lerp(this.rockDark, rockMix * 0.62 + stripe * 0.25);
    }
    // Natural worn driving track straight from spawn toward the arch & stunt park
    if (z > -20 && z < 320 && Math.abs(x) < 16) {
      const trackT = 1 - Math.abs(x) / 16;
      const rut = Math.exp(-Math.pow((Math.abs(x) - 3.6) / 1.4, 2));
      return this.triColor.copy(this.sandWarm).lerp(this.trailColor, trackT * 0.45 + rut * 0.32);
    }
    if (zone === 'stunt_park') {
      return this.triColor.copy(this.stuntClay).lerp(this.sandWarm, 0.25);
    }
    if (zone === 'village') {
      return this.triColor.copy(this.villageDust).lerp(this.packedColor, 0.3);
    }
    if (surface === 'packed') {
      return this.triColor.copy(this.packedColor).lerp(this.sandWarm, 0.25);
    }
    const hBlend = Math.min(1, Math.max(0, (y + 2) / 18));
    const ripple = Math.sin(x * 0.045 + z * 0.032) * 0.5 + 0.5;
    return this.triColor
      .copy(this.sandShadow)
      .lerp(this.sandWarm, 0.45 + hBlend * 0.35)
      .lerp(this.sandLight, ripple * 0.28 + hBlend * 0.3);
  }

  private buildChunkGeometry(cx: number, cz: number, lod: 0 | 1 | 2): THREE.BufferGeometry {
    const segs = LOD_SEGMENTS[lod];
    const step = CHUNK_SEGMENTS_HI / segs;
    const ixBase = cx * CHUNK_SEGMENTS_HI;
    const izBase = cz * CHUNK_SEGMENTS_HI;

    const vertsPerSide = segs + 1;
    const mainVertCount = vertsPerSide * vertsPerSide;
    const skirtVertCount = (segs + 1) * 8; // 4 edges * 2 rows (top + bottom)
    const totalVerts = mainVertCount + skirtVertCount;

    const positions = new Float32Array(totalVerts * 3);
    const normals = new Float32Array(totalVerts * 3);
    const uvs = new Float32Array(totalVerts * 2);
    const colors = new Float32Array(totalVerts * 3);
    const indices: number[] = [];

    const getH = (ix: number, iz: number) => this.map.heights[ix + iz * GRID_VERTS];
    const worldX = (ix: number) => -WORLD_HALF + ix * CELL_SIZE;
    const worldZ = (iz: number) => -WORLD_HALF + iz * CELL_SIZE;

    // Indexed smooth main grid (uses continuous analytical normal across chunk borders = zero seams!)
    let vIdx = 0;
    for (let sz = 0; sz <= segs; sz++) {
      const iz = izBase + sz * step;
      const z = worldZ(iz);
      for (let sx = 0; sx <= segs; sx++) {
        const ix = ixBase + sx * step;
        const x = worldX(ix);
        const y = getH(ix, iz);
        const n = this.map.getNormal(x, z);
        const col = this.sampleVertexColor(x, y, z, n.y);

        positions[vIdx * 3] = x;
        positions[vIdx * 3 + 1] = y;
        positions[vIdx * 3 + 2] = z;

        normals[vIdx * 3] = n.x;
        normals[vIdx * 3 + 1] = n.y;
        normals[vIdx * 3 + 2] = n.z;

        // World-space UVs so sand ripple bump maps stay uniform across all LODs!
        uvs[vIdx * 2] = (x + WORLD_HALF) / WORLD_SIZE;
        uvs[vIdx * 2 + 1] = (z + WORLD_HALF) / WORLD_SIZE;

        colors[vIdx * 3] = col.r;
        colors[vIdx * 3 + 1] = col.g;
        colors[vIdx * 3 + 2] = col.b;
        vIdx++;
      }
    }

    for (let sz = 0; sz < segs; sz++) {
      for (let sx = 0; sx < segs; sx++) {
        const a = sz * vertsPerSide + sx;
        const b = a + 1;
        const c = a + vertsPerSide;
        const d = c + 1;
        // CCW upward-facing winding
        indices.push(a, c, b);
        indices.push(b, c, d);
      }
    }

    // Downward skirts along all 4 chunk borders for crack-free LOD transitions
    const addSkirt = (ixFn: (s: number) => number, izFn: (s: number) => number, flip: boolean) => {
      const start = vIdx;
      for (let s = 0; s <= segs; s++) {
        const ix = ixFn(s);
        const iz = izFn(s);
        const x = worldX(ix);
        const y = getH(ix, iz);
        const z = worldZ(iz);
        // Top skirt vert
        positions[vIdx * 3] = x; positions[vIdx * 3 + 1] = y; positions[vIdx * 3 + 2] = z;
        normals[vIdx * 3] = 0; normals[vIdx * 3 + 1] = 1; normals[vIdx * 3 + 2] = 0;
        uvs[vIdx * 2] = 0; uvs[vIdx * 2 + 1] = 0;
        colors[vIdx * 3] = this.skirtColor.r; colors[vIdx * 3 + 1] = this.skirtColor.g; colors[vIdx * 3 + 2] = this.skirtColor.b;
        vIdx++;
        // Bottom skirt vert
        positions[vIdx * 3] = x; positions[vIdx * 3 + 1] = y - SKIRT_DEPTH; positions[vIdx * 3 + 2] = z;
        normals[vIdx * 3] = 0; normals[vIdx * 3 + 1] = 1; normals[vIdx * 3 + 2] = 0;
        uvs[vIdx * 2] = 0; uvs[vIdx * 2 + 1] = 0;
        colors[vIdx * 3] = this.skirtColor.r; colors[vIdx * 3 + 1] = this.skirtColor.g; colors[vIdx * 3 + 2] = this.skirtColor.b;
        vIdx++;
      }
      for (let s = 0; s < segs; s++) {
        const t0 = start + s * 2;
        const b0 = t0 + 1;
        const t1 = t0 + 2;
        const b1 = t0 + 3;
        if (flip) {
          indices.push(t0, b0, t1);
          indices.push(t1, b0, b1);
        } else {
          indices.push(t0, t1, b0);
          indices.push(t1, b1, b0);
        }
      }
    };

    addSkirt((s) => ixBase + s * step, () => izBase, false);
    addSkirt((s) => ixBase + s * step, () => izBase + CHUNK_SEGMENTS_HI, true);
    addSkirt(() => ixBase, (s) => izBase + s * step, true);
    addSkirt(() => ixBase + CHUNK_SEGMENTS_HI, (s) => izBase + s * step, false);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeBoundingSphere();
    return geo;
  }

  dispose(): void {
    for (const chunk of this.chunks) {
      for (const geo of chunk.geometries) geo?.dispose();
    }
    this.material.dispose();
  }
}
