import * as THREE from 'three';
import { DEFAULT_SEED, generateDesertMap } from '@shared/terrain';
import { VEHICLE_SPECS } from '@shared/vehicles';
import { CameraRig } from './camera/CameraRig';
import { InputManager } from './input/InputManager';
import { PhysicsWorld } from './physics/PhysicsWorld';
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
  vehicleLabelEl.textContent = `Phase 1 · ${spec.name} · Seed ${seed}`;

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
  const camera = new THREE.PerspectiveCamera(64, window.innerWidth / window.innerHeight, 0.3, 900);

  loadingStatusEl.textContent = 'Generating desert dunes, canyon & oasis...';
  const map = generateDesertMap(seed);
  const desertRig = buildDesertScene(scene, map);

  loadingStatusEl.textContent = 'Initializing Rapier3D physics engine...';
  const physics = new PhysicsWorld(map, spec);
  await physics.init();

  // Vehicle visual (wheels live in world space so suspension & steering stay exact)
  const vehicleVisual = createVehicleVisual(spec);
  scene.add(vehicleVisual.root);
  for (const wheelMesh of vehicleVisual.wheelMeshes) {
    scene.add(wheelMesh);
  }

  // Camera & input
  const cameraRig = new CameraRig();
  const input = new InputManager(() => {
    camLabelEl.textContent = cameraRig.cycle();
  });

  // Prime first physics state & snap camera
  let snapshot = physics.step(FIXED_DT, input.getState());
  const vehiclePos = new THREE.Vector3(snapshot.position.x, snapshot.position.y, snapshot.position.z);
  const vehicleQuat = new THREE.Quaternion(
    snapshot.quaternion.x,
    snapshot.quaternion.y,
    snapshot.quaternion.z,
    snapshot.quaternion.w
  );
  cameraRig.snapTo(vehiclePos, vehicleQuat);

  // Resize handler
  const onResize = () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  };
  window.addEventListener('resize', onResize);

  // Reusable math temporaries (zero GC churn at 60 FPS)
  const steerQuat = new THREE.Quaternion();
  const rollQuat = new THREE.Quaternion();
  const yAxis = new THREE.Vector3(0, 1, 0);
  const xAxis = new THREE.Vector3(1, 0, 0);

  // Hide loading overlay
  loadingEl.classList.add('hidden');
  setTimeout(() => loadingEl.remove(), 400);

  // Expose lightweight debug hook for automated inspection
  (window as unknown as Record<string, unknown>).__DUNE_RIDERS__ = {
    getState: () => snapshot,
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
    vehicleQuat.set(
      snapshot.quaternion.x,
      snapshot.quaternion.y,
      snapshot.quaternion.z,
      snapshot.quaternion.w
    );
    vehicleVisual.root.position.copy(vehiclePos);
    vehicleVisual.root.quaternion.copy(vehicleQuat);

    // Apply wheel transforms (chassis quat * steer yaw * spin pitch)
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
      snapshot.speedKmh,
      (x, z) => map.getHeight(x, z)
    );
    desertRig.update(simTime, vehiclePos);

    // Update HUD at ~12 Hz
    hudTimer += frameDt;
    if (hudTimer >= 0.08) {
      hudTimer = 0;
      speedEl.textContent = String(snapshot.speedKmh);
      const sLabel = snapshot.surface.toUpperCase();
      surfacePillEl.textContent = sLabel;
      surfacePillEl.className = `surface-pill ${snapshot.surface}`;
      telemetryEl.innerHTML = [
        `FPS: ${displayFps}`,
        `Cam: ${cameraRig.label}`,
        `Wheels: ${snapshot.groundedWheels}/4`,
        `Pos: ${Math.round(vehiclePos.x)}, ${Math.round(vehiclePos.y)}, ${Math.round(vehiclePos.z)}`,
      ].join('<br />');
    }

    renderer.render(scene, camera);
  };

  requestAnimationFrame(animate);

  window.addEventListener('beforeunload', () => {
    window.removeEventListener('resize', onResize);
    input.dispose();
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
