import {
  PLAYABLE_HALF,
  WORLD_HALF,
  WORLD_SIZE,
  type DesertMap,
} from '@shared/terrain';

export interface MinimapMarker {
  x: number;
  z: number;
  color: string;
  label?: string;
}

const SIZE = 186;

export class Minimap {
  private container: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private zoneEl: HTMLDivElement;
  private backdrop: HTMLCanvasElement;
  private map: DesertMap;

  constructor(map: DesertMap) {
    this.map = map;

    this.container = document.createElement('div');
    this.container.className = 'minimap-wrap hidden';

    this.zoneEl = document.createElement('div');
    this.zoneEl.className = 'minimap-zone';
    this.zoneEl.textContent = 'Open Dunes';

    this.canvas = document.createElement('canvas');
    this.canvas.width = SIZE;
    this.canvas.height = SIZE;
    this.canvas.className = 'minimap-canvas';
    this.ctx = this.canvas.getContext('2d')!;

    const legend = document.createElement('div');
    legend.className = 'minimap-legend';
    legend.innerHTML = '<span><i class="mm-main"></i>Loop</span><span><i class="mm-short"></i>Shortcut</span><span>1.5 km</span>';

    this.container.append(this.zoneEl, this.canvas, legend);
    document.body.appendChild(this.container);

    this.backdrop = document.createElement('canvas');
    this.backdrop.width = SIZE;
    this.backdrop.height = SIZE;
    this.bakeBackdrop(map);
  }

  private worldToPx(x: number, z: number): [number, number] {
    // Flip X so looking +Z puts left (-X?) wait: with camera facing +Z from behind (-Z), +X is LEFT on screen!
    // Use intuitive compass north-up map (+Z up, +X left) so turning left goes left on minimap!
    const px = ((WORLD_HALF - x) / WORLD_SIZE) * SIZE;
    const py = ((WORLD_HALF - z) / WORLD_SIZE) * SIZE;
    return [px, py];
  }

  setMap(map: DesertMap): void {
    this.map = map;
    this.bakeBackdrop(map);
  }

  private bakeBackdrop(map: DesertMap): void {
    const bctx = this.backdrop.getContext('2d')!;
    const img = bctx.createImageData(SIZE, SIZE);
    const data = img.data;

    for (let py = 0; py < SIZE; py++) {
      const z = WORLD_HALF - (py / SIZE) * WORLD_SIZE;
      for (let px = 0; px < SIZE; px++) {
        const x = WORLD_HALF - (px / SIZE) * WORLD_SIZE;
        const h = map.getHeight(x, z);
        const zone = map.getZone(x, z);
        const oDist = Math.hypot(x - map.oasis.centerX, z - map.oasis.centerZ);

        let r = 198;
        let g = 142;
        let b = 88;

        if (oDist < map.oasis.waterRadius) {
          r = 28; g = 166; b = 168;
        } else if (zone === 'oasis') {
          r = 98; g = 146; b = 78;
        } else if (zone === 'canyon') {
          const ridge = Math.min(1, Math.max(0, (h - 2) / 28));
          r = 160 - ridge * 40; g = 88 - ridge * 26; b = 62 - ridge * 18;
        } else if (zone === 'stunt_park') {
          r = 175; g = 122; b = 82;
        } else if (zone === 'village') {
          r = 188; g = 136; b = 90;
        } else {
          const shade = Math.max(-22, Math.min(28, h * 1.15));
          r = 202 + shade;
          g = 144 + shade * 0.85;
          b = 88 + shade * 0.55;
        }

        // Dim outer unclimbable rim
        if (Math.max(Math.abs(x), Math.abs(z)) > PLAYABLE_HALF) {
          r *= 0.52;
          g *= 0.45;
          b *= 0.42;
        }

        const idx = (py * SIZE + px) * 4;
        data[idx] = Math.max(0, Math.min(255, r));
        data[idx + 1] = Math.max(0, Math.min(255, g));
        data[idx + 2] = Math.max(0, Math.min(255, b));
        data[idx + 3] = 255;
      }
    }
    bctx.putImageData(img, 0, 0);

    // Draw playable boundary border
    const [bx0, by0] = this.worldToPx(PLAYABLE_HALF, PLAYABLE_HALF);
    const [bx1, by1] = this.worldToPx(-PLAYABLE_HALF, -PLAYABLE_HALF);
    bctx.strokeStyle = 'rgba(255, 220, 170, 0.38)';
    bctx.lineWidth = 1;
    bctx.strokeRect(bx0, by0, bx1 - bx0, by1 - by0);

    // Draw main loop & risky shortcut dashed routes
    for (const route of map.routes) {
      bctx.save();
      bctx.beginPath();
      route.points.forEach(([rx, rz], i) => {
        const [px, py] = this.worldToPx(rx, rz);
        if (i === 0) bctx.moveTo(px, py);
        else bctx.lineTo(px, py);
      });
      if (route.kind === 'main') {
        bctx.strokeStyle = 'rgba(255, 244, 220, 0.55)';
        bctx.lineWidth = 2;
      } else {
        bctx.strokeStyle = '#ff9f1c';
        bctx.lineWidth = 2;
        bctx.setLineDash([4, 3]);
      }
      bctx.stroke();
      bctx.restore();
    }

    // Draw stunt ramps as tiny yellow ticks
    bctx.fillStyle = '#fde047';
    for (const ramp of map.ramps) {
      const [rx, ry] = this.worldToPx(ramp.position.x, ramp.position.z);
      bctx.fillRect(rx - 1.5, ry - 1.5, 3, 3);
    }

    // Draw village building footprints
    bctx.fillStyle = '#6b4228';
    for (const bl of map.buildings) {
      const [bx, by] = this.worldToPx(bl.x, bl.z);
      bctx.fillRect(bx - 1.5, by - 1.5, 3, 3);
    }

    // Draw zone short labels
    bctx.font = '800 8px "Segoe UI", system-ui, sans-serif';
    bctx.textAlign = 'center';
    bctx.textBaseline = 'middle';
    const shortLabels: Record<string, string> = {
      dunes: 'DUNES',
      canyon: 'CANYON',
      oasis: 'OASIS',
      village: 'VILLAGE',
      stunt_park: 'STUNTS',
    };
    for (const z of map.zones) {
      const [zx, zy] = this.worldToPx(z.x, z.z);
      bctx.fillStyle = 'rgba(20, 10, 6, 0.72)';
      bctx.fillText(shortLabels[z.id] ?? z.name, zx + 1, zy + 1);
      bctx.fillStyle = '#fff7e6';
      bctx.fillText(shortLabels[z.id] ?? z.name, zx, zy);
    }
  }

  setVisible(visible: boolean): void {
    this.container.classList.toggle('hidden', !visible);
  }

  update(
    playerX: number,
    playerZ: number,
    playerYaw: number,
    playerColor: string,
    remoteMarkers: MinimapMarker[]
  ): void {
    const ctx = this.ctx;
    ctx.drawImage(this.backdrop, 0, 0);

    // Remote player dots
    for (const m of remoteMarkers) {
      const [mx, my] = this.worldToPx(m.x, m.z);
      ctx.fillStyle = m.color;
      ctx.strokeStyle = '#1b110c';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(mx, my, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Local player directional arrow
    const [px, py] = this.worldToPx(playerX, playerZ);
    ctx.save();
    ctx.translate(px, py);
    // In our north-up (+Z up, +X left) map, yaw=0 points straight UP (-Y canvas), CCW yaw turns LEFT (-X)
    ctx.rotate(-playerYaw);
    ctx.fillStyle = playerColor;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -6.5);
    ctx.lineTo(4.8, 5.2);
    ctx.lineTo(0, 2.8);
    ctx.lineTo(-4.8, 5.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    this.zoneEl.textContent = this.map.getZoneName(playerX, playerZ);
  }

  dispose(): void {
    this.container.remove();
  }
}
