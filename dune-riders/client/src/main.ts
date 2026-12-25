import * as THREE from 'three';
import { DEFAULT_BUGGY_TUNING, cloneBuggyTuning, type BuggyTuning } from '@shared/buggyTuning';
import { DEFAULT_SEED, generateDesertMap } from '@shared/terrain';
import { VEHICLE_SPECS } from '@shared/vehicles';
import { CameraRig } from './camera/CameraRig';
import { InputManager } from './input/InputManager';
import { PhysicsWorld } from './physics/PhysicsWorld';
import { TuningPanel } from './ui/TuningPanel';
import { createVehicleVisual } from './vehicles/VehicleMesh';
import { buildDesertScene } from './world/DesertScene';

const FIXED_DT = 1 / 60;
const MAX_FRAME_DT = 0.05;

async function bootstrap() {
  const appEl = document.getElementById('app')!;
  const loadingEl = document.getElementById('loading')!;
  const loadingStatusEl = document.getElementById('loading-status')!;
  const speedEl = document.getElementById('speed-value')!;
  const surfacePillEl = document.getElementById('surface-pill')!;
  const telemetryEl = document.getElementById('telemetry')!;
  const camLabelEl = document.getElementById('cam-label')!;
  const vehicleLabelEl = document.getElementById('vehicle-label')!;

  const spec = VEHICLE_SPECS.buggy;
  const seed = DEFAULT_SEED;
  let activeTuning: BuggyTuning = cloneBuggyTuning(DEFAULT_BUGGY_TUNING);
  vehicleLabelEl.textContent = `Phase 2 · ${spec.name} · Seed ${seed}`;

  // Renderer
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  appEl.appendChild(renderer.domElement);

  // Scene & camera
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    activeTuning.baseFov,
    window.innerWidth / window.innerHeight,
    0.3,
    900
  );

  loadingStatusEl.textContent = 'Generating desert dunes, canyon & oasis...';
  const map = generateDesertMap(seed);
  const desertRig = buildDesertScene(scene, map);

  loadingStatusEl.textContent = 'Initializing Rapier3D physics engine...';
  const physics = new PhysicsWorld(map, spec, activeTuning);
  await physics.init();

  // Vehicle visual (wheels live in world space so suspension & steering stay exact)
  const vehicleVisual = createVehicleVisual(spec);
  scene.add(vehicleVisual.root);
  for (const wheelMesh of vehicleVisual.wheelMeshes) {
    scene.add(wheelMesh);
  }

  // Live on-screen Tuning Panel (toggle with T)
  const tuningPanel = new TuningPanel(activeTuning, (next) => {
    activeTuning = next;
    physics.applyTuning(activeTuning);
  });

  // Camera & input
  const cameraRig = new CameraRig();
  const input = new InputManager(
    () => {
      camLabelEl.textContent = cameraRig.cycle();
    },
    () => {
      tuningPanel.toggle();
    }
  );

  // Prime first physics state & snap camera
  let snapshot = physics.step(FIXED_DT, input.getState());
  const vehiclePos = new THREE.Vector3(snapshot.position.x, snapshot.position.y, snapshot.position.z);
  const vehicleVel = new THREE.Vector3(snapshot.velocity.x, snapshot.velocity.y, snapshot.velocity.z);
  const vehicleQuat = new THREE.Quaternion(
    snapshot.quaternion.x,
    snapshot.quaternion.y,
    snapshot.quaternion.z,
    snapshot.quaternion.w
  );
  cameraRig.snapTo(vehiclePos, vehicleQuat, activeTuning);

  // Resize handler
  const onResize = () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', onResize);

  // Reusable math temporaries
  const steerQuat = new THREE.Quaternion();
  const rollQuat = new THREE.Quaternion();
  const yAxis = new THREE.Vector3(0, 1, 0);
  const xAxis = new THREE.Vector3(1, 0, 0);

  // Hide loading overlay
  loadingEl.classList.add('hidden');
  setTimeout(() => loadingEl.remove(), 400);

  // Debug hook for inspection
  (window as unknown as Record<string, unknown>).__DUNE_RIDERS__ = {
    getState: () => snapshot,
    getTuning: () => activeTuning,
    toggleTuning: (open?: boolean) => tuningPanel.toggle(open),
    setCamera: () => cameraRig.cycle(),
    reset: () => physics.resetVehicle(false),
    seed,
  };

  let accumulator = 0;
  let lastTime = performance.now();
  let simTime = 0;
  let fpsAccum = 0;
  let fpsFrames = 0;
  let displayFps = 60;
  let hudTimer = 0;

  const animate = (now: number) => {
    requestAnimationFrame(animate);

    const frameDt = Math.min(MAX_FRAME_DT, (now - lastTime) / 1000);
    lastTime = now;
    simTime += frameDt;
    accumulator += frameDt;

    fpsAccum += frameDt;
    fpsFrames++;
    if (fpsAccum >= 0.4) {
      displayFps = Math.round(fpsFrames / fpsAccum);
      fpsAccum = 0;
      fpsFrames = 0;
    }

    while (accumulator >= FIXED_DT) {
      snapshot = physics.step(FIXED_DT, input.getState());
      accumulator -= FIXED_DT;
    }

    // Apply chassis transform
    vehiclePos.set(snapshot.position.x, snapshot.position.y, snapshot.position.z);
    vehicleVel.set(snapshot.velocity.x, snapshot.velocity.y, snapshot.velocity.z);
    vehicleQuat.set(
      snapshot.quaternion.x,
      snapshot.quaternion.y,
      snapshot.quaternion.z,
      snapshot.quaternion.w
    );
    vehicleVisual.root.position.copy(vehiclePos);
    vehicleVisual.root.quaternion.copy(vehicleQuat);

    // Apply wheel transforms
    for (let i = 0; i < snapshot.wheels.length; i++) {
      const ws = snapshot.wheels[i];
      const wm = vehicleVisual.wheelMeshes[i];
      wm.position.set(ws.x, ws.y, ws.z);
      steerQuat.setFromAxisAngle(yAxis, ws.steering);
      rollQuat.setFromAxisAngle(xAxis, ws.rotation);
      wm.quaternion.copy(vehicleQuat).multiply(steerQuat).multiply(rollQuat);
    }

    // Update camera & desert environment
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
    desertRig.update(simTime, vehiclePos);

    // Update HUD at ~12 Hz
    hudTimer += frameDt;
    if (hudTimer >= 0.08) {
      hudTimer = 0;
      speedEl.textContent = String(snapshot.speedKmh);
      surfacePillEl.textContent = snapshot.surface.toUpperCase();
      surfacePillEl.className = `surface-pill ${snapshot.surface}`;
      const airTag = snapshot.isAirborne ? ` · AIR ${snapshot.airTime.toFixed(1)}s` : '';
      telemetryEl.innerHTML = [
        `FPS: ${displayFps}`,
        `Cam: ${cameraRig.label} (${Math.round(camera.fov)}°)`,
        `Wheels: ${snapshot.groundedWheels}/4${airTag}`,
        `Slip: ${Math.abs(snapshot.slipAngleDeg)}° · Steer: ${Math.round((snapshot.steerAngle * 180) / Math.PI)}°`,
        `Pos: ${Math.round(vehiclePos.x)}, ${Math.round(vehiclePos.y)}, ${Math.round(vehiclePos.z)}`,
      ].join('<br />');
    }

    renderer.render(scene, camera);
  };

  requestAnimationFrame(animate);

  window.addEventListener('beforeunload', () => {
    window.removeEventListener('resize', onResize);
    input.dispose();
    tuningPanel.dispose();
    vehicleVisual.dispose();
    desertRig.dispose();
    physics.dispose();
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
