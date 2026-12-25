import {
  DEFAULT_BUGGY_TUNING,
  cloneBuggyTuning,
  type BuggyTuning,
} from '@shared/buggyTuning';
import type { SurfaceType } from '@shared/types';

interface SliderDef {
  label: string;
  min: number;
  max: number;
  step: number;
  get: (t: BuggyTuning) => number;
  set: (t: BuggyTuning, v: number) => void;
  unit?: string;
  decimals?: number;
}

interface SectionDef {
  id: string;
  title: string;
  sliders: SliderDef[];
}

const surfaceSliders = (surface: SurfaceType, title: string): SectionDef => ({
  id: `surface-${surface}`,
  title,
  sliders: [
    {
      label: 'Grip',
      min: 0.4,
      max: 1.4,
      step: 0.02,
      decimals: 2,
      get: (t) => t.surfaces[surface].grip,
      set: (t, v) => { t.surfaces[surface].grip = v; },
    },
    {
      label: 'Speed Cap',
      min: 0.5,
      max: 1.2,
      step: 0.01,
      decimals: 2,
      get: (t) => t.surfaces[surface].speedCap,
      set: (t, v) => { t.surfaces[surface].speedCap = v; },
    },
    {
      label: 'Drag',
      min: 0,
      max: 0.5,
      step: 0.01,
      decimals: 2,
      get: (t) => t.surfaces[surface].drag,
      set: (t, v) => { t.surfaces[surface].drag = v; },
    },
    {
      label: 'Steer Scale',
      min: 0.6,
      max: 1.2,
      step: 0.02,
      decimals: 2,
      get: (t) => t.surfaces[surface].steerScale,
      set: (t, v) => { t.surfaces[surface].steerScale = v; },
    },
  ],
});

const SECTIONS: SectionDef[] = [
  {
    id: 'speed',
    title: 'Speed & Drive',
    sliders: [
      { label: 'Top Speed', min: 90, max: 210, step: 2, unit: 'km/h', decimals: 0, get: (t) => t.maxSpeedKmh, set: (t, v) => { t.maxSpeedKmh = v; } },
      { label: 'Engine Force', min: 2500, max: 8500, step: 100, decimals: 0, get: (t) => t.engineForce, set: (t, v) => { t.engineForce = v; } },
      { label: 'Reverse Force', min: 1200, max: 4500, step: 100, decimals: 0, get: (t) => t.reverseForce, set: (t, v) => { t.reverseForce = v; } },
      { label: 'Mass', min: 400, max: 1200, step: 20, unit: 'kg', decimals: 0, get: (t) => t.mass, set: (t, v) => { t.mass = v; } },
      { label: 'Power Taper Start', min: 0.6, max: 0.98, step: 0.02, decimals: 2, get: (t) => t.powerTaperStart, set: (t, v) => { t.powerTaperStart = v; } },
      { label: 'Linear Damping', min: 0, max: 0.3, step: 0.01, decimals: 2, get: (t) => t.linearDamping, set: (t, v) => { t.linearDamping = v; } },
    ],
  },
  {
    id: 'steering',
    title: 'Steering',
    sliders: [
      { label: 'Max Steer Angle', min: 0.3, max: 0.85, step: 0.02, unit: 'rad', decimals: 2, get: (t) => t.maxSteerAngle, set: (t, v) => { t.maxSteerAngle = v; } },
      { label: 'High-Speed Factor', min: 0.15, max: 0.85, step: 0.02, decimals: 2, get: (t) => t.highSpeedSteerFactor, set: (t, v) => { t.highSpeedSteerFactor = v; } },
      { label: 'Steer Ref Speed', min: 60, max: 200, step: 5, unit: 'km/h', decimals: 0, get: (t) => t.steerSpeedRefKmh, set: (t, v) => { t.steerSpeedRefKmh = v; } },
      { label: 'Turn-In Rate', min: 2, max: 16, step: 0.2, decimals: 1, get: (t) => t.steerInRate, set: (t, v) => { t.steerInRate = v; } },
      { label: 'Return Rate', min: 3, max: 22, step: 0.2, decimals: 1, get: (t) => t.steerReturnRate, set: (t, v) => { t.steerReturnRate = v; } },
    ],
  },
  {
    id: 'stability',
    title: 'Stability & Suspension',
    sliders: [
      { label: 'CoM Offset Y', min: -0.65, max: 0.1, step: 0.02, unit: 'm', decimals: 2, get: (t) => t.comOffsetY, set: (t, v) => { t.comOffsetY = v; } },
      { label: 'Susp. Rest Len', min: 0.45, max: 1.0, step: 0.02, unit: 'm', decimals: 2, get: (t) => t.suspensionRestLength, set: (t, v) => { t.suspensionRestLength = v; } },
      { label: 'Susp. Stiffness', min: 15, max: 60, step: 1, decimals: 0, get: (t) => t.suspensionStiffness, set: (t, v) => { t.suspensionStiffness = v; } },
      { label: 'Compression', min: 1.5, max: 8, step: 0.1, decimals: 1, get: (t) => t.suspensionCompression, set: (t, v) => { t.suspensionCompression = v; } },
      { label: 'Relaxation', min: 1.5, max: 9, step: 0.1, decimals: 1, get: (t) => t.suspensionRelaxation, set: (t, v) => { t.suspensionRelaxation = v; } },
      { label: 'Max Travel', min: 0.25, max: 0.85, step: 0.02, unit: 'm', decimals: 2, get: (t) => t.maxSuspensionTravel, set: (t, v) => { t.maxSuspensionTravel = v; } },
      { label: 'Anti-Roll Front', min: 0, max: 6500, step: 100, decimals: 0, get: (t) => t.antiRollFront, set: (t, v) => { t.antiRollFront = v; } },
      { label: 'Anti-Roll Rear', min: 0, max: 6500, step: 100, decimals: 0, get: (t) => t.antiRollRear, set: (t, v) => { t.antiRollRear = v; } },
      { label: 'Angular Damping', min: 0.1, max: 2.5, step: 0.05, decimals: 2, get: (t) => t.angularDamping, set: (t, v) => { t.angularDamping = v; } },
    ],
  },
  {
    id: 'drift',
    title: 'Drift & Braking',
    sliders: [
      { label: 'Tire Grip (Slip)', min: 1.0, max: 4.5, step: 0.05, decimals: 2, get: (t) => t.frictionSlip, set: (t, v) => { t.frictionSlip = v; } },
      { label: 'Brake Force', min: 40, max: 240, step: 5, decimals: 0, get: (t) => t.brakeForce, set: (t, v) => { t.brakeForce = v; } },
      { label: 'Front Brake Bias', min: 0.45, max: 0.85, step: 0.01, decimals: 2, get: (t) => t.brakeFrontBias, set: (t, v) => { t.brakeFrontBias = v; } },
      { label: 'Handbrake Force', min: 60, max: 280, step: 5, decimals: 0, get: (t) => t.handbrakeForce, set: (t, v) => { t.handbrakeForce = v; } },
      { label: 'Handbrake Slip', min: 0.15, max: 0.9, step: 0.02, decimals: 2, get: (t) => t.handbrakeRearSlip, set: (t, v) => { t.handbrakeRearSlip = v; } },
      { label: 'Drift Yaw Assist', min: 0, max: 900, step: 20, decimals: 0, get: (t) => t.handbrakeYawAssist, set: (t, v) => { t.handbrakeYawAssist = v; } },
      { label: 'Recovery Damping', min: 0, max: 6, step: 0.2, decimals: 1, get: (t) => t.recoveryYawDamping, set: (t, v) => { t.recoveryYawDamping = v; } },
    ],
  },
  surfaceSliders('sand', 'Surface: Sand'),
  surfaceSliders('packed', 'Surface: Packed'),
  surfaceSliders('rock', 'Surface: Rock'),
  surfaceSliders('oasis', 'Surface: Oasis'),
  {
    id: 'air',
    title: 'Jumps & Air Control',
    sliders: [
      { label: 'Righting Torque', min: 0, max: 3000, step: 50, decimals: 0, get: (t) => t.airRightingTorque, set: (t, v) => { t.airRightingTorque = v; } },
      { label: 'Air Ang. Damping', min: 0.2, max: 4.0, step: 0.1, decimals: 1, get: (t) => t.airAngularDamping, set: (t, v) => { t.airAngularDamping = v; } },
      { label: 'Air Pitch Control', min: 0, max: 1400, step: 20, decimals: 0, get: (t) => t.airPitchControl, set: (t, v) => { t.airPitchControl = v; } },
      { label: 'Air Yaw Control', min: 0, max: 1200, step: 20, decimals: 0, get: (t) => t.airYawControl, set: (t, v) => { t.airYawControl = v; } },
      { label: 'Landing Rebound', min: 0.1, max: 1.0, step: 0.02, decimals: 2, get: (t) => t.landingReboundDamping, set: (t, v) => { t.landingReboundDamping = v; } },
    ],
  },
  {
    id: 'camera',
    title: 'Camera',
    sliders: [
      { label: 'Chase Distance', min: 5.5, max: 14, step: 0.2, unit: 'm', decimals: 1, get: (t) => t.chaseDistance, set: (t, v) => { t.chaseDistance = v; } },
      { label: 'Chase Height', min: 2.0, max: 7.5, step: 0.1, unit: 'm', decimals: 1, get: (t) => t.chaseHeight, set: (t, v) => { t.chaseHeight = v; } },
      { label: 'Follow Stiffness', min: 2, max: 16, step: 0.2, decimals: 1, get: (t) => t.chasePosStiffness, set: (t, v) => { t.chasePosStiffness = v; } },
      { label: 'Drift Look', min: 0, max: 0.85, step: 0.05, decimals: 2, get: (t) => t.driftLookFactor, set: (t, v) => { t.driftLookFactor = v; } },
      { label: 'Base FOV', min: 50, max: 80, step: 1, unit: '°', decimals: 0, get: (t) => t.baseFov, set: (t, v) => { t.baseFov = v; } },
      { label: 'High-Speed FOV+', min: 0, max: 28, step: 1, unit: '°', decimals: 0, get: (t) => t.maxFovBoost, set: (t, v) => { t.maxFovBoost = v; } },
      { label: 'Terrain Clearance', min: 1.0, max: 4.5, step: 0.1, unit: 'm', decimals: 1, get: (t) => t.terrainClearance, set: (t, v) => { t.terrainClearance = v; } },
    ],
  },
];

export class TuningPanel {
  private el: HTMLDivElement;
  private tuning: BuggyTuning;
  private onChange: (next: BuggyTuning) => void;
  private bindings: Array<{ input: HTMLInputElement; valEl: HTMLSpanElement; def: SliderDef }> = [];
  private isOpen = false;
  private copyStatusEl: HTMLButtonElement;

  constructor(initial: BuggyTuning, onChange: (next: BuggyTuning) => void) {
    this.tuning = cloneBuggyTuning(initial);
    this.onChange = onChange;

    this.el = document.createElement('div');
    this.el.className = 'tuning-panel hidden';
    this.el.innerHTML = `
      <div class="tp-header">
        <div>
          <div class="tp-title">Buggy Tuning</div>
          <div class="tp-sub">Toggle with <kbd>T</kbd> · Live physics</div>
        </div>
        <button class="tp-close" title="Close (T)">×</button>
      </div>
      <div class="tp-body"></div>
      <div class="tp-footer">
        <button class="tp-btn" data-action="reset">Reset Defaults</button>
        <button class="tp-btn primary" data-action="copy">Copy JSON</button>
      </div>
    `;

    const closeBtn = this.el.querySelector('.tp-close') as HTMLButtonElement;
    closeBtn.addEventListener('click', () => this.toggle(false));

    const resetBtn = this.el.querySelector('[data-action="reset"]') as HTMLButtonElement;
    resetBtn.addEventListener('click', () => {
      this.tuning = cloneBuggyTuning(DEFAULT_BUGGY_TUNING);
      this.syncSliders();
      this.onChange(cloneBuggyTuning(this.tuning));
      resetBtn.blur();
    });

    this.copyStatusEl = this.el.querySelector('[data-action="copy"]') as HTMLButtonElement;
    this.copyStatusEl.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(JSON.stringify(this.tuning, null, 2));
        this.copyStatusEl.textContent = 'Copied!';
      } catch {
        this.copyStatusEl.textContent = 'See Console';
        console.log('[BuggyTuning]', JSON.stringify(this.tuning, null, 2));
      }
      setTimeout(() => {
        this.copyStatusEl.textContent = 'Copy JSON';
      }, 1500);
      this.copyStatusEl.blur();
    });

    const body = this.el.querySelector('.tp-body') as HTMLDivElement;
    SECTIONS.forEach((sec, idx) => {
      const details = document.createElement('details');
      details.className = 'tp-section';
      if (idx < 2) details.open = true;

      const summary = document.createElement('summary');
      summary.textContent = sec.title;
      details.appendChild(summary);

      for (const def of sec.sliders) {
        const row = document.createElement('div');
        row.className = 'tp-row';

        const top = document.createElement('div');
        top.className = 'tp-row-top';
        const label = document.createElement('span');
        label.textContent = def.label;
        const valEl = document.createElement('span');
        valEl.className = 'tp-val';
        top.append(label, valEl);

        const input = document.createElement('input');
        input.type = 'range';
        input.min = String(def.min);
        input.max = String(def.max);
        input.step = String(def.step);

        input.addEventListener('input', () => {
          const v = Number(input.value);
          def.set(this.tuning, v);
          valEl.textContent = this.formatValue(v, def);
          this.onChange(cloneBuggyTuning(this.tuning));
        });
        input.addEventListener('change', () => input.blur());
        input.addEventListener('mouseup', () => input.blur());

        row.append(top, input);
        details.appendChild(row);
        this.bindings.push({ input, valEl, def });
      }

      body.appendChild(details);
    });

    this.syncSliders();
    document.body.appendChild(this.el);
  }

  private formatValue(v: number, def: SliderDef): string {
    const num = v.toFixed(def.decimals ?? 2);
    return def.unit ? `${num} ${def.unit}` : num;
  }

  /** Refresh sliders when the active vehicle changes. */
  setTuning(next: BuggyTuning): void {
    this.tuning = cloneBuggyTuning(next);
    this.syncSliders();
  }

  private syncSliders(): void {
    for (const b of this.bindings) {
      const v = b.def.get(this.tuning);
      b.input.value = String(v);
      b.valEl.textContent = this.formatValue(v, b.def);
    }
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
