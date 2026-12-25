import * as THREE from 'three';
import { DEFAULT_BUGGY_TUNING, cloneBuggyTuning, type BuggyTuning } from '@shared/buggyTuning';
import { NET_SEND_HZ, type PlayerNetState } from '@shared/protocol';
import { DEFAULT_SEED, WORLD_SIZE, generateDesertMap, type DesertMap } from '@shared/terrain';
import { VEHICLE_SPECS } from '@shared/vehicles';
import { CameraRig } from './camera/CameraRig';
import { InputManager } from './input/InputManager';
import {
  MultiplayerClient,
  type ConnectionStatus,
  type PlayerMeta,
} from './net/MultiplayerClient';
import { PhysicsWorld } from './physics/PhysicsWorld';
import { LobbyOverlay } from './ui/LobbyOverlay';
import { Minimap, type MinimapMarker } from './ui/Minimap';
import { TuningPanel } from './ui/TuningPanel';
import { RemoteVehicle } from './vehicles/RemoteVehicle';
import { createVehicleVisual, type VehicleVisual } from './vehicles/VehicleMesh';
import { buildDesertScene, type DesertSceneRig } from './world/DesertScene';

const FIXED_DT = 1 / 60;
const MAX_FRAME_DT = 0.05;

async function bootstrap() {
  const appEl = document.getElementById('app')!;
  const loadingEl = document.getElementById('loading')!;
  const loadingStatusEl = document.getElementById('loading-status')!;
  const hudEl = document.getElementById('hud')!;
  const speedEl = document.getElementById('speed-value')!;
  const surfacePillEl = document.getElementById('surface-pill')!;
  const telemetryEl = document.getElementById('telemetry')!;
  const camLabelEl = document.getElementById('cam-label')!;
  const vehicleLabelEl = document.getElementById('vehicle-label')!;
  const mpBarEl = document.getElementById('mp-bar')!;
  const mpCodeEl = document.getElementById('mp-code')!;
  const mpCountEl = document.getElementById('mp-count')!;
  const mpDotEl = document.getElementById('mp-dot')!;
  const mpLeaveBtn = document.getElementById('mp-leave') as HTMLButtonElement;
  const mpListEl = document.getElementById('mp-players')!;
  const toastEl = document.getElementById('toast')!;

  const baseSpec = VEHICLE_SPECS.buggy;
  let activeTuning: BuggyTuning = cloneBuggyTuning(DEFAULT_BUGGY_TUNING);

  // Renderer
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  appEl.appendChild(renderer.domElement);

  // Scene & camera (extended far clip for the 1.54km x 1.54km desert)
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    activeTuning.baseFov,
    window.innerWidth / window.innerHeight,
    0.3,
    2400
  );

  // Active world state
  let currentSeed = DEFAULT_SEED;
  let map: DesertMap = generateDesertMap(currentSeed);
  let desertRig: DesertSceneRig = buildDesertScene(scene, map);
  const minimap = new Minimap(map);
  let physics: PhysicsWorld | null = null;
  let localVisual: VehicleVisual | null = null;
  const remoteVehicles = new Map<string, RemoteVehicle>();
  const playerMetas = new Map<string, PlayerMeta>();

  let isPlaying = false;
  let isMultiplayer = false;
  let activeRoomCode = '';
  let localColor = baseSpec.bodyColor;
  let netSendAccum = 0;

  let toastTimer: number | null = null;
  const showToast = (msg: string) => {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    if (toastTimer !== null) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), 3200);
  };

  const renderPlayerList = () => {
    mpCountEl.textContent = `${playerMetas.size}/8`;
    mpListEl.innerHTML = '';
    for (const m of playerMetas.values()) {
      const chip = document.createElement('div');
      chip.className = 'mp-player-chip';
      const dot = document.createElement('span');
      dot.className = 'mp-seat-dot';
      dot.style.background = m.connected ? m.color : '#fbbf24';
      const txt = document.createElement('span');
      txt.textContent = m.connected ? m.name : `${m.name} (…)`;
      chip.append(dot, txt);
      mpListEl.appendChild(chip);
    }
  };

  const setMpStatus = (status: ConnectionStatus) => {
    mpDotEl.className = `mp-dot ${status}`;
  };

  const clearWorldObjects = () => {
    if (localVisual) {
      scene.remove(localVisual.root);
      for (const w of localVisual.wheelMeshes) scene.remove(w);
      localVisual.dispose();
      localVisual = null;
    }
    if (physics) {
      physics.dispose();
      physics = null;
    }
    for (const rv of remoteVehicles.values()) {
      rv.dispose(scene);
    }
    remoteVehicles.clear();
  };

  const rebuildDesert = (seed: number) => {
    if (seed === currentSeed) return;
    desertRig.dispose();
    // Remove all previous scene objects cleanly
    while (scene.children.length > 0) {
      scene.remove(scene.children[0]);
    }
    currentSeed = seed;
    map = generateDesertMap(seed);
    desertRig = buildDesertScene(scene, map);
    minimap.setMap(map);
  };

  const cameraRig = new CameraRig();
  const tuningPanel = new TuningPanel(activeTuning, (next) => {
    activeTuning = next;
    physics?.applyTuning(activeTuning);
  });

  const input = new InputManager(
    () => {
      camLabelEl.textContent = cameraRig.cycle();
    },
    () => {
      if (isPlaying) tuningPanel.toggle();
    }
  );

  let snapshot = null as ReturnType<PhysicsWorld['step']> | null;

  const startDrivingSession = async (opts: {
    seed: number;
    multiplayer: boolean;
    roomCode?: string;
    seatIndex?: number;
    color?: string;
  }) => {
    clearWorldObjects();
    rebuildDesert(opts.seed);

    isMultiplayer = opts.multiplayer;
    activeRoomCode = opts.roomCode ?? '';
    localColor = opts.color ?? baseSpec.bodyColor;

    // Assign starting grid offset in multiplayer so players don't stack
    const seat = opts.seatIndex ?? 0;
    const col = seat % 4;
    const row = Math.floor(seat / 4);
    const spawnOverride = isMultiplayer
      ? { x: (col - 1.5) * 4.2, z: -row * 6.5, yaw: 0 }
      : undefined;

    const spec = { ...baseSpec, bodyColor: localColor };
    physics = new PhysicsWorld(map, spec, activeTuning, spawnOverride);
    await physics.init();

    localVisual = createVehicleVisual(spec);
    scene.add(localVisual.root);
    for (const w of localVisual.wheelMeshes) scene.add(w);

    snapshot = physics.step(FIXED_DT, input.getState());
    const startPos = new THREE.Vector3(snapshot.position.x, snapshot.position.y, snapshot.position.z);
    const startQuat = new THREE.Quaternion(
      snapshot.quaternion.x,
      snapshot.quaternion.y,
      snapshot.quaternion.z,
      snapshot.quaternion.w
    );
    cameraRig.snapTo(startPos, startQuat, activeTuning);

    isPlaying = true;
    hudEl.classList.remove('hidden');
    minimap.setVisible(true);
    mpBarEl.classList.toggle('hidden', !isMultiplayer);
    if (isMultiplayer) {
      mpCodeEl.textContent = activeRoomCode;
      vehicleLabelEl.textContent = `Multiplayer · ${spec.name} · Seed ${currentSeed}`;
      renderPlayerList();
    } else {
      vehicleLabelEl.textContent = `Solo Drive · ${spec.name} · Seed ${currentSeed}`;
    }
  };

  // Multiplayer client
  const mpClient = new MultiplayerClient({
    onStatus: setMpStatus,
    onPlayerAdd: (meta, initial, isLocal) => {
      playerMetas.set(meta.sessionId, meta);
      renderPlayerList();
      if (isLocal) return;
      if (remoteVehicles.has(meta.sessionId)) return;
      const rv = new RemoteVehicle(meta.sessionId, meta.name, meta.color, baseSpec, scene);
      rv.pushSnapshot(initial, performance.now());
      rv.update(performance.now());
      remoteVehicles.set(meta.sessionId, rv);
    },
    onPlayerUpdate: (meta, state, isLocal) => {
      playerMetas.set(meta.sessionId, meta);
      renderPlayerList();
      if (isLocal) return;
      let rv = remoteVehicles.get(meta.sessionId);
      if (!rv) {
        rv = new RemoteVehicle(meta.sessionId, meta.name, meta.color, baseSpec, scene);
        remoteVehicles.set(meta.sessionId, rv);
      }
      rv.setMeta(meta.name, meta.color, meta.connected);
      rv.pushSnapshot(state, performance.now());
    },
    onPlayerRemove: (sessionId) => {
      playerMetas.delete(sessionId);
      renderPlayerList();
      const rv = remoteVehicles.get(sessionId);
      if (rv) {
        rv.dispose(scene);
        remoteVehicles.delete(sessionId);
      }
    },
    onToast: showToast,
  });

  // Copy room code on click
  mpCodeEl.addEventListener('click', async () => {
    if (!activeRoomCode) return;
    try {
      await navigator.clipboard.writeText(activeRoomCode);
      showToast(`Copied room code ${activeRoomCode}!`);
    } catch {
      showToast(`Room code: ${activeRoomCode}`);
    }
  });

  // Lobby UI
  const lobby = new LobbyOverlay({
    onCreateRoom: async (name, seed) => {
      playerMetas.clear();
      const info = await mpClient.createRoom(name, seed);
      await startDrivingSession({
        seed: info.seed,
        multiplayer: true,
        roomCode: info.roomCode,
        seatIndex: info.seatIndex,
        color: info.color,
      });
      showToast(`Room ${info.roomCode} created! Share the code with friends.`);
    },
    onJoinRoom: async (code, name) => {
      playerMetas.clear();
      const info = await mpClient.joinByCode(code, name);
      await startDrivingSession({
        seed: info.seed,
        multiplayer: true,
        roomCode: info.roomCode,
        seatIndex: info.seatIndex,
        color: info.color,
      });
      showToast(`Joined room ${info.roomCode}!`);
    },
    onSoloPlay: (_name, seed) => {
      playerMetas.clear();
      void startDrivingSession({ seed, multiplayer: false });
    },
  });

  mpLeaveBtn.addEventListener('click', async () => {
    await mpClient.leave();
    playerMetas.clear();
    clearWorldObjects();
    isPlaying = false;
    isMultiplayer = false;
    hudEl.classList.add('hidden');
    minimap.setVisible(false);
    mpBarEl.classList.add('hidden');
    tuningPanel.toggle(false);
    lobby.show();
    mpLeaveBtn.blur();
  });

  // Attempt seamless reconnect on refresh if a valid session token is stored
  loadingStatusEl.textContent = 'Building 960m × 960m desert world...';
  const reconnected = await mpClient.tryReconnectFromStorage();
  if (reconnected) {
    lobby.hide();
    await startDrivingSession({
      seed: reconnected.seed,
      multiplayer: true,
      roomCode: reconnected.roomCode,
      seatIndex: reconnected.seatIndex,
      color: reconnected.color,
    });
    showToast(`Reconnected to room ${reconnected.roomCode}!`);
  }

  // Resize handler
  const onResize = () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', onResize);

  // Reusable temporaries
  const vehiclePos = new THREE.Vector3();
  const vehicleVel = new THREE.Vector3();
  const vehicleQuat = new THREE.Quaternion();
  const focusPos = new THREE.Vector3();
  const steerQuat = new THREE.Quaternion();
  const rollQuat = new THREE.Quaternion();
  const yAxis = new THREE.Vector3(0, 1, 0);
  const xAxis = new THREE.Vector3(1, 0, 0);

  // Hide loading overlay
  loadingEl.classList.add('hidden');
  setTimeout(() => loadingEl.remove(), 400);

  // Debug / inspection hook
  (window as unknown as Record<string, unknown>).__DUNE_RIDERS__ = {
    getState: () => snapshot,
    getTuning: () => activeTuning,
    getMapSize: () => WORLD_SIZE,
    getChunkStats: () => desertRig.chunkManager.getStats(),
    getZone: () => (snapshot ? map.getZoneName(snapshot.position.x, snapshot.position.z) : 'Open Dunes'),
    getRoomInfo: () => ({
      multiplayer: isMultiplayer,
      roomCode: activeRoomCode,
      seed: currentSeed,
      players: playerMetas.size,
      remoteVehicles: remoteVehicles.size,
    }),
    toggleTuning: (open?: boolean) => tuningPanel.toggle(open),
    setCamera: () => cameraRig.cycle(),
    reset: () => physics?.resetVehicle(false),
  };

  let accumulator = 0;
  let lastTime = performance.now();
  let simTime = 0;
  let fpsAccum = 0;
  let fpsFrames = 0;
  let displayFps = 60;
  let hudTimer = 0;
  const sendInterval = 1 / NET_SEND_HZ;

  const animate = (now: number) => {
    requestAnimationFrame(animate);

    const frameDt = Math.min(MAX_FRAME_DT, (now - lastTime) / 1000);
    lastTime = now;
    simTime += frameDt;

    fpsAccum += frameDt;
    fpsFrames++;
    if (fpsAccum >= 0.4) {
      displayFps = Math.round(fpsFrames / fpsAccum);
      fpsAccum = 0;
      fpsFrames = 0;
    }

    if (isPlaying && physics && localVisual) {
      accumulator += frameDt;
      while (accumulator >= FIXED_DT) {
        snapshot = physics.step(FIXED_DT, input.getState());
        accumulator -= FIXED_DT;
      }

      if (snapshot) {
        vehiclePos.set(snapshot.position.x, snapshot.position.y, snapshot.position.z);
        vehicleVel.set(snapshot.velocity.x, snapshot.velocity.y, snapshot.velocity.z);
        vehicleQuat.set(
          snapshot.quaternion.x,
          snapshot.quaternion.y,
          snapshot.quaternion.z,
          snapshot.quaternion.w
        );
        localVisual.root.position.copy(vehiclePos);
        localVisual.root.quaternion.copy(vehicleQuat);

        for (let i = 0; i < snapshot.wheels.length; i++) {
          const ws = snapshot.wheels[i];
          const wm = localVisual.wheelMeshes[i];
          wm.position.set(ws.x, ws.y, ws.z);
          steerQuat.setFromAxisAngle(yAxis, ws.steering);
          rollQuat.setFromAxisAngle(xAxis, ws.rotation);
          wm.quaternion.copy(vehicleQuat).multiply(steerQuat).multiply(rollQuat);
        }

        // Send 20 Hz state snapshots when in a multiplayer room
        if (isMultiplayer) {
          netSendAccum += frameDt;
          if (netSendAccum >= sendInterval) {
            netSendAccum = 0;
            const netPayload: PlayerNetState = {
              x: snapshot.position.x,
              y: snapshot.position.y,
              z: snapshot.position.z,
              qx: snapshot.quaternion.x,
              qy: snapshot.quaternion.y,
              qz: snapshot.quaternion.z,
              qw: snapshot.quaternion.w,
              vx: snapshot.velocity.x,
              vy: snapshot.velocity.y,
              vz: snapshot.velocity.z,
              speedKmh: snapshot.speedKmh,
              steer: snapshot.steerAngle,
              grounded: snapshot.groundedWheels,
              handbrake: snapshot.isHandbraking,
              wRot: [
                snapshot.wheels[0]?.rotation ?? 0,
                snapshot.wheels[1]?.rotation ?? 0,
                snapshot.wheels[2]?.rotation ?? 0,
                snapshot.wheels[3]?.rotation ?? 0,
              ],
              wSusp: [
                snapshot.wheels[0]?.suspensionLength ?? 0.55,
                snapshot.wheels[1]?.suspensionLength ?? 0.55,
                snapshot.wheels[2]?.suspensionLength ?? 0.55,
                snapshot.wheels[3]?.suspensionLength ?? 0.55,
              ],
            };
            mpClient.sendState(netPayload);
          }
        }

        // Smoothly interpolate all remote players
        for (const rv of remoteVehicles.values()) {
          rv.update(now);
        }

        cameraRig.update(
          camera,
          frameDt,
          vehiclePos,
          vehicleQuat,
          vehicleVel,
          snapshot.speedKmh,
          (x, z) => map.getHeight(x, z),
          activeTuning
        );
        focusPos.copy(vehiclePos);

        hudTimer += frameDt;
        if (hudTimer >= 0.08) {
          hudTimer = 0;
          speedEl.textContent = String(snapshot.speedKmh);
          surfacePillEl.textContent = snapshot.surface.toUpperCase();
          surfacePillEl.className = `surface-pill ${snapshot.surface}`;
          const airTag = snapshot.isAirborne ? ` · AIR ${snapshot.airTime.toFixed(1)}s` : '';
          const cStats = desertRig.chunkManager.getStats();
          telemetryEl.innerHTML = [
            `FPS: ${displayFps} · ${(cStats.triangles / 1000).toFixed(1)}k tris`,
            `LOD: ${cStats.lod0}/${cStats.lod1}/${cStats.lod2}`,
            `Cam: ${cameraRig.label} (${Math.round(camera.fov)}°)`,
            `Wheels: ${snapshot.groundedWheels}/4${airTag}`,
            `Pos: ${Math.round(vehiclePos.x)}, ${Math.round(vehiclePos.y)}, ${Math.round(vehiclePos.z)}`,
          ].join('<br />');

          // Compute yaw for minimap arrow & remote markers
          const q = snapshot.quaternion;
          const playerYaw = Math.atan2(
            2 * (q.w * q.y + q.x * q.z),
            1 - 2 * (q.y * q.y + q.z * q.z)
          );
          const remoteMarkers: MinimapMarker[] = [];
          for (const rv of remoteVehicles.values()) {
            const p = rv.visual.root.position;
            const meta = playerMetas.get(rv.sessionId);
            remoteMarkers.push({ x: p.x, z: p.z, color: meta?.color ?? '#38bdf8' });
          }
          minimap.update(vehiclePos.x, vehiclePos.z, playerYaw, localColor, remoteMarkers);
        }
      }
    } else {
      // Live animated sunset desert flyover behind the lobby overlay
      const a = simTime * 0.12;
      const fx = Math.sin(a) * 145;
      const fz = 110 + Math.cos(a) * 145;
      const fy = Math.max(38, map.getHeight(fx, fz) + 32);
      camera.position.set(fx, fy, fz);
      camera.lookAt(0, 8, 120);
      focusPos.set(0, 10, 120);
    }

    desertRig.update(simTime, focusPos, frameDt);
    renderer.render(scene, camera);
  };

  requestAnimationFrame(animate);

  window.addEventListener('beforeunload', () => {
    window.removeEventListener('resize', onResize);
    input.dispose();
    lobby.dispose();
    minimap.dispose();
    tuningPanel.dispose();
    clearWorldObjects();
    desertRig.dispose();
    renderer.dispose();
  });
}

bootstrap().catch((err) => {
  console.error('[Dune Riders] Failed to start:', err);
  const statusEl = document.getElementById('loading-status');
  if (statusEl) {
    statusEl.textContent = `Error: ${err instanceof Error ? err.message : String(err)}`;
  }
});
