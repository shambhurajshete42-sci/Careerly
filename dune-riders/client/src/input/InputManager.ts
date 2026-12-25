import type { InputState } from '@shared/types';

export class InputManager {
  private keys = new Set<string>();
  private resetRequested = false;
  private onCameraCycle: () => void;
  private onTuningToggle: () => void;
  private onGarageToggle: () => void;

  constructor(
    onCameraCycle: () => void,
    onTuningToggle: () => void,
    onGarageToggle: () => void
  ) {
    this.onCameraCycle = onCameraCycle;
    this.onTuningToggle = onTuningToggle;
    this.onGarageToggle = onGarageToggle;
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
      if (e.code === 'KeyT' && (target as HTMLInputElement).type === 'range') {
        this.onTuningToggle();
      }
      return;
    }

    if (
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight' ||
      e.code === 'Space'
    ) {
      e.preventDefault();
    }

    if (!this.keys.has(e.code)) {
      if (e.code === 'KeyR') {
        this.resetRequested = true;
      } else if (e.code === 'KeyC') {
        this.onCameraCycle();
      } else if (e.code === 'KeyT') {
        this.onTuningToggle();
      } else if (e.code === 'KeyV') {
        this.onGarageToggle();
      }
    }
    this.keys.add(e.code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleBlur = (): void => {
    this.keys.clear();
  };

  getState(): InputState {
    const up = this.keys.has('KeyW') || this.keys.has('ArrowUp');
    const down = this.keys.has('KeyS') || this.keys.has('ArrowDown');
    const left = this.keys.has('KeyA') || this.keys.has('ArrowLeft');
    const right = this.keys.has('KeyD') || this.keys.has('ArrowRight');
    const handbrake = this.keys.has('Space');

    const reset = this.resetRequested;
    this.resetRequested = false;

    return {
      throttle: up ? 1 : 0,
      brake: down ? 1 : 0,
      // +1 = steer left (CCW yaw around +Y), -1 = steer right (CW yaw around +Y)
      steer: (left ? 1 : 0) - (right ? 1 : 0),
      handbrake,
      reset,
    };
  }

  dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
  }
}
