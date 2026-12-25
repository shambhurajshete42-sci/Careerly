import { PAINT_COLORS, VEHICLE_LIST, VEHICLE_SPECS } from '@shared/vehicles';
import type { VehicleId } from '@shared/types';

export interface GarageSelection {
  vehicleId: VehicleId;
  color: string;
}

const STAT_ROWS: Array<{ key: 'speed' | 'accel' | 'grip' | 'climbing' | 'weight'; label: string }> = [
  { key: 'speed', label: 'Speed' },
  { key: 'accel', label: 'Accel' },
  { key: 'grip', label: 'Grip' },
  { key: 'climbing', label: 'Climb' },
  { key: 'weight', label: 'Weight' },
];

export function renderVehicleStatsHtml(vehicleId: VehicleId): string {
  const spec = VEHICLE_SPECS[vehicleId];
  const bars = STAT_ROWS.map(
    (r) => `
      <div class="stat-row">
        <span class="stat-label">${r.label}</span>
        <div class="stat-track"><div class="stat-fill" style="width:${spec.stats[r.key]}%"></div></div>
        <span class="stat-num">${spec.stats[r.key]}</span>
      </div>
    `
  ).join('');
  return `
    <div class="vs-meta-head">
      <strong>${spec.name}</strong>
      <span class="vs-drive">${spec.driveType} · ${spec.wheels.length}W · ${spec.mass}kg</span>
    </div>
    <div class="vs-sw">
      <div class="vs-pro">+ ${spec.strength}</div>
      <div class="vs-con">- ${spec.weakness}</div>
    </div>
    <div class="stat-list">${bars}</div>
  `;
}

/**
 * Reusable in-game Garage drawer (toggle with V) to swap among all 8 vehicles and 8 paint colors live.
 */
export class GarageDrawer {
  private el: HTMLDivElement;
  private isOpen = false;
  private selection: GarageSelection;
  private onApply: (sel: GarageSelection) => void;
  private cards = new Map<VehicleId, HTMLButtonElement>();
  private swatches = new Map<string, HTMLButtonElement>();
  private detailEl: HTMLDivElement;

  constructor(initial: GarageSelection, onApply: (sel: GarageSelection) => void) {
    this.selection = { ...initial };
    this.onApply = onApply;

    this.el = document.createElement('div');
    this.el.className = 'garage-drawer hidden';
    this.el.innerHTML = `
      <div class="gd-header">
        <div>
          <div class="gd-title">Garage · 8 Vehicles</div>
          <div class="gd-sub">Toggle with <kbd>V</kbd> · Instant swap</div>
        </div>
        <button class="tp-close" title="Close (V)">×</button>
      </div>
      <div class="gd-grid"></div>
      <div class="gd-detail"></div>
      <div class="gd-paint-label">Paint Colour</div>
      <div class="gd-swatches"></div>
    `;

    this.detailEl = this.el.querySelector('.gd-detail') as HTMLDivElement;
    const grid = this.el.querySelector('.gd-grid') as HTMLDivElement;
    const swatchWrap = this.el.querySelector('.gd-swatches') as HTMLDivElement;

    (this.el.querySelector('.tp-close') as HTMLButtonElement).addEventListener('click', () => this.toggle(false));

    for (const v of VEHICLE_LIST) {
      const btn = document.createElement('button');
      btn.className = 'gd-card';
      btn.innerHTML = `<span class="gd-card-name">${v.name}</span><span class="gd-card-tag">${v.driveType} · ${v.maxSpeedKmh}</span>`;
      btn.addEventListener('click', () => {
        this.selection.vehicleId = v.id;
        this.sync();
        this.onApply({ ...this.selection });
        btn.blur();
      });
      grid.appendChild(btn);
      this.cards.set(v.id, btn);
    }

    for (const c of PAINT_COLORS) {
      const sw = document.createElement('button');
      sw.className = 'paint-swatch';
      sw.title = c.name;
      sw.style.background = c.hex;
      sw.addEventListener('click', () => {
        this.selection.color = c.hex;
        this.sync();
        this.onApply({ ...this.selection });
        sw.blur();
      });
      swatchWrap.appendChild(sw);
      this.swatches.set(c.hex.toLowerCase(), sw);
    }

    this.sync();
    document.body.appendChild(this.el);
  }

  setSelection(sel: GarageSelection): void {
    this.selection = { ...sel };
    this.sync();
  }

  private sync(): void {
    for (const [id, btn] of this.cards) {
      btn.classList.toggle('active', id === this.selection.vehicleId);
    }
    for (const [hex, sw] of this.swatches) {
      sw.classList.toggle('active', hex === this.selection.color.toLowerCase());
    }
    this.detailEl.innerHTML = renderVehicleStatsHtml(this.selection.vehicleId);
  }

  toggle(force?: boolean): boolean {
    this.isOpen = force ?? !this.isOpen;
    this.el.classList.toggle('hidden', !this.isOpen);
    return this.isOpen;
  }

  dispose(): void {
    this.el.remove();
  }
}
