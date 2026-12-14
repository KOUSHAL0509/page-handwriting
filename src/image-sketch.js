import { createRng, smoothNoise1D } from './prng.js';

/**
 * Loads a File or Blob image into an HTMLImageElement + thumbnail data URL.
 */
export function loadImageFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        resolve({
          name: file.name || 'diagram-image.png',
          img,
          width: img.naturalWidth || img.width,
          height: img.naturalHeight || img.height,
          previewUrl: dataUrl,
        });
      };
      img.onerror = () => reject(new Error('Unsupported or corrupted image file.'));
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

function hexToRgb(hex) {
  const clean = (hex || '#1e3162').replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const n = parseInt(full, 16);
  return {
    r: (n >> 16) & 255,
    g: (n >> 8) & 255,
    b: n & 255,
  };
}

/**
 * Computes target dimensions on the handwritten page while keeping aspect ratio.
 */
export function computeImageDiagramSize(imgEntry, availWidth, maxPageHeight) {
  const srcW = Math.max(1, imgEntry.width || imgEntry.img.width);
  const srcH = Math.max(1, imgEntry.height || imgEntry.img.height);
  const ratio = srcH / srcW;

  const maxW = Math.min(availWidth * 0.88, 860);
  const maxH = Math.min(maxPageHeight * 0.54, 720);

  let targetW = Math.min(maxW, Math.max(380, srcW));
  let targetH = Math.round(targetW * ratio);

  if (targetH > maxH) {
    targetH = Math.round(maxH);
    targetW = Math.round(targetH / ratio);
  }
  if (targetW > maxW) {
    targetW = Math.round(maxW);
    targetH = Math.round(targetW * ratio);
  }

  return {
    width: Math.max(160, Math.round(targetW)),
    height: Math.max(110, Math.round(targetH)),
  };
}

/**
 * Converts an arbitrary uploaded picture (flowchart screenshot, textbook diagram,
 * whiteboard photo, or sketch) into transparent-background ballpoint pen ink
 * with subtle human hand wobble.
 */
export function renderImageAsHandSketch(
  img,
  targetW,
  targetH,
  ink,
  messiness = 0.48,
  mode = 'outline',
  seed = 101
) {
  const w = Math.max(64, Math.round(targetW));
  const h = Math.max(64, Math.round(targetH));

  // Draw source image into offscreen canvas
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = w;
  srcCanvas.height = h;
  const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
  srcCtx.fillStyle = '#ffffff';
  srcCtx.fillRect(0, 0, w, h);
  srcCtx.drawImage(img, 0, 0, w, h);

  const srcData = srcCtx.getImageData(0, 0, w, h).data;
  const nPixels = w * h;
  const lum = new Float32Array(nPixels);

  let borderSum = 0;
  let borderCount = 0;
  const borderBand = Math.max(4, Math.floor(Math.min(w, h) * 0.06));

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const p = idx * 4;
      const l = 0.299 * srcData[p] + 0.587 * srcData[p + 1] + 0.114 * srcData[p + 2];
      lum[idx] = l;
      if (x < borderBand || x >= w - borderBand || y < borderBand || y >= h - borderBand) {
        borderSum += l;
        borderCount++;
      }
    }
  }

  // Auto-handle dark-mode screenshots (light lines on dark background)
  const borderMean = borderCount > 0 ? borderSum / borderCount : 255;
  if (borderMean < 115) {
    for (let i = 0; i < nPixels; i++) {
      lum[i] = 255 - lum[i];
    }
  }

  // Build integral image (summed-area table) for fast local background mean
  const stride = w + 1;
  const sat = new Float64Array((w + 1) * (h + 1));
  for (let y = 1; y <= h; y++) {
    let rowSum = 0;
    const rowOff = y * stride;
    const prevOff = (y - 1) * stride;
    const lumOff = (y - 1) * w;
    for (let x = 1; x <= w; x++) {
      rowSum += lum[lumOff + (x - 1)];
      sat[rowOff + x] = sat[prevOff + x] + rowSum;
    }
  }

  const radius = Math.max(12, Math.min(28, Math.round(Math.min(w, h) * 0.045)));
  const mask = new Float32Array(nPixels);

  // Extract ink strokes using local adaptive contrast + Sobel edge detection
  for (let y = 1; y < h - 1; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(h - 1, y + radius);
    const boxH = y1 - y0 + 1;

    for (let x = 1; x < w - 1; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(w - 1, x + radius);
      const area = (x1 - x0 + 1) * boxH;

      const localSum =
        sat[(y1 + 1) * stride + (x1 + 1)] -
        sat[y0 * stride + (x1 + 1)] -
        sat[(y1 + 1) * stride + x0] +
        sat[y0 * stride + x0];
      const localMean = localSum / area;

      const idx = y * w + x;
      const center = lum[idx];

      // Local darkness relative to surrounding paper
      const darkness = localMean - center;

      // Sobel edge magnitude (captures borders of colored boxes cleanly!)
      const tl = lum[(y - 1) * w + (x - 1)];
      const tc = lum[(y - 1) * w + x];
      const tr = lum[(y - 1) * w + (x + 1)];
      const ml = lum[y * w + (x - 1)];
      const mr = lum[y * w + (x + 1)];
      const bl = lum[(y + 1) * w + (x - 1)];
      const bc = lum[(y + 1) * w + x];
      const br = lum[(y + 1) * w + (x + 1)];

      const gx = -tl - 2 * ml - bl + tr + 2 * mr + br;
      const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
      const edge = Math.hypot(gx, gy) * 0.25;

      let strength = 0;
      if (mode === 'trace') {
        // Ink Trace: preserves darker fills + fine details + edges
        const strokeSig = darkness > 11 ? Math.min(1, (darkness - 11) / 36) : 0;
        const edgeSig = edge > 18 ? Math.min(1, (edge - 18) / 48) : 0;
        strength = Math.max(strokeSig, edgeSig * 0.9);
      } else {
        // Outline Sketch (default): turns solid filled shapes into hollow pen outlines
        // while preserving thin dark strokes and labels cleanly
        const edgeSig = edge > 16 ? Math.min(1, (edge - 16) / 42) : 0;
        const thinStroke = darkness > 18 && localMean > 75 ? Math.min(1, (darkness - 18) / 38) : 0;
        strength = Math.max(edgeSig, thinStroke * 0.92);
      }

      mask[idx] = strength;
    }
  }

  // Auto-trim outer blank margins so pasted screenshots sit cleanly on the page
  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  let activeCount = 0;

  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      if (mask[y * w + x] > 0.18) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        activeCount++;
      }
    }
  }

  if (activeCount < 20) {
    minX = 0;
    minY = 0;
    maxX = w - 1;
    maxY = h - 1;
  } else {
    const pad = 8;
    minX = Math.max(0, minX - pad);
    minY = Math.max(0, minY - pad);
    maxX = Math.min(w - 1, maxX + pad);
    maxY = Math.min(h - 1, maxY + pad);
  }

  const outW = Math.max(32, maxX - minX + 1);
  const outH = Math.max(32, maxY - minY + 1);

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = outCanvas.getContext('2d');
  const outImg = outCtx.createImageData(outW, outH);
  const outData = outImg.data;

  const { r: inkR, g: inkG, b: inkB } = hexToRgb(ink.hex);
  const rng = createRng(seed ^ 0x72c1);
  const wobbleAmp = 0.55 + messiness * 1.15;

  // Render ink mask with subtle hand-sketch tremor & ballpoint ink grain
  for (let oy = 0; oy < outH; oy++) {
    const syBase = minY + oy;
    const rowWave = smoothNoise1D(oy * 0.065, seed + 17) * wobbleAmp;

    for (let ox = 0; ox < outW; ox++) {
      const sxBase = minX + ox;
      const colWave = smoothNoise1D(ox * 0.065, seed + 89) * wobbleAmp;

      const sx = Math.max(0, Math.min(w - 1, Math.round(sxBase + rowWave)));
      const sy = Math.max(0, Math.min(h - 1, Math.round(syBase + colWave)));

      const val = mask[sy * w + sx];
      if (val <= 0.08) continue;

      const grain = 0.84 + rng() * 0.16;
      const alpha = Math.min(255, Math.round(val * ink.alphaBase * grain * 255));
      const p = (oy * outW + ox) * 4;
      outData[p] = inkR;
      outData[p + 1] = inkG;
      outData[p + 2] = inkB;
      outData[p + 3] = alpha;
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  return outCanvas;
}
