# Dune Riders

A 3D multiplayer off-road desert driving game built with **Three.js**, **TypeScript**, **Vite**, **Rapier3D** (raycast vehicle controller), and **Colyseus**.

## Build Phases
1. Phase 1: One vehicle (Dune Buggy) driving on procedurally generated seeded desert terrain.
2. Phase 2: Tuned Dune Buggy handling with unified config (`shared/src/buggyTuning.ts`) and live tuning panel (`T`).
3. **Phase 3 (Current):** Expanded `960m × 960m` desert with hard perimeter walls & fall safety-net, Colyseus multiplayer server, private room codes (up to 8 players), synced map seed, smooth interpolation, floating name tags, and disconnect/reconnect handling.
4. Phase 4: Additional vehicles (4x4 Pickup, Monster Truck) & Checkpoint Race mode
5. Phase 5: Effects, audio, sandstorms & UI polish

## Setup & Run

```bash
cd dune-riders
npm install
```

Start the **Colyseus multiplayer server** (port `2567`) and the **Vite client** (port `5173`) in two terminals:

```bash
# Terminal 1 - Multiplayer server
npm run dev:server

# Terminal 2 - Game client
npm run dev:client
```

Then open `http://localhost:5173` in two browser tabs:
1. Tab 1: Enter your name and click **Create Private Room** → copy the 5-character room code from the top bar.
2. Tab 2: Enter your name, paste the room code, and click **Join Room**.
3. You can also click **Solo Drive** to practice offline without the server.

### Typecheck & Build

```bash
npm run typecheck
npm run build
```

## Controls
- **W / S** or **Up / Down**: Accelerate / Brake & Reverse
- **A / D** or **Left / Right**: Steer (plus subtle air control while jumping)
- **Space**: Handbrake drift
- **R**: Reset vehicle upright
- **C**: Cycle camera (`Chase`, `Far Chase`, `Hood`, `Orbit`)
- **T**: Toggle live buggy tuning panel
