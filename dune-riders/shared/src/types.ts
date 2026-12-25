export type VehicleId =
  | 'buggy'
  | 'pickup'
  | 'monster'
  | 'rally'
  | 'crawler'
  | 'quad'
  | 'trophy'
  | 'hauler';

export type SurfaceType = 'sand' | 'packed' | 'rock' | 'oasis';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface VehicleWheelSpec {
  id: string;
  /** Local attachment point relative to chassis center (+Z forward, +Y up, +X left, -X right). */
  offset: Vec3;
  isFront: boolean;
  isDriven: boolean;
  isSteered: boolean;
  radius: number;
  width: number;
}

export interface VehicleStats {
  speed: number; // 1..100
  accel: number; // 1..100
  grip: number; // 1..100
  climbing: number; // 1..100
  weight: number; // 1..100
}

export interface VehicleSpec {
  id: VehicleId;
  name: string;
  tagline: string;
  strength: string;
  weakness: string;
  stats: VehicleStats;
  driveType: 'RWD' | 'AWD' | '6WD';
  mass: number;
  /** Chassis collider half-extents (width/2, height/2, length/2). */
  chassisHalfExtents: Vec3;
  chassisVisualOffsetY: number;
  comOffsetY: number;
  /** Suspension settings for Rapier DynamicRayCastVehicleController. */
  suspensionRestLength: number;
  suspensionStiffness: number;
  suspensionCompression: number;
  suspensionRelaxation: number;
  maxSuspensionTravel: number;
  maxSuspensionForce: number;
  antiRollFront: number;
  antiRollRear: number;
  /** Tire grip & drive limits. */
  frictionSlip: number;
  engineForce: number;
  reverseForce: number;
  brakeForce: number;
  handbrakeForce: number;
  maxSpeedKmh: number;
  maxSteerAngle: number;
  /** Surface modifiers so every vehicle shines in different zones. */
  sandDrag: number;
  sandSpeedCap: number;
  rockGripBonus: number;
  climbTorqueBonus: number;
  /** Presentation offsets. */
  tagHeight: number;
  cameraDistScale: number;
  cameraHeightOffset: number;
  bodyColor: string;
  accentColor: string;
  wheels: VehicleWheelSpec[];
}

export interface InputState {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (right) .. +1 (left)
  handbrake: boolean;
  reset: boolean;
}
