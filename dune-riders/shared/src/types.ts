export type VehicleId = 'buggy' | 'pickup' | 'monster';

export type SurfaceType = 'sand' | 'packed' | 'rock' | 'oasis';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface VehicleWheelSpec {
  id: string;
  /** Local attachment point relative to chassis center (+Z forward, +Y up, -X right). */
  offset: Vec3;
  isFront: boolean;
  isDriven: boolean;
  isSteered: boolean;
  radius: number;
  width: number;
}

export interface VehicleSpec {
  id: VehicleId;
  name: string;
  description: string;
  mass: number;
  /** Chassis collider half-extents (width/2, height/2, length/2). */
  chassisHalfExtents: Vec3;
  /** Vertical offset applied to chassis rigid body COM (negative = lower, more stable). */
  chassisVisualOffsetY: number;
  /** Suspension settings for Rapier DynamicRayCastVehicleController. */
  suspensionRestLength: number;
  suspensionStiffness: number;
  suspensionCompression: number;
  suspensionRelaxation: number;
  maxSuspensionTravel: number;
  maxSuspensionForce: number;
  /** Tire grip (lateral friction slip in Rapier). */
  frictionSlip: number;
  /** Engine force & limits. */
  engineForce: number;
  reverseForce: number;
  brakeForce: number;
  handbrakeForce: number;
  maxSpeedKmh: number;
  maxSteerAngle: number;
  /** Extra linear drag factor on loose sand. */
  sandDrag: number;
  /** Colors for low-poly procedural mesh. */
  bodyColor: string;
  accentColor: string;
  wheels: VehicleWheelSpec[];
}

export interface InputState {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (left) .. +1 (right)
  handbrake: boolean;
  reset: boolean;
}
