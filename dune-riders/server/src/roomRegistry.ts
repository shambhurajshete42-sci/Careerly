import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '@shared/protocol';

export interface RegisteredRoom {
  roomId: string;
  roomCode: string;
  seed: number;
  getPlayerCount: () => number;
  maxPlayers: number;
}

const roomsByCode = new Map<string, RegisteredRoom>();

export function generateUniqueRoomCode(): string {
  for (let attempt = 0; attempt < 200; attempt++) {
    let code = '';
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
      code += ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)];
    }
    if (!roomsByCode.has(code)) {
      return code;
    }
  }
  return `D${Date.now().toString(36).toUpperCase().slice(-4)}`;
}

export function registerRoom(entry: RegisteredRoom): void {
  roomsByCode.set(entry.roomCode, entry);
}

export function unregisterRoom(roomCode: string): void {
  roomsByCode.delete(roomCode);
}

export function lookupRoomByCode(roomCode: string): RegisteredRoom | undefined {
  return roomsByCode.get(roomCode.toUpperCase());
}

export function listActiveRooms(): Array<{
  roomId: string;
  roomCode: string;
  seed: number;
  players: number;
  maxPlayers: number;
}> {
  const out = [];
  for (const r of roomsByCode.values()) {
    out.push({
      roomId: r.roomId,
      roomCode: r.roomCode,
      seed: r.seed,
      players: r.getPlayerCount(),
      maxPlayers: r.maxPlayers,
    });
  }
  return out;
}
