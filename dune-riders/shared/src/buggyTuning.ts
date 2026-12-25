import type { SurfaceType } from './types';

export interface SurfaceTuning {
  /** Lateral tire grip multiplier (applied to frictionSlip). */
  grip: number;
  /** Top-speed cap multiplier (applied to maxSpeedKmh). */
  speedCap: number;
  /** Extra horizontal drag factor per second (higher = more drag). */
  drag: number;
  /** Steering responsiveness multiplier on this surface. */
  steerScale: number;
}

export interface BuggyTuning {
  // 1. Speed & Drive
  mass: number;
  engineForce: number;
  reverseForce: number;
  maxSpeedKmh: number;
  /** Fraction of effective max speed where power begins tapering off (0.5..1.0). */
  powerTaperStart: number;
  coastingBrake: number;
  linearDamping: number;

  // 2. Steering
  maxSteerAngle: number;
  /** Fraction of maxSteerAngle kept at steerSpeedRefKmh (lower = calmer at high speed). */
  highSpeedSteerFactor: number;
  steerSpeedRefKmh: number;
  steerInRate: number;
  steerReturnRate: number;

  // 3. Stability & Suspension
  /** Local Y center-of-mass offset (negative lowers CoM to prevent flips). */
  comOffsetY: number;
  suspensionRestLength: number;
  suspensionStiffness: number;
  suspensionCompression: number;
  suspensionRelaxation: number;
  maxSuspensionTravel: number;
  maxSuspensionForce: number;
  antiRollFront: number;
  antiRollRear: number;
  angularDamping: number;
  sideFrictionStiffness: number;

  // 4. Drift & Braking
  frictionSlip: number;
  brakeForce: number;
  /** Proportion of normal brake force sent to front wheels (0.5..0.85 prevents spinouts). */
  brakeFrontBias: number;
  handbrakeForce: number;
  /** Rear grip multiplier while holding Space (lower = looser slide). */
  handbrakeRearSlip: number;
  /** Extra yaw impulse while handbraking & steering to initiate slides smoothly. */
  handbrakeYawAssist: number;
  /** Extra yaw damping applied briefly when releasing handbrake to catch the slide. */
  recoveryYawDamping: number;

  // 5. Surfaces
  surfaces: Record<SurfaceType, SurfaceTuning>;

  // 6. Jumps & Air Control
  airRightingTorque: number;
  airAngularDamping: number;
  airPitchControl: number;
  airYawControl: number;
  /** Scale applied to pitch/roll angular velocity on landing (lower = softer landing). */
  landingReboundDamping: number;

  // 7. Camera
  chaseDistance: number;
  chaseDistanceSpeedBoost: number;
  chaseHeight: number;
  chaseHeightSpeedBoost: number;
  chaseLookAhead: number;
  chasePosStiffness: number;
  chaseLookStiffness: number;
  chaseForwardStiffness: number;
  driftLookFactor: number;
  baseFov: number;
  maxFovBoost: number;
  speedFovRefKmh: number;
  terrainClearance: number;
}

/**
 * Single source of truth for Dune Buggy handling, surface physics, air control, and chase camera.
 * Edit these defaults after dialing in values with the in-game tuning panel (press T).
 */
export const DEFAULT_BUGGY_TUNING: BuggyTuning = {
  // 1. Speed & Drive (Stage 1: ~15% lower top speed, softer progressive acceleration)
  mass: 620,
  engineForce: 4350,
  reverseForce: 2350,
  maxSpeedKmh: 134,
  powerTaperStart: 0.8,
  coastingBrake: 7,
  linearDamping: 0.06,

  // 2. Steering (responsive low-speed, calm high-speed matched to new 134 km/h top speed)
  maxSteerAngle: 0.62,
  highSpeedSteerFactor: 0.38,
  steerSpeedRefKmh: 120,
  steerInRate: 8.2,
  steerReturnRate: 12.8,

  // 3. Stability & Suspension (lower CoM + anti-roll bars + planted damping)
  comOffsetY: -0.28,
  suspensionRestLength: 0.7,
  suspensionStiffness: 33,
  suspensionCompression: 4.2,
  suspensionRelaxation: 4.8,
  maxSuspensionTravel: 0.56,
  maxSuspensionForce: 30000,
  antiRollFront: 2600,
  antiRollRear: 2200,
  angularDamping: 0.9,
  sideFrictionStiffness: 1.05,

  // 4. Drift & Braking (front-biased firm braking + recoverable handbrake slides)
  frictionSlip: 2.55,
  brakeForce: 135,
  brakeFrontBias: 0.62,
  handbrakeForce: 160,
  handbrakeRearSlip: 0.42,
  handbrakeYawAssist: 380,
  recoveryYawDamping: 2.8,

  // 5. Surfaces (distinct feel without sand dragging the buggy down)
  surfaces: {
    packed: { grip: 1.08, speedCap: 1.03, drag: 0.03, steerScale: 1.0 },
    sand: { grip: 0.84, speedCap: 0.94, drag: 0.11, steerScale: 0.96 },
    rock: { grip: 0.98, speedCap: 0.98, drag: 0.05, steerScale: 1.02 },
    oasis: { grip: 0.68, speedCap: 0.8, drag: 0.24, steerScale: 0.9 },
  },

  // 6. Jumps & Air Control (level attitude, gentle control, soft non-bouncy landings)
  airRightingTorque: 1100,
  airAngularDamping: 1.85,
  airPitchControl: 620,
  airYawControl: 480,
  landingReboundDamping: 0.38,

  // 7. Camera (smooth spring chase, drift look-ahead, high-speed FOV widen, clipping guard)
  chaseDistance: 8.6,
  chaseDistanceSpeedBoost: 2.2,
  chaseHeight: 3.9,
  chaseHeightSpeedBoost: 0.65,
  chaseLookAhead: 6.4,
  chasePosStiffness: 7.2,
  chaseLookStiffness: 11.5,
  chaseForwardStiffness: 4.8,
  driftLookFactor: 0.35,
  baseFov: 64,
  maxFovBoost: 13,
  speedFovRefKmh: 130,
  terrainClearance: 2.0,
};

export function cloneBuggyTuning(src: BuggyTuning = DEFAULT_BUGGY_TUNING): BuggyTuning {
  return {
    ...src,
    surfaces: {
      packed: { ...src.surfaces.packed },
      sand: { ...src.surfaces.sand },
      rock: { ...src.surfaces.rock },
      oasis: { ...src.surfaces.oasis },
    },
  };
}
