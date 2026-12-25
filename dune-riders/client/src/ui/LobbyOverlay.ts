import { DEFAULT_SEED } from '@shared/terrain';
import { normalizeRoomCode } from '@shared/protocol';
import { PAINT_COLORS, VEHICLE_LIST } from '@shared/vehicles';
import type { VehicleId } from '@shared/types';
import { renderVehicleStatsHtml } from './VehicleSelector';

const NAME_STORAGE_KEY = 'dune_riders_player_name';
const VEHICLE_STORAGE_KEY = 'dune_riders_vehicle_id';
const COLOR_STORAGE_KEY = 'dune_riders_vehicle_color';

export interface LobbyCallbacks {
  onCreateRoom: (name: string, seed: number, vehicleId: VehicleId, color: string) => Promise<void>;
  onJoinRoom: (code: string, name: string, vehicleId: VehicleId, color: string) => Promise<void>;
  onSoloPlay: (name: string, seed: number, vehicleId: VehicleId, color: string) => void;
  onSelectionChange?: (vehicleId: VehicleId, color: string) => void;
}

export class LobbyOverlay {
  private el: HTMLDivElement;
  private statusEl: HTMLDivElement;
  private nameInput: HTMLInputElement;
  private codeInput: HTMLInputElement;
  private seedInput: HTMLInputElement;
  private statsEl: HTMLDivElement;
  private buttons: HTMLButtonElement[] = [];
  private selectedVehicle: VehicleId;
  private selectedColor: string;

  constructor(callbacks: LobbyCallbacks) {
    const savedName = (() => { try { return localStorage.getItem(NAME_STORAGE_KEY) || ''; } catch { return ''; } })();
    const savedVehicle = (() => { try { return (localStorage.getItem(VEHICLE_STORAGE_KEY) as VehicleId) || 'buggy'; } catch { return 'buggy' as VehicleId; } })();
    const savedColor = (() => { try { return localStorage.getItem(COLOR_STORAGE_KEY) || PAINT_COLORS[0].hex; } catch { return PAINT_COLORS[0].hex; } })();

    this.selectedVehicle = VEHICLE_LIST.some((v) => v.id === savedVehicle) ? savedVehicle : 'buggy';
    this.selectedColor = savedColor;

    this.el = document.createElement('div');
    this.el.className = 'lobby-overlay';
    this.el.innerHTML = `
      <div class="lobby-card wide">
        <div class="lobby-col-left">
          <div class="lobby-eyebrow">MULTIPLAYER DESERT SANDBOX</div>
          <h1 class="lobby-title">Dune Riders</h1>
          <p class="lobby-desc">Explore 1.5km of Open Dunes, Rocky Canyon, Oasis, Abandoned Village &amp; Stunt Park with up to 8 friends.</p>

          <label class="lobby-label" for="dr-name">Driver Name</label>
          <input id="dr-name" class="lobby-input" type="text" maxlength="16" placeholder="e.g. SandFox" value="${this.escapeAttr(savedName)}" />

          <div class="lobby-actions">
            <button class="lobby-btn primary" data-act="create">Create Room</button>
            <button class="lobby-btn ghost" data-act="solo">Solo Drive</button>
          </div>

          <div class="lobby-divider"><span>OR JOIN WITH CODE</span></div>

          <div class="lobby-join-row">
            <input id="dr-code" class="lobby-input code-input" type="text" maxlength="5" placeholder="CODE" />
            <button class="lobby-btn accent" data-act="join">Join Room</button>
          </div>

          <details class="lobby-adv">
            <summary>Advanced · Custom Map Seed</summary>
            <input id="dr-seed" class="lobby-input" type="number" value="${DEFAULT_SEED}" min="1" max="9999999" />
          </details>

          <div class="lobby-status" id="dr-lobby-status"></div>
        </div>

        <div class="lobby-col-right">
          <div class="lobby-label">Select Vehicle (8)</div>
          <div class="lobby-veh-grid" id="dr-veh-grid"></div>
          <div class="lobby-veh-stats" id="dr-veh-stats"></div>
          <div class="lobby-label" style="margin-top:8px;">Paint Colour</div>
          <div class="gd-swatches" id="dr-swatches"></div>
        </div>
      </div>
    `;

    this.nameInput = this.el.querySelector('#dr-name') as HTMLInputElement;
    this.codeInput = this.el.querySelector('#dr-code') as HTMLInputElement;
    this.seedInput = this.el.querySelector('#dr-seed') as HTMLInputElement;
    this.statusEl = this.el.querySelector('#dr-lobby-status') as HTMLDivElement;
    this.statsEl = this.el.querySelector('#dr-veh-stats') as HTMLDivElement;

    const vehGrid = this.el.querySelector('#dr-veh-grid') as HTMLDivElement;
    const swatchWrap = this.el.querySelector('#dr-swatches') as HTMLDivElement;
    const vehBtns = new Map<VehicleId, HTMLButtonElement>();
    const swatchBtns = new Map<string, HTMLButtonElement>();

    const syncSelection = () => {
      for (const [id, b] of vehBtns) b.classList.toggle('active', id === this.selectedVehicle);
      for (const [hex, s] of swatchBtns) s.classList.toggle('active', hex === this.selectedColor.toLowerCase());
      this.statsEl.innerHTML = renderVehicleStatsHtml(this.selectedVehicle);
      try {
        localStorage.setItem(VEHICLE_STORAGE_KEY, this.selectedVehicle);
        localStorage.setItem(COLOR_STORAGE_KEY, this.selectedColor);
      } catch { /* ignore */ }
      callbacks.onSelectionChange?.(this.selectedVehicle, this.selectedColor);
    };

    for (const v of VEHICLE_LIST) {
      const b = document.createElement('button');
      b.className = 'gd-card';
      b.innerHTML = `<span class="gd-card-name">${v.name}</span><span class="gd-card-tag">${v.driveType} · ${v.wheels.length}W</span>`;
      b.addEventListener('click', () => {
        this.selectedVehicle = v.id;
        syncSelection();
      });
      vehGrid.appendChild(b);
      vehBtns.set(v.id, b);
    }

    for (const c of PAINT_COLORS) {
      const s = document.createElement('button');
      s.className = 'paint-swatch';
      s.title = c.name;
      s.style.background = c.hex;
      s.addEventListener('click', () => {
        this.selectedColor = c.hex;
        syncSelection();
      });
      swatchWrap.appendChild(s);
      swatchBtns.set(c.hex.toLowerCase(), s);
    }
    syncSelection();

    this.codeInput.addEventListener('input', () => {
      this.codeInput.value = normalizeRoomCode(this.codeInput.value);
    });

    const createBtn = this.el.querySelector('[data-act="create"]') as HTMLButtonElement;
    const joinBtn = this.el.querySelector('[data-act="join"]') as HTMLButtonElement;
    const soloBtn = this.el.querySelector('[data-act="solo"]') as HTMLButtonElement;
    this.buttons = [createBtn, joinBtn, soloBtn];

    const getName = (): string => {
      const name = this.nameInput.value.trim().slice(0, 16) || `Rider${Math.floor(10 + Math.random() * 89)}`;
      try { localStorage.setItem(NAME_STORAGE_KEY, name); } catch { /* ignore */ }
      return name;
    };

    const parseSeed = (): number => {
      const n = Number(this.seedInput.value);
      return Number.isFinite(n) && n > 0 ? Math.floor(n) : DEFAULT_SEED;
    };

    createBtn.addEventListener('click', async () => {
      this.setBusy(true, 'Creating private desert room...');
      try {
        await callbacks.onCreateRoom(getName(), parseSeed(), this.selectedVehicle, this.selectedColor);
        this.hide();
      } catch (err) {
        this.setError(err instanceof Error ? err.message : 'Could not create room.');
      } finally {
        this.setBusy(false);
      }
    });

    const doJoin = async () => {
      const code = normalizeRoomCode(this.codeInput.value);
      if (code.length < 4) {
        this.setError('Enter the 5-character room code.');
        return;
      }
      this.setBusy(true, `Joining room ${code}...`);
      try {
        await callbacks.onJoinRoom(code, getName(), this.selectedVehicle, this.selectedColor);
        this.hide();
      } catch (err) {
        this.setError(err instanceof Error ? err.message : 'Could not join room.');
      } finally {
        this.setBusy(false);
      }
    };

    joinBtn.addEventListener('click', doJoin);
    this.codeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') doJoin();
    });

    soloBtn.addEventListener('click', () => {
      callbacks.onSoloPlay(getName(), parseSeed(), this.selectedVehicle, this.selectedColor);
      this.hide();
    });

    document.body.appendChild(this.el);
  }

  getSelection(): { vehicleId: VehicleId; color: string } {
    return { vehicleId: this.selectedVehicle, color: this.selectedColor };
  }

  private escapeAttr(s: string): string {
    return s.replace(/"/g, '&quot;').replace(/</g, '&lt;');
  }

  private setBusy(busy: boolean, msg?: string): void {
    for (const b of this.buttons) b.disabled = busy;
    if (busy && msg) {
      this.statusEl.className = 'lobby-status';
      this.statusEl.textContent = msg;
    }
  }

  setError(msg: string): void {
    this.statusEl.className = 'lobby-status error';
    this.statusEl.textContent = msg;
  }

  show(): void { this.el.classList.remove('hidden'); }
  hide(): void { this.el.classList.add('hidden'); }
  dispose(): void { this.el.remove(); }
}
