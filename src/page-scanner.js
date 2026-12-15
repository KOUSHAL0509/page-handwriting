/**
 * Scans photos, screenshots, and PDF pages to separate prose text (via OCR or
 * PDF text layers) from graphical diagram regions, returning ordered text +
 * cropped diagram canvases ready for hand-drawn ink conversion.
 */

let tesseractWorkerPromise = null;

async function getOcrWorker(onProgress = null) {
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

function sourceToCanvas(imageOrCanvas) {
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
 * Builds an adaptive foreground binary mask and a cleaned high-contrast grayscale
 * canvas for reliable OCR even on unevenly lit phone photos.
 */
function buildAdaptiveMaskAndOcrCanvas(sourceCanvas, maxWorkWidth = 1000) {
  const origW = sourceCanvas.width;
  const origH = sourceCanvas.height;
  const scale = origW > maxWorkWidth ? maxWorkWidth / origW : 1;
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

  // Invert if dark-mode screenshot
  if (borderCount > 0 && borderSum / borderCount < 115) {
    for (let i = 0; i < nPixels; i++) {
      lum[i] = 255 - lum[i];
    }
  }

  // Integral image for local background estimation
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

  const radius = Math.max(12, Math.min(26, Math.round(Math.min(w, h) * 0.03)));
  const bin = new Uint8Array(nPixels);

  const ocrCanvas = document.createElement('canvas');
  ocrCanvas.width = w;
  ocrCanvas.height = h;
  const ocrCtx = ocrCanvas.getContext('2d');
  const ocrImg = ocrCtx.createImageData(w, h);
  const ocrData = ocrImg.data;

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

      const isForeground = (darkness > 16 && localMean > 75) || edge > 24;
      bin[idx] = isForeground ? 1 : 0;

      // Clean white-paper / dark-ink contrast for OCR
      const enhanced = darkness > 6 ? Math.max(0, Math.round(255 - darkness * 4.5)) : 255;
      const p = idx * 4;
      ocrData[p] = enhanced;
      ocrData[p + 1] = enhanced;
      ocrData[p + 2] = enhanced;
      ocrData[p + 3] = 255;
    }
  }

  ocrCtx.putImageData(ocrImg, 0, 0);
  return { bin, w, h, scale, ocrCanvas };
}

function mergeOverlappingBoxes(boxes, padX = 28, padY = 20) {
  let list = boxes.map((b) => ({ ...b }));
  let changed = true;

  while (changed) {
    changed = false;
    const next = [];
    const used = new Uint8Array(list.length);

    for (let i = 0; i < list.length; i++) {
      if (used[i]) continue;
      let cur = { ...list[i] };
      used[i] = 1;

      let mergedAny = true;
      while (mergedAny) {
        mergedAny = false;
        for (let j = 0; j < list.length; j++) {
          if (used[j]) continue;
          const o = list[j];
          const overlapX = cur.x0 - padX <= o.x1 && cur.x1 + padX >= o.x0;
          const overlapY = cur.y0 - padY <= o.y1 && cur.y1 + padY >= o.y0;
          if (overlapX && overlapY) {
            cur.x0 = Math.min(cur.x0, o.x0);
            cur.y0 = Math.min(cur.y0, o.y0);
            cur.x1 = Math.max(cur.x1, o.x1);
            cur.y1 = Math.max(cur.y1, o.y1);
            used[j] = 1;
            mergedAny = true;
            changed = true;
          }
        }
      }
      next.push(cur);
    }
    list = next;
  }

  return list;
}

/**
 * Finds connected graphic diagram bounding boxes.
 * When textExclusionBoxes is supplied (PDF.js text runs), text is masked out first
 * and a 4x4 grid catches dashed arrows/shapes; otherwise pixel components isolate
 * non-text graphic shapes larger than individual characters.
 */
function findDiagramBoxes(bin, w, h, textExclusionBoxes = null) {
  if (textExclusionBoxes) {
    const cleanBin = new Uint8Array(bin);
    for (const tb of textExclusionBoxes) {
      const x0 = Math.max(0, Math.floor(tb.x0 - 3));
      const y0 = Math.max(0, Math.floor(tb.y0 - 3));
      const x1 = Math.min(w - 1, Math.ceil(tb.x1 + 3));
      const y1 = Math.min(h - 1, Math.ceil(tb.y1 + 3));
      for (let y = y0; y <= y1; y++) {
        cleanBin.fill(0, y * w + x0, y * w + x1 + 1);
      }
    }

    const cell = 4;
    const gw = Math.ceil(w / cell);
    const gh = Math.ceil(h / cell);
    const grid = new Uint8Array(gw * gh);
    for (let y = 0; y < h; y++) {
      const gy = (y / cell) | 0;
      for (let x = 0; x < w; x++) {
        if (cleanBin[y * w + x]) {
          const gx = (x / cell) | 0;
          grid[gy * gw + gx] = 1;
        }
      }
    }

    const visited = new Uint8Array(gw * gh);
    const stack = new Int32Array(gw * gh);
    const boxes = [];

    for (let start = 0; start < gw * gh; start++) {
      if (!grid[start] || visited[start]) continue;
      let sp = 0;
      stack[sp++] = start;
      visited[start] = 1;

      let minGx = gw;
      let maxGx = 0;
      let minGy = gh;
      let maxGy = 0;
      let count = 0;

      while (sp > 0) {
        const cur = stack[--sp];
        const gx = cur % gw;
        const gy = (cur / gw) | 0;
        if (gx < minGx) minGx = gx;
        if (gx > maxGx) maxGx = gx;
        if (gy < minGy) minGy = gy;
        if (gy > maxGy) maxGy = gy;
        count++;

        for (let dy = -2; dy <= 2; dy++) {
          const ny = gy + dy;
          if (ny < 0 || ny >= gh) continue;
          for (let dx = -2; dx <= 2; dx++) {
            const nx = gx + dx;
            if (nx < 0 || nx >= gw) continue;
            const ni = ny * gw + nx;
            if (grid[ni] && !visited[ni]) {
              visited[ni] = 1;
              stack[sp++] = ni;
            }
          }
        }
      }

      const bx0 = minGx * cell;
      const by0 = minGy * cell;
      const bx1 = Math.min(w - 1, (maxGx + 1) * cell);
      const by1 = Math.min(h - 1, (maxGy + 1) * cell);
      const bw = bx1 - bx0;
      const bh = by1 - by0;

      const isFlatRule = bh <= 14 && bw / Math.max(1, bh) > 7;
      if (!isFlatRule && bw >= 44 && bh >= 32 && count >= 12) {
        boxes.push({ x0: bx0, y0: by0, x1: bx1, y1: by1 });
      }
    }

    return mergeOverlappingBoxes(boxes, 32, 24).map((b) => ({
      x0: Math.max(0, b.x0 - 12),
      y0: Math.max(0, b.y0 - 10),
      x1: Math.min(w - 1, b.x1 + 12),
      y1: Math.min(h - 1, b.y1 + 10),
    }));
  }

  // Photo / Scanned page: pixel-level connected components detect graphic shapes
  // larger than individual text letters while ignoring thin horizontal underlines.
  const visited = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  const seedBoxes = [];

  for (let start = 0; start < w * h; start++) {
    if (!bin[start] || visited[start]) continue;
    let sp = 0;
    stack[sp++] = start;
    visited[start] = 1;

    let minX = w;
    let maxX = 0;
    let minY = h;
    let maxY = 0;
    let count = 0;

    while (sp > 0) {
      const cur = stack[--sp];
      const cx = cur % w;
      const cy = (cur / w) | 0;
      if (cx < minX) minX = cx;
      if (cx > maxX) maxX = cx;
      if (cy < minY) minY = cy;
      if (cy > maxY) maxY = cy;
      count++;

      for (let dy = -1; dy <= 1; dy++) {
        const ny = cy + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = cx + dx;
          if (nx < 0 || nx >= w) continue;
          const ni = ny * w + nx;
          if (bin[ni] && !visited[ni]) {
            visited[ni] = 1;
            stack[sp++] = ni;
          }
        }
      }
    }

    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    const isFlatUnderline = bh <= 16 && bw / Math.max(1, bh) > 6.5;
    const isGraphicShape = bh >= 50 || (bw >= 105 && bh >= 34);

    // Exclude giant full-page border frames covering > 88% of both width and height
    const isPageBorder = bw > w * 0.88 && bh > h * 0.88;

    if (!isFlatUnderline && !isPageBorder && isGraphicShape && count >= 75) {
      seedBoxes.push({ x0: minX, y0: minY, x1: maxX, y1: maxY });
    }
  }

  return mergeOverlappingBoxes(seedBoxes, 44, 30).map((b) => ({
    x0: Math.max(0, b.x0 - 18),
    y0: Math.max(0, b.y0 - 14),
    x1: Math.min(w - 1, b.x1 + 18),
    y1: Math.min(h - 1, b.y1 + 14),
  }));
}

function pointInsideBox(x, y, box, pad = 6) {
  return x >= box.x0 - pad && x <= box.x1 + pad && y >= box.y0 - pad && y <= box.y1 + pad;
}

function cropOriginalRegion(sourceCanvas, boxInWork, workScale) {
  const sx = Math.max(0, Math.floor(boxInWork.x0 / workScale));
  const sy = Math.max(0, Math.floor(boxInWork.y0 / workScale));
  const ex = Math.min(sourceCanvas.width, Math.ceil(boxInWork.x1 / workScale));
  const ey = Math.min(sourceCanvas.height, Math.ceil(boxInWork.y1 / workScale));
  const cw = Math.max(16, ex - sx);
  const ch = Math.max(16, ey - sy);

  const crop = document.createElement('canvas');
  crop.width = cw;
  crop.height = ch;
  const ctx = crop.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, cw, ch);
  ctx.drawImage(sourceCanvas, sx, sy, cw, ch, 0, 0, cw, ch);

  return {
    canvas: crop,
    width: cw,
    height: ch,
    previewUrl: crop.toDataURL('image/png'),
  };
}

/**
 * Runs OCR + graphic segmentation on a photo/screenshot/scanned page.
 * Returns { blocks: Array<{ y, type: 'text'|'diagram', text?, diagram? }> }.
 */
export async function scanPhotoWithOcrAndDiagrams(imageOrCanvas, onProgress = null) {
  const sourceCanvas = sourceToCanvas(imageOrCanvas);
  const { bin, w, h, scale, ocrCanvas } = buildAdaptiveMaskAndOcrCanvas(sourceCanvas, 1050);

  if (onProgress) onProgress('Detecting diagram regions...');
  const diagramBoxes = findDiagramBoxes(bin, w, h, null);

  if (onProgress) onProgress('Initializing OCR engine...');
  const worker = await getOcrWorker(onProgress);

  if (onProgress) onProgress('Scanning text from image...');
  const result = await worker.recognize(ocrCanvas);
  const ocrLines = result?.data?.lines || [];

  // Keep only OCR lines outside diagram bounding boxes
  const proseLines = [];
  for (const ln of ocrLines) {
    const rawText = (ln.text || '').replace(/\s+/g, ' ').trim();
    if (!rawText || !/[a-zA-Z0-9]/.test(rawText)) continue;
    if (typeof ln.confidence === 'number' && ln.confidence < 26 && rawText.length < 4) continue;

    const bbox = ln.bbox || { x0: 0, y0: 0, x1: 0, y1: 0 };
    const cx = (bbox.x0 + bbox.x1) * 0.5;
    const cy = (bbox.y0 + bbox.y1) * 0.5;
    const insideDiagram = diagramBoxes.some((db) => pointInsideBox(cx, cy, db, 8));
    if (insideDiagram) continue;

    proseLines.push({
      y: bbox.y0,
      yEnd: bbox.y1,
      h: Math.max(10, bbox.y1 - bbox.y0),
      text: rawText,
    });
  }

  proseLines.sort((a, b) => a.y - b.y);

  // Convert each diagram box into a cropped canvas entry
  const sortedDiagrams = [...diagramBoxes].sort((a, b) => a.y0 - b.y0);
  const items = [];

  for (let i = 0; i < proseLines.length; i++) {
    const ln = proseLines[i];
    if (i > 0) {
      const gap = ln.y - proseLines[i - 1].yEnd;
      if (gap > ln.h * 1.35) {
        items.push({ y: proseLines[i - 1].yEnd + 2, type: 'blank' });
      }
    }
    items.push({ y: ln.y, type: 'text', text: ln.text });
  }

  for (let dIdx = 0; dIdx < sortedDiagrams.length; dIdx++) {
    const db = sortedDiagrams[dIdx];
    const cropped = cropOriginalRegion(sourceCanvas, db, scale);
    items.push({
      y: (db.y0 + db.y1) * 0.5,
      type: 'diagram',
      diagram: {
        name: `Scanned Diagram ${dIdx + 1}`,
        img: cropped.canvas,
        width: cropped.width,
        height: cropped.height,
        previewUrl: cropped.previewUrl,
        mode: 'outline',
      },
    });
  }

  items.sort((a, b) => a.y - b.y);
  return items;
}

/**
 * Extracts prose text AND non-text vector/bitmap diagrams from a PDF page.
 * Automatically falls back to OCR + diagram scanning if the PDF page is scanned.
 */
export async function extractPdfPageMixedContent(pdfjs, pdfPage, pageNum, onProgress = null) {
  const viewport = pdfPage.getViewport({ scale: 1.75 });
  const pageCanvas = document.createElement('canvas');
  pageCanvas.width = Math.max(1, Math.round(viewport.width));
  pageCanvas.height = Math.max(1, Math.round(viewport.height));
  const pCtx = pageCanvas.getContext('2d');
  pCtx.fillStyle = '#ffffff';
  pCtx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);

  await pdfPage.render({ canvasContext: pCtx, viewport }).promise;

  const content = await pdfPage.getTextContent();
  const rawItems = (content.items || []).filter((it) => typeof it.str === 'string' && it.str.trim().length > 0);
  const totalChars = rawItems.reduce((sum, it) => sum + it.str.trim().length, 0);

  // Scanned / image-only PDF page -> use OCR + diagram scanner
  if (totalChars < 12) {
    if (onProgress) onProgress(`Scanning page ${pageNum} with OCR...`);
    return scanPhotoWithOcrAndDiagrams(pageCanvas, onProgress);
  }

  const { bin, w, h, scale } = buildAdaptiveMaskAndOcrCanvas(pageCanvas, 1050);

  // Map PDF text runs to working coordinates for masking out prose before graphic detection
  const textRuns = rawItems.map((it) => {
    const tx = pdfjs.Util.transform(viewport.transform, it.transform);
    const x = tx[4] * scale;
    const baseY = tx[5] * scale;
    const fontH = Math.max(8, (Math.hypot(tx[2], tx[3]) || it.height * viewport.scale || 12) * scale);
    const width = Math.max(4, (it.width * viewport.scale || it.str.length * fontH * 0.5) * scale);
    return {
      str: it.str,
      x0: x,
      y0: baseY - fontH * 0.95,
      x1: x + width,
      y1: baseY + fontH * 0.28,
      cx: x + width * 0.5,
      cy: baseY - fontH * 0.35,
      h: fontH,
    };
  });

  const diagramBoxes = findDiagramBoxes(bin, w, h, textRuns);

  // Exclude text runs located inside detected diagram boxes so labels stay inside diagrams
  const proseRuns = textRuns.filter(
    (tr) => !diagramBoxes.some((db) => pointInsideBox(tr.cx, tr.cy, db, 6))
  );

  // Group remaining prose runs into lines
  proseRuns.sort((a, b) => {
    const dy = a.y0 - b.y0;
    if (Math.abs(dy) > Math.max(a.h, b.h) * 0.45) return dy;
    return a.x0 - b.x0;
  });

  const lines = [];
  if (proseRuns.length > 0) {
    let curLine = [proseRuns[0]];
    let curY = proseRuns[0].cy;
    let curH = proseRuns[0].h;

    for (let i = 1; i < proseRuns.length; i++) {
      const r = proseRuns[i];
      if (Math.abs(r.cy - curY) > Math.max(curH, r.h) * 0.55) {
        lines.push({ y: curLine[0].y0, yEnd: curLine[0].y1, h: curH, runs: curLine });
        curLine = [r];
        curY = r.cy;
        curH = r.h;
      } else {
        curLine.push(r);
      }
    }
    lines.push({ y: curLine[0].y0, yEnd: curLine[0].y1, h: curH, runs: curLine });
  }

  const output = [];
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    ln.runs.sort((a, b) => a.x0 - b.x0);
    let lineText = '';
    let prevEnd = null;
    for (const r of ln.runs) {
      if (prevEnd !== null && r.x0 - prevEnd > r.h * 0.25 && !lineText.endsWith(' ') && !r.str.startsWith(' ')) {
        lineText += ' ';
      }
      lineText += r.str;
      prevEnd = r.x1;
    }
    const cleaned = lineText.replace(/\s+/g, ' ').trim();
    if (!cleaned) continue;

    if (i > 0 && ln.y - lines[i - 1].yEnd > ln.h * 1.25) {
      output.push({ y: lines[i - 1].yEnd + 2, type: 'blank' });
    }
    output.push({ y: ln.y, type: 'text', text: cleaned });
  }

  const sortedDiagrams = [...diagramBoxes].sort((a, b) => a.y0 - b.y0);
  for (let dIdx = 0; dIdx < sortedDiagrams.length; dIdx++) {
    const db = sortedDiagrams[dIdx];
    const cropped = cropOriginalRegion(pageCanvas, db, scale);
    output.push({
      y: (db.y0 + db.y1) * 0.5,
      type: 'diagram',
      diagram: {
        name: `PDF p${pageNum} Diagram ${dIdx + 1}`,
        img: cropped.canvas,
        width: cropped.width,
        height: cropped.height,
        previewUrl: cropped.previewUrl,
        mode: 'outline',
      },
    });
  }

  output.sort((a, b) => a.y - b.y);
  return output;
}

/**
 * Converts mixed ordered blocks (text, blank, diagram) into PageHand text
 * with inline [image-diagram:...] tags plus the extracted diagram objects.
 */
export function assembleScannedContent(blocks, allocateId) {
  const lines = [];
  const diagrams = [];

  for (const blk of blocks) {
    if (blk.type === 'blank') {
      if (lines.length > 0 && lines[lines.length - 1] !== '') {
        lines.push('');
      }
      continue;
    }

    if (blk.type === 'diagram' && blk.diagram) {
      const id = allocateId();
      const cleanName = (blk.diagram.name || `Diagram ${diagrams.length + 1}`).replace(/[\[\]|]/g, '');
      diagrams.push({ id, ...blk.diagram, name: cleanName });
      if (lines.length > 0 && lines[lines.length - 1] !== '') {
        lines.push('');
      }
      lines.push(`[image-diagram:${id} | ${cleanName}]`);
      lines.push('');
      continue;
    }

    if (blk.type === 'text' && blk.text) {
      lines.push(blk.text);
    }
  }

  return {
    text: lines.join('\n').replace(/\n{3,}/g, '\n\n').trim(),
    diagrams,
  };
}
