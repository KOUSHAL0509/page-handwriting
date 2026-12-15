/**
 * Dedicated Image-to-Text Analyzer & OCR Module.
 * Provides adaptive photo preprocessing, Tesseract.js OCR recognition,
 * line/structure reconstruction, confidence diagnostics, and visual overlays.
 */

let tesseractWorkerPromise = null;

export async function getOcrWorker(onProgress = null) {
  if (!tesseractWorkerPromise) {
    tesseractWorkerPromise = (async () => {
      const mod = await import('../assets/vendor/tesseract.esm.min.js');
      const Tesseract = mod.default || mod;
      const worker = await Tesseract.createWorker('eng', 1, {
        logger: (info) => {
          if (onProgress && info?.status) {
            const pct = typeof info.progress === 'number' ? ` (${Math.round(info.progress * 100)}%)` : '';
            onProgress(`OCR: ${info.status}${pct}`);
          }
        },
      });
      return worker;
    })().catch((err) => {
      tesseractWorkerPromise = null;
      throw err;
    });
  }
  return tesseractWorkerPromise;
}

export function sourceToCanvas(imageOrCanvas) {
  if (imageOrCanvas instanceof HTMLCanvasElement) {
    return imageOrCanvas;
  }
  const w = imageOrCanvas.naturalWidth || imageOrCanvas.width;
  const h = imageOrCanvas.naturalHeight || imageOrCanvas.height;
  const c = document.createElement('canvas');
  c.width = Math.max(1, w);
  c.height = Math.max(1, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(imageOrCanvas, 0, 0, c.width, c.height);
  return c;
}

/**
 * Normalizes lighting, optional upscaling for crisp small text, and builds both:
 * - binary foreground mask `bin` (for diagram & layout segmentation)
 * - enhanced grayscale `ocrCanvas` (for high-accuracy Tesseract OCR)
 */
export function preprocessForOcr(sourceCanvas, options = {}) {
  const {
    maxWorkWidth = 1150,
    minWorkWidthForOcr = 850,
    preset = 'auto', // 'auto' | 'photo' | 'screenshot' | 'high-contrast'
  } = options;

  const origW = sourceCanvas.width;
  const origH = sourceCanvas.height;

  let targetW = origW;
  if (origW > maxWorkWidth) {
    targetW = maxWorkWidth;
  } else if (origW < minWorkWidthForOcr && origW >= 180) {
    targetW = Math.min(maxWorkWidth, Math.round(origW * Math.min(2, minWorkWidthForOcr / origW)));
  }

  const scale = targetW / Math.max(1, origW);
  const w = Math.max(32, Math.round(origW * scale));
  const h = Math.max(32, Math.round(origH * scale));

  const workCanvas = document.createElement('canvas');
  workCanvas.width = w;
  workCanvas.height = h;
  const wCtx = workCanvas.getContext('2d', { willReadFrequently: true });
  wCtx.fillStyle = '#ffffff';
  wCtx.fillRect(0, 0, w, h);
  wCtx.drawImage(sourceCanvas, 0, 0, w, h);

  const imgData = wCtx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const nPixels = w * h;
  const lum = new Float32Array(nPixels);

  let borderSum = 0;
  let borderCount = 0;
  const band = Math.max(4, Math.floor(Math.min(w, h) * 0.05));

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const p = idx * 4;
      const l = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
      lum[idx] = l;
      if (x < band || x >= w - band || y < band || y >= h - band) {
        borderSum += l;
        borderCount++;
      }
    }
  }

  const isDarkTheme = borderCount > 0 && borderSum / borderCount < 115;
  if (isDarkTheme) {
    for (let i = 0; i < nPixels; i++) {
      lum[i] = 255 - lum[i];
    }
  }

  // Summed-area table for O(1) local background mean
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

  const radius =
    preset === 'photo'
      ? Math.max(16, Math.min(34, Math.round(Math.min(w, h) * 0.04)))
      : Math.max(12, Math.min(26, Math.round(Math.min(w, h) * 0.03)));

  const bin = new Uint8Array(nPixels);
  const ocrCanvas = document.createElement('canvas');
  ocrCanvas.width = w;
  ocrCanvas.height = h;
  const ocrCtx = ocrCanvas.getContext('2d');
  const ocrImg = ocrCtx.createImageData(w, h);
  const ocrData = ocrImg.data;

  const darkThresh = preset === 'high-contrast' ? 12 : preset === 'screenshot' ? 18 : 15;
  const gain = preset === 'high-contrast' ? 6.2 : preset === 'photo' ? 5.2 : 4.6;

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
      const darkness = localMean - center;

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

      const isForeground = (darkness > darkThresh && localMean > 72) || edge > 24;
      bin[idx] = isForeground ? 1 : 0;

      let enhanced;
      if (preset === 'screenshot' && !isDarkTheme) {
        enhanced = center < 235 ? Math.max(0, Math.round(center * 0.92)) : 255;
      } else {
        enhanced = darkness > 6 ? Math.max(0, Math.round(255 - darkness * gain)) : 255;
      }

      const p = idx * 4;
      ocrData[p] = enhanced;
      ocrData[p + 1] = enhanced;
      ocrData[p + 2] = enhanced;
      ocrData[p + 3] = 255;
    }
  }

  ocrCtx.putImageData(ocrImg, 0, 0);
  return { bin, w, h, scale, isDarkTheme, ocrCanvas };
}

export async function runOcrRecognition(ocrCanvas, onProgress = null) {
  const worker = await getOcrWorker(onProgress);
  if (onProgress) onProgress('Recognizing text...');
  const result = await worker.recognize(ocrCanvas);
  return result?.data || { text: '', lines: [], words: [], confidence: 0 };
}

/**
 * Cleans common OCR artifacts from student notes (circled-star bullets read as
 * @ / © / ® / o, trailing stray underscores, and classifies headings/bullets).
 */
export function cleanAndClassifyOcrLine(rawText, lineHeight, medianLineHeight, lineIndex) {
  let text = (rawText || '').replace(/\s+/g, ' ').trim();
  if (!text || !/[a-zA-Z0-9]/.test(text)) return null;

  // Normalize OCR bullet glyphs ("© ", "® ", "@ ", "(*) ", "• ", "o ")
  let kind = 'paragraph';
  const bulletMatch = text.match(/^(?:\(\*\)|[@©®•◦○▪▫■□*]|\(\+\)|[oO]\s+(?=[A-Z]))\s*(.+)$/);
  if (bulletMatch && bulletMatch[1].length >= 2) {
    text = `(*) ${bulletMatch[1].trim()}`;
    kind = 'bullet';
  } else if (/^[-–—]\s+(.+)$/.test(text)) {
    kind = 'bullet';
  } else if (/^(#{1,3})\s+/.test(text) || /^.{3,68}:-$/.test(text)) {
    kind = 'heading';
  } else if (
    lineIndex <= 1 &&
    /^(Unit|Chapter|Module|Part)\s+[IVX0-9]+/i.test(text)
  ) {
    kind = 'heading';
  } else if (
    medianLineHeight > 0 &&
    lineHeight >= medianLineHeight * 1.24 &&
    text.split(/\s+/).length <= 8 &&
    !/[.!?]$/.test(text)
  ) {
    text = `# ${text}`;
    kind = 'heading';
  }

  // Clean stray OCR trailing pipe/underscore marks
  text = text.replace(/\s+[|_]{1,2}$/, '').trim();
  return { text, kind };
}

/**
 * Draws visual bounding boxes over a copy of sourceCanvas for inspection:
 * - Green/amber boxes for recognized OCR text lines
 * - Cobalt-blue dashed boxes for detected diagram regions
 */
export function buildAnnotatedAnalysisCanvas(sourceCanvas, workScale, textLines = [], diagramBoxes = []) {
  const out = document.createElement('canvas');
  out.width = sourceCanvas.width;
  out.height = sourceCanvas.height;
  const ctx = out.getContext('2d');
  ctx.drawImage(sourceCanvas, 0, 0);

  const inv = 1 / Math.max(0.01, workScale);

  // Draw OCR line boxes
  for (const ln of textLines) {
    if (!ln.bbox) continue;
    const x = ln.bbox.x0 * inv;
    const y = ln.bbox.y0 * inv;
    const w = (ln.bbox.x1 - ln.bbox.x0) * inv;
    const h = (ln.bbox.y1 - ln.bbox.y0) * inv;
    const lowConf = typeof ln.confidence === 'number' && ln.confidence < 60;

    ctx.save();
    ctx.strokeStyle = lowConf ? 'rgba(217, 119, 6, 0.85)' : 'rgba(22, 163, 74, 0.78)';
    ctx.fillStyle = lowConf ? 'rgba(217, 119, 6, 0.1)' : 'rgba(22, 163, 74, 0.08)';
    ctx.lineWidth = Math.max(1.5, out.width * 0.002);
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x, y, w, h);
    ctx.restore();
  }

  // Draw detected diagram boxes
  diagramBoxes.forEach((db, idx) => {
    const x = db.x0 * inv;
    const y = db.y0 * inv;
    const w = (db.x1 - db.x0) * inv;
    const h = (db.y1 - db.y0) * inv;

    ctx.save();
    ctx.strokeStyle = 'rgba(34, 70, 166, 0.92)';
    ctx.fillStyle = 'rgba(34, 70, 166, 0.09)';
    ctx.lineWidth = Math.max(2.5, out.width * 0.003);
    ctx.setLineDash([8, 5]);
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x, y, w, h);

    // Label pill
    ctx.setLineDash([]);
    const label = `Diagram ${idx + 1}`;
    const fontSize = Math.max(13, Math.round(out.width * 0.016));
    ctx.font = `600 ${fontSize}px system-ui, sans-serif`;
    const tw = ctx.measureText(label).width;
    ctx.fillStyle = '#2246a6';
    ctx.fillRect(x, Math.max(0, y - fontSize - 8), tw + 14, fontSize + 8);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label, x + 7, Math.max(fontSize, y - 5));
    ctx.restore();
  });

  return out;
}

/**
 * High-level standalone Image-to-Text Analyzer.
 * Returns structured text, line confidence diagnostics, and preprocessed previews.
 */
export async function analyzeImageText(imageOrCanvas, options = {}) {
  const startedAt = performance.now();
  const sourceCanvas = sourceToCanvas(imageOrCanvas);
  const { bin, w, h, scale, isDarkTheme, ocrCanvas } = preprocessForOcr(sourceCanvas, {
    preset: options.preset || 'auto',
  });

  const data = await runOcrRecognition(ocrCanvas, options.onProgress || null);
  const rawLines = data.lines || [];

  const heights = rawLines
    .map((l) => (l.bbox ? l.bbox.y1 - l.bbox.y0 : 0))
    .filter((v) => v > 6)
    .sort((a, b) => a - b);
  const medianH = heights.length ? heights[Math.floor(heights.length / 2)] : 18;

  const lines = [];
  const structuredParts = [];
  let confSum = 0;
  let confCount = 0;
  let detectedHeadings = 0;
  let detectedBullets = 0;

  for (let i = 0; i < rawLines.length; i++) {
    const ln = rawLines[i];
    const bbox = ln.bbox || { x0: 0, y0: 0, x1: 0, y1: 0 };
    const lh = Math.max(10, bbox.y1 - bbox.y0);
    const cleaned = cleanAndClassifyOcrLine(ln.text, lh, medianH, i);
    if (!cleaned) continue;

    if (typeof ln.confidence === 'number') {
      confSum += ln.confidence;
      confCount++;
    }
    if (cleaned.kind === 'heading') detectedHeadings++;
    if (cleaned.kind === 'bullet') detectedBullets++;

    if (lines.length > 0) {
      const prev = lines[lines.length - 1];
      if (bbox.y0 - prev.bbox.y1 > lh * 1.35) {
        structuredParts.push('');
      }
    }

    lines.push({
      text: cleaned.text,
      rawText: (ln.text || '').trim(),
      kind: cleaned.kind,
      confidence: Math.round(ln.confidence ?? 0),
      bbox,
    });
    structuredParts.push(cleaned.text);
  }

  const structuredText = structuredParts.join('\n').trim();
  const wordCount = structuredText ? structuredText.split(/\s+/).filter(Boolean).length : 0;

  return {
    rawText: (data.text || '').trim(),
    structuredText,
    lines,
    bin,
    w,
    h,
    scale,
    isDarkTheme,
    sourceCanvas,
    ocrCanvas,
    stats: {
      wordCount,
      lineCount: lines.length,
      meanConfidence: confCount > 0 ? Math.round(confSum / confCount) : Math.round(data.confidence ?? 0),
      detectedHeadings,
      detectedBullets,
      imageWidth: sourceCanvas.width,
      imageHeight: sourceCanvas.height,
      processingMs: Math.round(performance.now() - startedAt),
    },
  };
}
