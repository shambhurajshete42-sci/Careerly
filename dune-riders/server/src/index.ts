import cors from 'cors';
import express from 'express';
import { Server } from 'colyseus';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { DEFAULT_SERVER_PORT, ROOM_NAME, normalizeRoomCode } from '@shared/protocol';
import { listActiveRooms, lookupRoomByCode } from './roomRegistry';
import { DuneRoom } from './rooms/DuneRoom';

const port = Number(process.env.PORT || DEFAULT_SERVER_PORT);

const gameServer = new Server({
  transport: new WebSocketTransport(),
  express: (app) => {
    app.use(cors());
    app.use(express.json());

    app.get('/health', (_req, res) => {
      res.json({ ok: true, rooms: listActiveRooms().length });
    });

    app.get('/api/rooms', (_req, res) => {
      res.json({ rooms: listActiveRooms() });
    });

    app.get('/api/rooms/:code', (req, res) => {
      const code = normalizeRoomCode(String(req.params.code || ''));
      const entry = lookupRoomByCode(code);
      if (!entry) {
        res.status(404).json({ error: `Room "${code}" not found.` });
        return;
      }
      res.json({
        roomId: entry.roomId,
        roomCode: entry.roomCode,
        seed: entry.seed,
        players: entry.getPlayerCount(),
        maxPlayers: entry.maxPlayers,
      });
    });
  },
});

gameServer.define(ROOM_NAME, DuneRoom);

gameServer.listen(port, '0.0.0.0').then(() => {
  console.log(`[Dune Riders Server] Listening on http://0.0.0.0:${port}`);
});
