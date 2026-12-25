import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { type BuggyTuning } from '@shared/buggyTuning';
import { NET_SEND_HZ, type PlayerNetState } from '@shared/protocol';
import { DEFAULT_SEED, WORLD_SIZE, generateDesertMap, type DesertMap } from '@shared/terrain';
import type { VehicleId } from '@shared/types';
import { VEHICLE_SPECS, createTuningForVehicle } from '@shared/vehicles';
import { CameraRig } from './camera/CameraRig';
import { DesertEffects } from './effects/DesertEffects';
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
import { GarageDrawer } from './ui/VehicleSelector';
import { RemoteVehicle } from './vehicles/RemoteVehicle';
import { createVehicleVisual, type VehicleVisual } from './vehicles/VehicleMesh';
import { buildDesertScene, type DesertSceneRig } from './world/DesertScene';

const FIXED_DT = 1 / 60;
const MAX_FRAME_DT = 0.05;

function resolveSpec(id: string | undefined) {
  return VEHICLE_SPECS[(id as VehicleId) in VEHICLE_SPECS ? (id as VehicleId) : 'buggy'];
}

async function bootstrap() {
  const appEl = document.getElementById('app')!;
  const loadingEl = document.getElementById('loading')!;
  const loadingStatusEl = document.getElementById('loading-status')!;
  const hudEl = document.getElementById('hud')!;
  const speedEl = document.getElementById('speed-value')!;
  const speedArcEl = document.getElementById('speed-arc-fill') as SVGCircleElement | null;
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

  let activeVehicleId: VehicleId = 'buggy';
  let localColor = VEHICLE_SPECS.buggy.bodyColor;
  let activeTuning: BuggyTuning = createTuningForVehicle(VEHICLE_SPECS.buggy);

  // Renderer
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  appEl.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(activeTuning.baseFov, window.innerWidth / window.innerHeight, 0.3, 2400);

  // Cinematic subtle bloom pass (sun disc, LED brake lights, roof light bar, holo gates)
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.24, // crisp subtle glow on sun, brake LEDs & holo gates without washing sand
    0.35,
    0.96
  );
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());

  let currentSeed = DEFAULT_SEED;
  let map: DesertMap = generateDesertMap(currentSeed);
  let desertRig: DesertSceneRig = buildDesertScene(scene, map, renderer);
  let effects: DesertEffects = new DesertEffects(scene, desertRig.textures);
  const minimap = new Minimap(map);
  let physics: PhysicsWorld | null = null;
  let localVisual: VehicleVisual | null = null;
  const remoteVehicles = new Map<string, RemoteVehicle>();
  const playerMetas = new Map<string, PlayerMeta>();

  let isPlaying = false;
  let isMultiplayer = false;
  let activeRoomCode = '';
  let netSendAccum = 0;

  let toastTimer: number | null = null;
  const showToast = (msg: string) => {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    if (toastTimer !== null) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), 3200);
  };

  const updateBadgeLabel = () => {
    const spec = VEHICLE_SPECS[activeVehicleId];
    vehicleLabelEl.textContent = isMultiplayer
      ? `Multiplayer · ${spec.name} · Seed ${currentSeed}`
      : `Stage 2 · ${spec.name} · Seed ${currentSeed}`;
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
      const vShort = resolveSpec(m.vehicleId).name.split(' ')[0];
      txt.textContent = m.connected ? `${m.name} (${vShort})` : `${m.name} (…)`;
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
    effects.dispose(scene);
    desertRig.dispose();
    while (scene.children.length > 0) scene.remove(scene.children[0]);
    currentSeed = seed;
    map = generateDesertMap(seed);
    desertRig = buildDesertScene(scene, map, renderer);
    effects = new DesertEffects(scene, desertRig.textures);
    minimap.setMap(map);
  };

  const cameraRig = new CameraRig();
  const tuningPanel = new TuningPanel(activeTuning, (next) => {
    activeTuning = next;
    physics?.applyTuning(activeTuning);
  });

  const applyLocalVehicleSwap = (vehicleId: VehicleId, color: string) => {
    activeVehicleId = vehicleId;
    localColor = color;
    const baseSpec = VEHICLE_SPECS[vehicleId];
    activeTuning = createTuningForVehicle(baseSpec);
    tuningPanel.setTuning(activeTuning);

    if (physics && localVisual) {
      const coloredSpec = { ...baseSpec, bodyColor: localColor };
      physics.swapVehicle(coloredSpec, activeTuning);
      scene.remove(localVisual.root);
      for (const w of localVisual.wheelMeshes) scene.remove(w);
      localVisual.dispose();
      localVisual = createVehicleVisual(coloredSpec, desertRig.textures);
      scene.add(localVisual.root);
      for (const w of localVisual.wheelMeshes) scene.add(w);
      updateBadgeLabel();
      showToast(`Switched to ${baseSpec.name}`);
      if (isMultiplayer) {
        mpClient.sendVehicleChoice(vehicleId, color);
      }
    }
  };

  const garageDrawer = new GarageDrawer({ vehicleId: activeVehicleId, color: localColor }, (sel) => {
    applyLocalVehicleSwap(sel.vehicleId, sel.color);
  });

  const input = new InputManager(
    () => { camLabelEl.textContent = cameraRig.cycle(); },
    () => { if (isPlaying) { garageDrawer.toggle(false); tuningPanel.toggle(); } },
    () => { if (isPlaying) { tuningPanel.toggle(false); garageDrawer.toggle(); } }
  );

  let snapshot = null as ReturnType<PhysicsWorld['step']> | null;

  const startDrivingSession = async (opts: {
    seed: number;
    multiplayer: boolean;
    roomCode?: string;
    seatIndex?: number;
    vehicleId: VehicleId;
    color: string;
  }) => {
    clearWorldObjects();
    rebuildDesert(opts.seed);

    isMultiplayer = opts.multiplayer;
    activeRoomCode = opts.roomCode ?? '';
    activeVehicleId = opts.vehicleId;
    localColor = opts.color;

    const baseSpec = VEHICLE_SPECS[activeVehicleId];
    activeTuning = createTuningForVehicle(baseSpec);
    tuningPanel.setTuning(activeTuning);
    garageDrawer.setSelection({ vehicleId: activeVehicleId, color: localColor });

    const seat = opts.seatIndex ?? 0;
    const col = seat % 4;
    const row = Math.floor(seat / 4);
    const spawnOverride = isMultiplayer ? { x: (col - 1.5) * 5.6, z: -row * 8.5, yaw: 0 } : undefined;

    const spec = { ...baseSpec, bodyColor: localColor };
    physics = new PhysicsWorld(map, spec, activeTuning, spawnOverride);
    await physics.init();

    localVisual = createVehicleVisual(spec, desertRig.textures);
    scene.add(localVisual.root);
    for (const w of localVisual.wheelMeshes) scene.add(w);

    snapshot = physics.step(FIXED_DT, input.getState());
    const startPos = new THREE.Vector3(snapshot.position.x, snapshot.position.y, snapshot.position.z);
    const startQuat = new THREE.Quaternion(snapshot.quaternion.x, snapshot.quaternion.y, snapshot.quaternion.z, snapshot.quaternion.w);
    cameraRig.snapTo(startPos, startQuat, activeTuning);

    isPlaying = true;
    hudEl.classList.remove('hidden');
    minimap.setVisible(true);
    mpBarEl.classList.toggle('hidden', !isMultiplayer);
    if (isMultiplayer) {
      mpCodeEl.textContent = activeRoomCode;
      renderPlayerList();
    }
    updateBadgeLabel();
  };

  const mpClient = new MultiplayerClient({
    onStatus: setMpStatus,
    onPlayerAdd: (meta, initial, isLocal) => {
      playerMetas.set(meta.sessionId, meta);
      renderPlayerList();
      if (isLocal || remoteVehicles.has(meta.sessionId)) return;
      const rv = new RemoteVehicle(meta.sessionId, meta.name, meta.color, resolveSpec(meta.vehicleId), scene, desertRig.textures);
      rv.pushSnapshot(initial, performance.now());
      rv.update(performance.now());
      remoteVehicles.set(meta.sessionId, rv);
    },
    onPlayerUpdate: (meta, state, isLocal) => {
      playerMetas.set(meta.sessionId, meta);
      renderPlayerList();
      if (isLocal) return;
      const spec = resolveSpec(meta.vehicleId);
      let rv = remoteVehicles.get(meta.sessionId);
      if (!rv) {
        rv = new RemoteVehicle(meta.sessionId, meta.name, meta.color, spec, scene, desertRig.textures);
        remoteVehicles.set(meta.sessionId, rv);
      } else {
        rv.setMeta(meta.name, meta.color, meta.connected, spec);
      }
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

  mpCodeEl.addEventListener('click', async () => {
    if (!activeRoomCode) return;
    try {
      await navigator.clipboard.writeText(activeRoomCode);
      showToast(`Copied room code ${activeRoomCode}!`);
    } catch {
      showToast(`Room code: ${activeRoomCode}`);
    }
  });

  const lobby = new LobbyOverlay({
    onCreateRoom: async (name, seed, vehicleId, color) => {
      playerMetas.clear();
      const info = await mpClient.createRoom(name, seed, vehicleId, color);
      await startDrivingSession({
        seed: info.seed,
        multiplayer: true,
        roomCode: info.roomCode,
        seatIndex: info.seatIndex,
        vehicleId,
        color,
      });
      showToast(`Room ${info.roomCode} created!`);
    },
    onJoinRoom: async (code, name, vehicleId, color) => {
      playerMetas.clear();
      const info = await mpClient.joinByCode(code, name, vehicleId, color);
      await startDrivingSession({
        seed: info.seed,
        multiplayer: true,
        roomCode: info.roomCode,
        seatIndex: info.seatIndex,
        vehicleId,
        color,
      });
      showToast(`Joined room ${info.roomCode}!`);
    },
    onSoloPlay: (_name, seed, vehicleId, color) => {
      playerMetas.clear();
      void startDrivingSession({ seed, multiplayer: false, vehicleId, color });
    },
    onSelectionChange: (vehicleId, color) => {
      activeVehicleId = vehicleId;
      localColor = color;
    },
  });

  // Load saved vehicle choice into garage immediately
  const savedSel = lobby.getSelection();
  activeVehicleId = savedSel.vehicleId;
  localColor = savedSel.color;
  garageDrawer.setSelection(savedSel);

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
    garageDrawer.toggle(false);
    lobby.show();
    mpLeaveBtn.blur();
  });

  loadingStatusEl.textContent = 'Building 1.54km desert world...';
  const reconnected = await mpClient.tryReconnectFromStorage();
  if (reconnected) {
    lobby.hide();
    await startDrivingSession({
      seed: reconnected.seed,
      multiplayer: true,
      roomCode: reconnected.roomCode,
      seatIndex: reconnected.seatIndex,
      vehicleId: activeVehicleId,
      color: localColor,
    });
    showToast(`Reconnected to room ${reconnected.roomCode}!`);
  }

  const onResize = () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    composer.setSize(window.innerWidth, window.innerHeight);
    bloomPass.resolution.set(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', onResize);

  const vehiclePos = new THREE.Vector3();
  const vehicleVel = new THREE.Vector3();
  const vehicleQuat = new THREE.Quaternion();
  const focusPos = new THREE.Vector3();
  const steerQuat = new THREE.Quaternion();
  const rollQuat = new THREE.Quaternion();
  const yAxis = new THREE.Vector3(0, 1, 0);
  const xAxis = new THREE.Vector3(1, 0, 0);

  loadingEl.classList.add('hidden');
  setTimeout(() => loadingEl.remove(), 400);

  (window as unknown as Record<string, unknown>).__DUNE_RIDERS__ = {
    getState: () => snapshot,
    getTuning: () => activeTuning,
    getMapSize: () => WORLD_SIZE,
    getVehicle: () => ({ id: activeVehicleId, color: localColor, wheels: VEHICLE_SPECS[activeVehicleId].wheels.length }),
    swapVehicle: (id: VehicleId, color = localColor) => applyLocalVehicleSwap(id, color),
    toggleGarage: (open?: boolean) => garageDrawer.toggle(open),
    toggleTuning: (open?: boolean) => tuningPanel.toggle(open),
    getChunkStats: () => desertRig.chunkManager.getStats(),
    getRoomInfo: () => ({ multiplayer: isMultiplayer, roomCode: activeRoomCode, seed: currentSeed, players: playerMetas.size }),
  };

  let accumulator = 0;
  let lastTime = performance.now();
  let simTime = 0;
  let fpsAccum = 0;
  let fpsFrames = 0;
  let displayFps = 60;
  let hudTimer = 0;
  let camShake = 0;
  let wasAirborne = false;
  let bodyPitchOffset = 0;
  let lastInput = input.getState();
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
        lastInput = input.getState();
        snapshot = physics.step(FIXED_DT, lastInput);
        accumulator -= FIXED_DT;
      }

      if (snapshot) {
        vehiclePos.set(snapshot.position.x, snapshot.position.y, snapshot.position.z);
        vehicleVel.set(snapshot.velocity.x, snapshot.velocity.y, snapshot.velocity.z);
        vehicleQuat.set(snapshot.quaternion.x, snapshot.quaternion.y, snapshot.quaternion.z, snapshot.quaternion.w);
        localVisual.root.position.copy(vehiclePos);
        localVisual.root.quaternion.copy(vehicleQuat);

        for (let i = 0; i < snapshot.wheels.length && i < localVisual.wheelMeshes.length; i++) {
          const ws = snapshot.wheels[i];
          const wm = localVisual.wheelMeshes[i];
          wm.position.set(ws.x, ws.y, ws.z);
          steerQuat.setFromAxisAngle(yAxis, ws.steering);
          rollQuat.setFromAxisAngle(xAxis, ws.rotation);
          wm.quaternion.copy(vehicleQuat).multiply(steerQuat).multiply(rollQuat);
        }
        // Animate control arms, helical coil-over springs & contact AO shadow in real time!
        const groundY = map.getHeight(snapshot.position.x, snapshot.position.z);
        localVisual.updateSuspension(snapshot.wheels, groundY);

        // Reactive LED brake lights + subtle squat/dive pitch feel
        const isBraking = lastInput.brake > 0 || lastInput.handbrake;
        localVisual.setBraking(isBraking);
        const targetPitch = isBraking ? 0.045 : lastInput.throttle > 0 ? -0.028 : 0;
        bodyPitchOffset += (targetPitch - bodyPitchOffset) * Math.min(1, 9 * frameDt);
        localVisual.bodyGroup.rotation.x = bodyPitchOffset;

        // Landing bump & high-speed desert shake
        if (wasAirborne && !snapshot.isAirborne) {
          camShake = Math.min(0.42, 0.28);
        }
        wasAirborne = snapshot.isAirborne;
        camShake = Math.max(0, camShake - frameDt * 1.4);

        // Emit sunlit golden dust plumes & persistent tyre tracks behind grounded wheels
        const specNow = VEHICLE_SPECS[activeVehicleId];
        effects.emitFromVehicle(
          snapshot.wheels,
          specNow.wheels.map((w) => w.width),
          specNow.wheels.map((w) => w.radius),
          snapshot.velocity,
          snapshot.surface,
          snapshot.isHandbraking || Math.abs(snapshot.slipAngleDeg) > 12,
          (x, z) => map.getHeight(x, z),
          (x, z) => map.getNormal(x, z),
          frameDt,
          true
        );
        effects.update(frameDt);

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
              wRot: snapshot.wheels.map((w) => w.rotation),
              wSusp: snapshot.wheels.map((w) => w.suspensionLength),
            };
            mpClient.sendState(netPayload);
          }
        }

        for (const rv of remoteVehicles.values()) rv.update(now);

        cameraRig.update(camera, frameDt, vehiclePos, vehicleQuat, vehicleVel, snapshot.speedKmh, (x, z) => map.getHeight(x, z), activeTuning);
        if (camShake > 0.005) {
          camera.position.x += (Math.random() - 0.5) * camShake;
          camera.position.y += (Math.random() - 0.5) * camShake * 0.8;
        }
        focusPos.copy(vehiclePos);

        hudTimer += frameDt;
        if (hudTimer >= 0.08) {
          hudTimer = 0;
          speedEl.textContent = String(snapshot.speedKmh);
          if (speedArcEl) {
            const pct = Math.min(1, snapshot.speedKmh / Math.max(80, VEHICLE_SPECS[activeVehicleId].maxSpeedKmh));
            const arcLen = 302;
            speedArcEl.style.strokeDashoffset = String(arcLen * (1 - pct * 0.78));
          }
          surfacePillEl.textContent = snapshot.surface.toUpperCase();
          surfacePillEl.className = `surface-pill ${snapshot.surface}`;
          const wTotal = VEHICLE_SPECS[activeVehicleId].wheels.length;
          const airTag = snapshot.isAirborne ? ` · AIR ${snapshot.airTime.toFixed(1)}s` : '';
          const cStats = desertRig.chunkManager.getStats();
          telemetryEl.innerHTML = [
            `FPS: ${displayFps} · ${(cStats.triangles / 1000).toFixed(1)}k tris`,
            `LOD: ${cStats.lod0}/${cStats.lod1}/${cStats.lod2}`,
            `Cam: ${cameraRig.label} (${Math.round(camera.fov)}°)`,
            `Wheels: ${snapshot.groundedWheels}/${wTotal}${airTag}`,
            `Pos: ${Math.round(vehiclePos.x)}, ${Math.round(vehiclePos.y)}, ${Math.round(vehiclePos.z)}`,
          ].join('<br />');

          const q = snapshot.quaternion;
          const playerYaw = Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.y * q.y + q.z * q.z));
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
      const a = simTime * 0.12;
      const fx = Math.sin(a) * 145;
      const fz = 110 + Math.cos(a) * 145;
      const fy = Math.max(38, map.getHeight(fx, fz) + 32);
      camera.position.set(fx, fy, fz);
      camera.lookAt(0, 8, 120);
      focusPos.set(0, 10, 120);
    }

    desertRig.update(simTime, focusPos, frameDt);
    composer.render();
  };

  requestAnimationFrame(animate);

  window.addEventListener('beforeunload', () => {
    window.removeEventListener('resize', onResize);
    input.dispose();
    lobby.dispose();
    garageDrawer.dispose();
    minimap.dispose();
    tuningPanel.dispose();
    clearWorldObjects();
    effects.dispose(scene);
    desertRig.dispose();
    renderer.dispose();
  });
}

bootstrap().catch((err) => {
  console.error('[Dune Riders] Failed to start:', err);
  const statusEl = document.getElementById('loading-status');
  if (statusEl) statusEl.textContent = `Error: ${err instanceof Error ? err.message : String(err)}`;
});
