import * as THREE from 'three';

export interface DesertTextures {
  sandNormal: THREE.CanvasTexture;
  sandGrain: THREE.CanvasTexture;
  rockNormal: THREE.CanvasTexture;
  waterNormal: THREE.CanvasTexture;
  dustSprite: THREE.CanvasTexture;
  tireTrack: THREE.CanvasTexture;
  treadBump: THREE.CanvasTexture;
  gateChevron: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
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

/** Converts a tileable grayscale height buffer [0..1] into a crisp RGB tangent-space normal map. */
function heightToNormalTexture(heights: Float32Array, size: number, strength: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const at = (x: number, y: number) => heights[((y + size) % size) * size + ((x + size) % size)];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Sobel gradient for smooth tileable normals
      const tl = at(x - 1, y - 1);
      const t = at(x, y - 1);
      const tr = at(x + 1, y - 1);
      const l = at(x - 1, y);
      const r = at(x + 1, y);
      const bl = at(x - 1, y + 1);
      const b = at(x, y + 1);
      const br = at(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const idx = (y * size + x) * 4;
      img.data[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      img.data[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      img.data[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(c);
}

export function createDesertTextures(): DesertTextures {
  // 1. Real tangent-space Sand Ripple Normal Map (512x512 tileable)
  const sSize = 512;
  const sH = new Float32Array(sSize * sSize);
  for (let y = 0; y < sSize; y++) {
    const v = (y / sSize) * Math.PI * 2;
    for (let x = 0; x < sSize; x++) {
      const u = (x / sSize) * Math.PI * 2;
      const warp = Math.sin(u * 2 + Math.cos(v * 3)) * 0.65 + Math.cos(u * 3 - v * 2) * 0.3;
      const primary = Math.sin(v * 16 + warp * 2.4) * 0.5 + 0.5;
      const sharp = Math.pow(primary, 0.72); // crisp wind-sculpted dune crests!
      const secondary = Math.sin(v * 32 + u * 4 + warp * 1.1) * 0.5 + 0.5;
      const grain = Math.abs((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1);
      sH[y * sSize + x] = sharp * 0.65 + secondary * 0.22 + grain * 0.13;
    }
  }
  const sandNormal = setupRepeat(heightToNormalTexture(sH, sSize, 2.3), 56, 56);

  // 2. Subtle sand albedo variation map (multiplies vertex biome colors)
  const [sgC, sgCtx] = makeCanvas(512, 512);
  const sgImg = sgCtx.createImageData(512, 512);
  for (let y = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++) {
      const h = sH[y * 512 + x];
      const speckle = Math.abs((Math.sin(x * 41.3 + y * 117.7) * 19573.13) % 1);
      const base = 0.87 + h * 0.15 + (speckle - 0.5) * 0.08;
      const idx = (y * 512 + x) * 4;
      sgImg.data[idx] = Math.min(255, Math.max(0, Math.round(base * 255)));
      sgImg.data[idx + 1] = Math.min(255, Math.max(0, Math.round(base * 246)));
      sgImg.data[idx + 2] = Math.min(255, Math.max(0, Math.round(base * 232)));
      sgImg.data[idx + 3] = 255;
    }
  }
  sgCtx.putImageData(sgImg, 0, 0);
  const sandGrain = setupRepeat(new THREE.CanvasTexture(sgC), 56, 56);
  sandGrain.colorSpace = THREE.SRGBColorSpace;

  // 3. Stratified Sandstone Rock Normal Map (256x256 tileable)
  const rSize = 256;
  const rH = new Float32Array(rSize * rSize);
  for (let y = 0; y < rSize; y++) {
    const v = (y / rSize) * Math.PI * 2;
    for (let x = 0; x < rSize; x++) {
      const u = (x / rSize) * Math.PI * 2;
      const strata = Math.sin(v * 11 + Math.sin(u * 3) * 0.85) * 0.5 + 0.5;
      const strata2 = Math.sin(v * 23 - Math.cos(u * 4) * 0.5) * 0.5 + 0.5;
      const crack = Math.pow(Math.abs(Math.sin(u * 5 + v * 2 + Math.sin(v * 4) * 0.8)), 0.45);
      const grit = Math.abs((Math.sin(x * 19.3 + y * 53.7) * 14923.5) % 1);
      rH[y * rSize + x] = strata * 0.46 + strata2 * 0.22 + crack * 0.22 + grit * 0.1;
    }
  }
  const rockNormal = setupRepeat(heightToNormalTexture(rH, rSize, 2.8), 2, 2);

  // 4. Oasis Water Ripple Normal Map (256x256 tileable)
  const wSize = 256;
  const wH = new Float32Array(wSize * wSize);
  for (let y = 0; y < wSize; y++) {
    const v = (y / wSize) * Math.PI * 2;
    for (let x = 0; x < wSize; x++) {
      const u = (x / wSize) * Math.PI * 2;
      wH[y * wSize + x] =
        (Math.sin(u * 5 + Math.cos(v * 4)) * 0.35 +
          Math.cos(v * 7 - Math.sin(u * 6)) * 0.35 +
          Math.sin((u + v) * 11) * 0.3) * 0.5 + 0.5;
    }
  }
  const waterNormal = setupRepeat(heightToNormalTexture(wH, wSize, 1.5), 5, 5);

  // 5. Soft billowing sunlit dust puff sprite
  const [dC, dCtx] = makeCanvas(128, 128);
  const grad = dCtx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0.0, 'rgba(255, 228, 182, 0.94)');
  grad.addColorStop(0.32, 'rgba(232, 174, 114, 0.66)');
  grad.addColorStop(0.68, 'rgba(196, 132, 78, 0.24)');
  grad.addColorStop(1.0, 'rgba(180, 118, 68, 0.0)');
  dCtx.fillStyle = grad;
  dCtx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const g2 = dCtx.createRadialGradient(64 + Math.cos(a) * 18, 64 + Math.sin(a) * 14, 2, 64 + Math.cos(a) * 18, 64 + Math.sin(a) * 14, 28);
    g2.addColorStop(0, 'rgba(255, 236, 198, 0.36)');
    g2.addColorStop(1, 'rgba(220, 160, 100, 0)');
    dCtx.fillStyle = g2;
    dCtx.fillRect(0, 0, 128, 128);
  }
  const dustSprite = new THREE.CanvasTexture(dC);
  dustSprite.colorSpace = THREE.SRGBColorSpace;

  // 6. Knobby sand tire track decal
  const [ttC, ttCtx] = makeCanvas(64, 128);
  ttCtx.clearRect(0, 0, 64, 128);
  ttCtx.fillStyle = 'rgba(96, 52, 24, 0.45)';
  ttCtx.fillRect(8, 0, 48, 128);
  ttCtx.fillStyle = 'rgba(66, 32, 12, 0.78)';
  for (let y = 0; y < 128; y += 20) {
    ttCtx.fillRect(5, y + 2, 19, 9);
    ttCtx.fillRect(40, y + 10, 19, 9);
    ttCtx.fillRect(24, y + 6, 16, 6);
  }
  const tireTrack = new THREE.CanvasTexture(ttC);
  tireTrack.colorSpace = THREE.SRGBColorSpace;

  // 7. Off-road tire tread bump map
  const [trC, trCtx] = makeCanvas(256, 128);
  trCtx.fillStyle = '#282828';
  trCtx.fillRect(0, 0, 256, 128);
  trCtx.fillStyle = '#f5f5f5';
  for (let x = 0; x < 256; x += 24) {
    trCtx.beginPath();
    trCtx.moveTo(x + 2, 4); trCtx.lineTo(x + 14, 4); trCtx.lineTo(x + 19, 58); trCtx.lineTo(x + 7, 58);
    trCtx.closePath(); trCtx.fill();
    trCtx.beginPath();
    trCtx.moveTo(x + 10, 70); trCtx.lineTo(x + 22, 70); trCtx.lineTo(x + 17, 124); trCtx.lineTo(x + 5, 124);
    trCtx.closePath(); trCtx.fill();
  }
  const treadBump = setupRepeat(new THREE.CanvasTexture(trC), 3, 1);

  // 8. Glowing neon holographic race gate chevron texture
  const [gcC, gcCtx] = makeCanvas(512, 64);
  gcCtx.fillStyle = 'rgba(14, 48, 92, 0.74)';
  gcCtx.fillRect(0, 0, 512, 64);
  gcCtx.strokeStyle = '#7dd3fc';
  gcCtx.lineWidth = 6;
  for (let x = -32; x < 544; x += 48) {
    gcCtx.beginPath();
    gcCtx.moveTo(x, 12); gcCtx.lineTo(x + 22, 32); gcCtx.lineTo(x, 52);
    gcCtx.stroke();
  }
  gcCtx.fillStyle = 'rgba(186, 230, 253, 0.9)';
  gcCtx.fillRect(0, 0, 512, 5);
  gcCtx.fillRect(0, 59, 512, 5);
  const gateChevron = setupRepeat(new THREE.CanvasTexture(gcC), 1, 1);
  gateChevron.colorSpace = THREE.SRGBColorSpace;

  // 9. Soft grounded contact-AO shadow blob beneath every vehicle chassis
  const [csC, csCtx] = makeCanvas(128, 256);
  csCtx.clearRect(0, 0, 128, 256);
  const cGrad = csCtx.createRadialGradient(64, 128, 12, 64, 128, 118);
  cGrad.addColorStop(0.0, 'rgba(30, 14, 6, 0.78)');
  cGrad.addColorStop(0.55, 'rgba(36, 16, 8, 0.42)');
  cGrad.addColorStop(1.0, 'rgba(36, 16, 8, 0.0)');
  csCtx.save();
  csCtx.translate(64, 128);
  csCtx.scale(0.58, 1.0);
  csCtx.translate(-64, -128);
  csCtx.fillStyle = cGrad;
  csCtx.fillRect(-64, 0, 256, 256);
  csCtx.restore();
  const contactShadow = new THREE.CanvasTexture(csC);

  return {
    sandNormal,
    sandGrain,
    rockNormal,
    waterNormal,
    dustSprite,
    tireTrack,
    treadBump,
    gateChevron,
    contactShadow,
    dispose() {
      sandNormal.dispose();
      sandGrain.dispose();
      rockNormal.dispose();
      waterNormal.dispose();
      dustSprite.dispose();
      tireTrack.dispose();
      treadBump.dispose();
      gateChevron.dispose();
      contactShadow.dispose();
    },
  };
}
