import * as THREE from 'three';

export interface DesertTextures {
  sandBump: THREE.CanvasTexture;
  sandGrain: THREE.CanvasTexture;
  rockBump: THREE.CanvasTexture;
  waterBump: THREE.CanvasTexture;
  dustSprite: THREE.CanvasTexture;
  tireTrack: THREE.CanvasTexture;
  treadBump: THREE.CanvasTexture;
  gateChevron: THREE.CanvasTexture;
  dispose(): void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function setupRepeat(tex: THREE.CanvasTexture, rx: number, ry: number): THREE.CanvasTexture {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  tex.anisotropy = 4;
  return tex;
}

export function createDesertTextures(): DesertTextures {
  // 1. Tileable sand ripple bump map (organic wind-carved dunes)
  const [sbC, sbCtx] = makeCanvas(512, 512);
  const sbImg = sbCtx.createImageData(512, 512);
  for (let y = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++) {
      const u = (x / 512) * Math.PI * 2;
      const v = (y / 512) * Math.PI * 2;
      // Periodic wind ripples + micro sand grain
      const warp = Math.sin(u * 2 + Math.cos(v * 3)) * 0.55 + Math.cos(u * 3 - v * 2) * 0.25;
      const ripple = Math.sin(v * 14 + warp * 2.2) * 0.5 + 0.5;
      const subRipple = Math.sin(v * 28 + u * 4 + warp) * 0.5 + 0.5;
      const grain = (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
      const gAbs = Math.abs(grain);
      const val = Math.max(0, Math.min(255, (ripple * 0.62 + subRipple * 0.22 + gAbs * 0.16) * 255));
      const idx = (y * 512 + x) * 4;
      sbImg.data[idx] = val;
      sbImg.data[idx + 1] = val;
      sbImg.data[idx + 2] = val;
      sbImg.data[idx + 3] = 255;
    }
  }
  sbCtx.putImageData(sbImg, 0, 0);
  const sandBump = setupRepeat(new THREE.CanvasTexture(sbC), 52, 52);

  // 2. Subtle sand albedo variation map (multiplies vertex biome colors cleanly)
  const [sgC, sgCtx] = makeCanvas(512, 512);
  const sgImg = sgCtx.createImageData(512, 512);
  for (let y = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++) {
      const u = (x / 512) * Math.PI * 2;
      const v = (y / 512) * Math.PI * 2;
      const wave = Math.sin(v * 14 + Math.sin(u * 2 + Math.cos(v * 3)) * 1.2) * 0.055;
      const streak = Math.sin(u * 5 + Math.sin(v * 2) * 1.4) * 0.035;
      const speckle = (((Math.sin(x * 41.3 + y * 117.7) * 19573.13) % 1) + 1) % 1;
      const base = 0.94 + wave + streak + (speckle - 0.5) * 0.08;
      const idx = (y * 512 + x) * 4;
      sgImg.data[idx] = Math.min(255, Math.max(0, Math.round(base * 255)));
      sgImg.data[idx + 1] = Math.min(255, Math.max(0, Math.round(base * 248)));
      sgImg.data[idx + 2] = Math.min(255, Math.max(0, Math.round(base * 238)));
      sgImg.data[idx + 3] = 255;
    }
  }
  sgCtx.putImageData(sgImg, 0, 0);
  const sandGrain = setupRepeat(new THREE.CanvasTexture(sgC), 52, 52);
  sandGrain.colorSpace = THREE.SRGBColorSpace;

  // 3. Stratified sandstone rock bump map
  const [rbC, rbCtx] = makeCanvas(256, 256);
  const rbImg = rbCtx.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const u = (x / 256) * Math.PI * 2;
      const v = (y / 256) * Math.PI * 2;
      const strata = Math.sin(v * 10 + Math.sin(u * 3) * 0.9) * 0.45 + 0.5;
      const crack = Math.pow(Math.abs(Math.sin(u * 6 + v * 2 + Math.sin(v * 5) * 0.6)), 0.35);
      const grit = Math.abs((Math.sin(x * 19.3 + y * 53.7) * 14923.5) % 1);
      const val = Math.min(255, Math.max(0, (strata * 0.55 + crack * 0.3 + grit * 0.15) * 255));
      const idx = (y * 256 + x) * 4;
      rbImg.data[idx] = val;
      rbImg.data[idx + 1] = val;
      rbImg.data[idx + 2] = val;
      rbImg.data[idx + 3] = 255;
    }
  }
  rbCtx.putImageData(rbImg, 0, 0);
  const rockBump = setupRepeat(new THREE.CanvasTexture(rbC), 2, 2);

  // 4. Oasis water ripple bump map
  const [wbC, wbCtx] = makeCanvas(256, 256);
  const wbImg = wbCtx.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const u = (x / 256) * Math.PI * 2;
      const v = (y / 256) * Math.PI * 2;
      const w1 = Math.sin(u * 6 + Math.cos(v * 4)) * 0.5 + 0.5;
      const w2 = Math.cos(v * 8 - Math.sin(u * 5)) * 0.5 + 0.5;
      const w3 = Math.sin((u + v) * 10) * 0.5 + 0.5;
      const val = Math.round((w1 * 0.4 + w2 * 0.4 + w3 * 0.2) * 255);
      const idx = (y * 256 + x) * 4;
      wbImg.data[idx] = val;
      wbImg.data[idx + 1] = val;
      wbImg.data[idx + 2] = val;
      wbImg.data[idx + 3] = 255;
    }
  }
  wbCtx.putImageData(wbImg, 0, 0);
  const waterBump = setupRepeat(new THREE.CanvasTexture(wbC), 4, 4);

  // 5. Soft sunlit radial dust puff sprite
  const [dC, dCtx] = makeCanvas(128, 128);
  const grad = dCtx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0.0, 'rgba(255, 224, 176, 0.92)');
  grad.addColorStop(0.32, 'rgba(232, 176, 118, 0.65)');
  grad.addColorStop(0.68, 'rgba(198, 134, 80, 0.24)');
  grad.addColorStop(1.0, 'rgba(180, 118, 68, 0.0)');
  dCtx.fillStyle = grad;
  dCtx.fillRect(0, 0, 128, 128);
  // Add soft internal billowing puffs
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const px = 64 + Math.cos(a) * 18;
    const py = 64 + Math.sin(a) * 14;
    const g2 = dCtx.createRadialGradient(px, py, 2, px, py, 28);
    g2.addColorStop(0, 'rgba(255, 232, 192, 0.35)');
    g2.addColorStop(1, 'rgba(220, 160, 100, 0)');
    dCtx.fillStyle = g2;
    dCtx.fillRect(0, 0, 128, 128);
  }
  const dustSprite = new THREE.CanvasTexture(dC);
  dustSprite.colorSpace = THREE.SRGBColorSpace;

  // 6. Knobby sand tire track imprint decal
  const [ttC, ttCtx] = makeCanvas(64, 128);
  ttCtx.clearRect(0, 0, 64, 128);
  ttCtx.fillStyle = 'rgba(105, 58, 28, 0.42)';
  ttCtx.fillRect(8, 0, 48, 128);
  ttCtx.fillStyle = 'rgba(72, 36, 16, 0.72)';
  for (let y = 0; y < 128; y += 20) {
    ttCtx.fillRect(6, y + 2, 18, 9);
    ttCtx.fillRect(40, y + 10, 18, 9);
    ttCtx.fillRect(24, y + 6, 16, 6);
  }
  const tireTrack = new THREE.CanvasTexture(ttC);
  tireTrack.colorSpace = THREE.SRGBColorSpace;

  // 7. Off-road deep rubber tire tread bump map
  const [trC, trCtx] = makeCanvas(256, 128);
  trCtx.fillStyle = '#303030';
  trCtx.fillRect(0, 0, 256, 128);
  trCtx.fillStyle = '#f0f0f0';
  for (let x = 0; x < 256; x += 24) {
    trCtx.beginPath();
    trCtx.moveTo(x + 2, 6);
    trCtx.lineTo(x + 14, 6);
    trCtx.lineTo(x + 18, 56);
    trCtx.lineTo(x + 6, 56);
    trCtx.closePath();
    trCtx.fill();

    trCtx.beginPath();
    trCtx.moveTo(x + 10, 72);
    trCtx.lineTo(x + 22, 72);
    trCtx.lineTo(x + 18, 122);
    trCtx.lineTo(x + 6, 122);
    trCtx.closePath();
    trCtx.fill();
  }
  const treadBump = setupRepeat(new THREE.CanvasTexture(trC), 3, 1);

  // 8. Glowing holographic race gate chevron banner texture
  const [gcC, gcCtx] = makeCanvas(512, 64);
  gcCtx.fillStyle = 'rgba(14, 48, 92, 0.72)';
  gcCtx.fillRect(0, 0, 512, 64);
  gcCtx.strokeStyle = '#7dd3fc';
  gcCtx.lineWidth = 6;
  for (let x = -32; x < 544; x += 48) {
    gcCtx.beginPath();
    gcCtx.moveTo(x, 12);
    gcCtx.lineTo(x + 22, 32);
    gcCtx.lineTo(x, 52);
    gcCtx.stroke();
  }
  gcCtx.fillStyle = 'rgba(186, 230, 253, 0.85)';
  gcCtx.fillRect(0, 0, 512, 5);
  gcCtx.fillRect(0, 59, 512, 5);
  const gateChevron = setupRepeat(new THREE.CanvasTexture(gcC), 1, 1);
  gateChevron.colorSpace = THREE.SRGBColorSpace;

  return {
    sandBump,
    sandGrain,
    rockBump,
    waterBump,
    dustSprite,
    tireTrack,
    treadBump,
    gateChevron,
    dispose() {
      sandBump.dispose();
      sandGrain.dispose();
      rockBump.dispose();
      waterBump.dispose();
      dustSprite.dispose();
      tireTrack.dispose();
      treadBump.dispose();
      gateChevron.dispose();
    },
  };
}
