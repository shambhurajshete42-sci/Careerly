# Dune Riders

A 3D multiplayer off-road desert driving game built with **Three.js**, **TypeScript**, **Vite**, **Rapier3D** (raycast vehicle controller), and **Colyseus**.

## Build Roadmap
- **Stage A (Current):** `1536m × 1536m` (~1.54 km × 1.54 km) chunked LOD desert (`64` chunks, 3 LOD levels with crack-free skirts) across 5 zones (**Open Dunes**, **Rocky Canyon**, **Oasis**, **Abandoned Village**, **Stunt Park**), alternate routes & risky shortcuts, hard perimeter walls, and live minimap.
- **Stage B:** More vehicles (4x4 Pickup, Monster Truck, Rally Car, Rock Crawler) + selection UI with stat bars & colours.
- **Stage C:** Server-controlled multiplayer checkpoints & results.
- **Stage D:** Competition (races, countdown, nitro, stunts/near-misses, best lap, ghost car, leaderboard, catch-up).
- **Stage E:** Quality polish (models, lighting, dust, tyre tracks, sandstorms, audio/music, pause & graphics settings).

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
