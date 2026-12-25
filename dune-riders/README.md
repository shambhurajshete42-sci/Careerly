# Dune Riders

A 3D multiplayer off-road desert driving game built with **Three.js**, **TypeScript**, **Vite**, **Rapier3D** (raycast vehicle controller), and **Colyseus** (added in Phase 3).

## Build Phases
1. **Phase 1 (Current):** One vehicle (Dune Buggy) driving on procedurally generated seeded desert terrain with dunes, rocky canyons, ramps, and an oasis.
2. Phase 2: Handling tuning
3. Phase 3: Multiplayer rooms & syncing (Colyseus, up to 8 players)
4. Phase 4: Additional vehicles (4x4 Pickup, Monster Truck) & Checkpoint Race mode
5. Phase 5: Effects, audio, sandstorms & UI polish

## Setup & Run

```bash
cd dune-riders
npm install
npm run dev
```

Then open the URL printed by Vite (default `http://localhost:5173`).

### Typecheck & Build

```bash
npm run typecheck
npm run build
```

## Controls
- **W / S** or **Up / Down**: Accelerate / Brake & Reverse
- **A / D** or **Left / Right**: Steer
- **Space**: Handbrake
- **R**: Reset vehicle upright
- **C**: Cycle camera (`Chase`, `Far Chase`, `Hood`, `Orbit`)
