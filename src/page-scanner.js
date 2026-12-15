import {
  buildAnnotatedAnalysisCanvas,
  cleanAndClassifyOcrLine,
  preprocessForOcr,
  runOcrRecognition,
  sourceToCanvas,
} from './ocr-analyzer.js';

/**
 * Separates prose text (via OCR or PDF text layers) from graphical diagram
 * regions on photos, screenshots, and PDF pages.
 */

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

export function findDiagramBoxes(bin, w, h, textExclusionBoxes = null) {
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

  // Pixel-level connected components isolate non-text graphic shapes larger than characters.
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
 * Full Image-to-Text + Diagram Analyzer returning structured blocks,
 * confidence metrics, and visual inspection canvases.
 */
export async function analyzePhotoFull(imageOrCanvas, options = {}) {
  const startedAt = performance.now();
  const {
    preset = 'auto',
    detectDiagrams = true,
    onProgress = null,
  } = options;

  const sourceCanvas = sourceToCanvas(imageOrCanvas);
  const { bin, w, h, scale, ocrCanvas } = preprocessForOcr(sourceCanvas, {
    maxWorkWidth: 1100,
    minWorkWidthForOcr: 800,
    preset,
  });

  let diagramBoxes = [];
  if (detectDiagrams) {
    if (onProgress) onProgress('Detecting diagram regions...');
    diagramBoxes = findDiagramBoxes(bin, w, h, null);
  }

  const data = await runOcrRecognition(ocrCanvas, onProgress);
  const rawLines = data.lines || [];

  const heights = rawLines
    .map((l) => (l.bbox ? l.bbox.y1 - l.bbox.y0 : 0))
    .filter((v) => v > 6)
    .sort((a, b) => a - b);
  const medianH = heights.length ? heights[Math.floor(heights.length / 2)] : 18;

  const proseLines = [];
  const keptOcrLineRecords = [];
  let confSum = 0;
  let confCount = 0;
  let detectedHeadings = 0;
  let detectedBullets = 0;

  for (let i = 0; i < rawLines.length; i++) {
    const ln = rawLines[i];
    const bbox = ln.bbox || { x0: 0, y0: 0, x1: 0, y1: 0 };
    const cx = (bbox.x0 + bbox.x1) * 0.5;
    const cy = (bbox.y0 + bbox.y1) * 0.5;

    if (diagramBoxes.some((db) => pointInsideBox(cx, cy, db, 8))) {
      continue;
    }

    const lh = Math.max(10, bbox.y1 - bbox.y0);
    const cleaned = cleanAndClassifyOcrLine(ln.text, lh, medianH, i);
    if (!cleaned) continue;
    if (typeof ln.confidence === 'number' && ln.confidence < 26 && cleaned.text.length < 4) {
      continue;
    }

    if (typeof ln.confidence === 'number') {
      confSum += ln.confidence;
      confCount++;
    }
    if (cleaned.kind === 'heading') detectedHeadings++;
    if (cleaned.kind === 'bullet') detectedBullets++;

    keptOcrLineRecords.push({ bbox, confidence: ln.confidence, text: cleaned.text });
    proseLines.push({
      y: bbox.y0,
      yEnd: bbox.y1,
      h: lh,
      text: cleaned.text,
    });
  }

  proseLines.sort((a, b) => a.y - b.y);
  const sortedDiagrams = [...diagramBoxes].sort((a, b) => a.y0 - b.y0);
  const blocks = [];

  for (let i = 0; i < proseLines.length; i++) {
    const ln = proseLines[i];
    if (i > 0 && ln.y - proseLines[i - 1].yEnd > ln.h * 1.35) {
      blocks.push({ y: proseLines[i - 1].yEnd + 2, type: 'blank' });
    }
    blocks.push({ y: ln.y, type: 'text', text: ln.text });
  }

  for (let dIdx = 0; dIdx < sortedDiagrams.length; dIdx++) {
    const db = sortedDiagrams[dIdx];
    const cropped = cropOriginalRegion(sourceCanvas, db, scale);
    blocks.push({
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

  blocks.sort((a, b) => a.y - b.y);

  const annotatedCanvas = buildAnnotatedAnalysisCanvas(
    sourceCanvas,
    scale,
    keptOcrLineRecords,
    sortedDiagrams
  );

  const proseOnlyText = proseLines.map((l) => l.text).join('\n');
  const wordCount = proseOnlyText ? proseOnlyText.split(/\s+/).filter(Boolean).length : 0;

  return {
    blocks,
    sourceCanvas,
    ocrCanvas,
    annotatedCanvas,
    stats: {
      wordCount,
      lineCount: proseLines.length,
      meanConfidence: confCount > 0 ? Math.round(confSum / confCount) : Math.round(data.confidence ?? 0),
      detectedHeadings,
      detectedBullets,
      diagramCount: sortedDiagrams.length,
      imageWidth: sourceCanvas.width,
      imageHeight: sourceCanvas.height,
      processingMs: Math.round(performance.now() - startedAt),
    },
  };
}

export async function scanPhotoWithOcrAndDiagrams(imageOrCanvas, onProgress = null) {
  const analysis = await analyzePhotoFull(imageOrCanvas, { onProgress });
  return analysis.blocks;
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

  if (totalChars < 12) {
    if (onProgress) onProgress(`Scanning page ${pageNum} with OCR...`);
    return scanPhotoWithOcrAndDiagrams(pageCanvas, onProgress);
  }

  const { bin, w, h, scale } = preprocessForOcr(pageCanvas, {
    maxWorkWidth: 1050,
    minWorkWidthForOcr: 1,
    preset: 'screenshot',
  });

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
  const proseRuns = textRuns.filter(
    (tr) => !diagramBoxes.some((db) => pointInsideBox(tr.cx, tr.cy, db, 6))
  );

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
