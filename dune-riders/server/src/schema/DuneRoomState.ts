import { MapSchema, Schema, defineTypes } from '@colyseus/schema';
import { DEFAULT_SEED } from '@shared/terrain';
import { MAX_PLAYERS } from '@shared/protocol';

export class PlayerSchema extends Schema {
  sessionId = '';
  name = 'Rider';
  color = '#ff7a29';
  vehicleId = 'buggy';
  seatIndex = 0;
  connected = true;

  // Vehicle transform & telemetry synced at 20 Hz
  x = 0;
  y = 4;
  z = 0;
  qx = 0;
  qy = 0;
  qz = 0;
  qw = 1;
  vx = 0;
  vy = 0;
  vz = 0;
  speedKmh = 0;
  steer = 0;
  grounded = 4;
  handbrake = false;

  // Wheel animation values (up to 6 wheels for the 6x6 Hauler)
  wRot0 = 0;
  wRot1 = 0;
  wRot2 = 0;
  wRot3 = 0;
  wRot4 = 0;
  wRot5 = 0;
  wSusp0 = 0.55;
  wSusp1 = 0.55;
  wSusp2 = 0.55;
  wSusp3 = 0.55;
  wSusp4 = 0.55;
  wSusp5 = 0.55;
}

defineTypes(PlayerSchema, {
  sessionId: 'string',
  name: 'string',
  color: 'string',
  vehicleId: 'string',
  seatIndex: 'uint8',
  connected: 'boolean',
  x: 'float32',
  y: 'float32',
  z: 'float32',
  qx: 'float32',
  qy: 'float32',
  qz: 'float32',
  qw: 'float32',
  vx: 'float32',
  vy: 'float32',
  vz: 'float32',
  speedKmh: 'int16',
  steer: 'float32',
  grounded: 'uint8',
  handbrake: 'boolean',
  wRot0: 'float32',
  wRot1: 'float32',
  wRot2: 'float32',
  wRot3: 'float32',
  wRot4: 'float32',
  wRot5: 'float32',
  wSusp0: 'float32',
  wSusp1: 'float32',
  wSusp2: 'float32',
  wSusp3: 'float32',
  wSusp4: 'float32',
  wSusp5: 'float32',
});

export class DuneRoomState extends Schema {
  roomCode = '';
  seed = DEFAULT_SEED;
  hostId = '';
  maxPlayers = MAX_PLAYERS;
  players = new MapSchema<PlayerSchema>();
}

defineTypes(DuneRoomState, {
  roomCode: 'string',
  seed: 'uint32',
  hostId: 'string',
  maxPlayers: 'uint8',
  players: { map: PlayerSchema },
});
