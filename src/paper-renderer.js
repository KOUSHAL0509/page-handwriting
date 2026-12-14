import { createRng, signedRange, smoothNoise1D } from './prng.js';

export const PAGE_WIDTH = 1240;
export const PAGE_HEIGHT = 1754;

export const PAPER_SPECS = {
  'unruled-notebook': {
    id: 'unruled-notebook',
    label: 'Unruled Notebook',
    baseColor: '#f6f7f8',
    tintBottom: '#edf0f3',
    lineColor: null,
    marginColor: null,
    topMargin: 118,
    lineHeight: 50,
    leftMargin: 108,
    marginLineX: 0,
    rightMargin: 72,
    bottomMargin: 96,
    ruled: false,
    holes: false,
    doubleMargin: false,
    spineShadow: true,
    gridSize: 0,
  },
  'college-ruled': {
    id: 'college-ruled',
    label: 'College Ruled',
    baseColor: '#fcf9f1',
    tintBottom: '#f7f2e6',
    lineColor: 'rgba(116, 157, 206, 0.56)',
    marginColor: 'rgba(218, 96, 114, 0.58)',
    topMargin: 202,
    lineHeight: 52,
    leftMargin: 186,
    marginLineX: 162,
    rightMargin: 72,
    bottomMargin: 96,
    ruled: true,
    holes: true,
    doubleMargin: false,
    gridSize: 0,
  },
  'wide-ruled': {
    id: 'wide-ruled',
    label: 'Wide Ruled',
    baseColor: '#fdfaf3',
    tintBottom: '#f7f3e8',
    lineColor: 'rgba(114, 155, 204, 0.54)',
    marginColor: 'rgba(214, 94, 112, 0.56)',
    topMargin: 210,
    lineHeight: 64,
    leftMargin: 188,
    marginLineX: 162,
    rightMargin: 76,
    bottomMargin: 102,
    ruled: true,
    holes: true,
    doubleMargin: false,
    gridSize: 0,
  },
  'exam-sheet': {
    id: 'exam-sheet',
    label: 'Exam Sheet',
    baseColor: '#fbf9f3',
    tintBottom: '#f5f1e7',
    lineColor: 'rgba(124, 148, 178, 0.50)',
    marginColor: 'rgba(204, 86, 98, 0.62)',
    topMargin: 192,
    lineHeight: 54,
    leftMargin: 184,
    marginLineX: 158,
    rightMargin: 74,
    bottomMargin: 96,
    ruled: true,
    holes: false,
    doubleMargin: true,
    gridSize: 0,
  },
  'plain-a4': {
    id: 'plain-a4',
    label: 'Plain A4',
    baseColor: '#fdfcf8',
    tintBottom: '#f8f6f0',
    lineColor: null,
    marginColor: null,
    topMargin: 132,
    lineHeight: 52,
    leftMargin: 116,
    marginLineX: 0,
    rightMargin: 92,
    bottomMargin: 108,
    ruled: false,
    holes: false,
    doubleMargin: false,
    gridSize: 0,
  },
  grid: {
    id: 'grid',
    label: 'Graph / Grid',
    baseColor: '#fbfcfa',
    tintBottom: '#f4f6f2',
    lineColor: 'rgba(124, 160, 184, 0.34)',
    marginColor: 'rgba(104, 142, 168, 0.48)',
    topMargin: 148,
    lineHeight: 50,
    leftMargin: 112,
    marginLineX: 0,
    rightMargin: 76,
    bottomMargin: 96,
    ruled: true,
    holes: false,
    doubleMargin: false,
    gridSize: 25,
  },
};

let cachedGrainCanvas = null;

function getPaperGrainCanvas() {
  if (cachedGrainCanvas) return cachedGrainCanvas;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const rng = createRng(90421);

  for (let i = 0; i < data.length; i += 4) {
    const n = rng();
    // Subtle paper fiber speckle
    if (n < 0.5) {
      data[i] = 255;
      data[i + 1] = 253;
      data[i + 2] = 248;
      data[i + 3] = Math.floor(rng() * 11);
    } else {
      data[i] = 158;
      data[i + 1] = 148;
      data[i + 2] = 132;
      data[i + 3] = Math.floor(rng() * 9);
    }
  }
  ctx.putImageData(img, 0, 0);

  // Add a few micro cellulose fiber threads
  ctx.lineWidth = 0.6;
  for (let i = 0; i < 90; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const len = 3 + rng() * 8;
    const ang = rng() * Math.PI * 2;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(170, 158, 140, 0.045)' : 'rgba(255, 255, 255, 0.06)';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();
  }

  cachedGrainCanvas = canvas;
  return canvas;
}

function drawOrganicRuleLine(ctx, x1, y1, x2, y2, seed, color, lineWidth = 1.15) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  const steps = 16;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = x1 + (x2 - x1) * t;
    const y = y1 + (y2 - y1) * t + smoothNoise1D(t * 7, seed) * 0.28;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();
}

function drawBackPageGhosting(ctx, spec, pageSeed) {
  const rng = createRng(pageSeed ^ 0x4b912);
  ctx.save();
  ctx.translate(PAGE_WIDTH, 0);
  ctx.scale(-1, 1); // Mirror horizontally like ink showing through from the back page
  ctx.font = "400 30px 'Waiting for the Sunrise', 'Kalam', cursive";
  ctx.fillStyle = 'rgba(30, 48, 92, 0.045)';
  ctx.strokeStyle = 'rgba(30, 48, 92, 0.04)';
  ctx.lineWidth = 1.1;

  const ghostLines = [
    'Analyzing algorithm efficiency based on time and space',
    '(*) Priori analysis before execution on machine',
    '(*) Posteriori analysis after running program',
    'Expressing an algorithm in natural language or flowchart',
    'Step 1: Initialize variables and read input values',
    'Step 2: Apply iterative procedure until termination',
    'Divide and conquer splits problem into subproblems',
  ];

  const startY = spec.topMargin + 40;
  for (let row = 0; row < 18; row++) {
    if (rng() < 0.25) continue;
    const y = startY + row * 72 + signedRange(rng, 8);
    const x = 140 + rng() * 140;
    const text = ghostLines[Math.floor(rng() * ghostLines.length)].slice(
      0,
      18 + Math.floor(rng() * 24)
    );
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(signedRange(rng, 0.015));
    ctx.fillText(text, 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

function drawBinderHoles(ctx) {
  const holeY = [PAGE_HEIGHT * 0.16, PAGE_HEIGHT * 0.5, PAGE_HEIGHT * 0.84];
  const holeX = 58;
  const radius = 19;

  for (const cy of holeY) {
    ctx.save();
    // Subtle translucent ring / punched edge
    ctx.beginPath();
    ctx.arc(holeX, cy, radius + 2.2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(210, 202, 188, 0.35)';
    ctx.fill();

    // Inner punched shadow (dark gray-beige desk surface peeking through)
    const grad = ctx.createRadialGradient(holeX - 3, cy - 3, 2, holeX, cy, radius);
    grad.addColorStop(0, '#dedad2');
    grad.addColorStop(0.78, '#d4cfc4');
    grad.addColorStop(1, '#b8b1a4');
    ctx.beginPath();
    ctx.arc(holeX, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.strokeStyle = 'rgba(138, 130, 118, 0.45)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }
}

export function renderPaperBackground(ctx, paperId, pageSeed, options = {}) {
  const spec = PAPER_SPECS[paperId] || PAPER_SPECS['college-ruled'];
  const rng = createRng(pageSeed ^ 0x51f23);

  // Base paper warm gradient
  const bgGrad = ctx.createLinearGradient(0, 0, PAGE_WIDTH * 0.3, PAGE_HEIGHT);
  bgGrad.addColorStop(0, spec.baseColor);
  bgGrad.addColorStop(1, spec.tintBottom);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, PAGE_WIDTH, PAGE_HEIGHT);

  // Tiled procedural paper grain
  const grain = getPaperGrainCanvas();
  const pattern = ctx.createPattern(grain, 'repeat');
  if (pattern) {
    ctx.save();
    ctx.translate(Math.floor(rng() * 128), Math.floor(rng() * 128));
    ctx.fillStyle = pattern;
    ctx.fillRect(-128, -128, PAGE_WIDTH + 256, PAGE_HEIGHT + 256);
    ctx.restore();
  }

  // Ruled / Grid / Exam lines
  if (spec.gridSize > 0) {
    const step = spec.gridSize;
    const startX = spec.leftMargin - 12;
    const endX = PAGE_WIDTH - spec.rightMargin + 12;
    const startY = spec.topMargin - spec.lineHeight;
    const endY = PAGE_HEIGHT - spec.bottomMargin;

    for (let x = startX, col = 0; x <= endX; x += step, col++) {
      const isMajor = col % 5 === 0;
      drawOrganicRuleLine(
        ctx,
        x,
        startY,
        x,
        endY,
        pageSeed + col * 13,
        isMajor ? spec.marginColor : spec.lineColor,
        isMajor ? 1.2 : 0.85
      );
    }
    for (let y = startY, row = 0; y <= endY; y += step, row++) {
      const isMajor = row % 2 === 0;
      drawOrganicRuleLine(
        ctx,
        startX,
        y,
        endX,
        y,
        pageSeed + row * 31,
        isMajor ? 'rgba(104, 146, 178, 0.42)' : spec.lineColor,
        isMajor ? 1.05 : 0.8
      );
    }
  } else if (spec.ruled) {
    const startY = spec.topMargin;
    const endY = PAGE_HEIGHT - spec.bottomMargin;

    // Header rule line (slightly stronger on college/wide/exam)
    drawOrganicRuleLine(
      ctx,
      0,
      startY - spec.lineHeight,
      PAGE_WIDTH,
      startY - spec.lineHeight,
      pageSeed + 7,
      spec.id === 'exam-sheet' ? 'rgba(130, 152, 180, 0.56)' : spec.lineColor,
      1.3
    );

    let lineIdx = 0;
    for (let y = startY; y <= endY; y += spec.lineHeight) {
      drawOrganicRuleLine(
        ctx,
        0,
        y,
        PAGE_WIDTH,
        y,
        pageSeed + lineIdx * 29,
        spec.lineColor,
        1.15
      );
      lineIdx++;
    }

    // Vertical pink/red margin line(s)
    if (spec.marginLineX > 0) {
      drawOrganicRuleLine(
        ctx,
        spec.marginLineX,
        0,
        spec.marginLineX,
        PAGE_HEIGHT,
        pageSeed + 991,
        spec.marginColor,
        1.35
      );
      if (spec.doubleMargin) {
        drawOrganicRuleLine(
          ctx,
          spec.marginLineX - 7,
          0,
          spec.marginLineX - 7,
          PAGE_HEIGHT,
          pageSeed + 997,
          spec.marginColor,
          1.0
        );
      }
    }
  }

  if (spec.holes) {
    drawBinderHoles(ctx);
  }

  // Subtle reverse-side ink ghosting through thin notebook paper
  if (options.backGhosting) {
    drawBackPageGhosting(ctx, spec, pageSeed);
  }

  // Subtle left spine binding fold shadow (like a spiral/sewn notebook photo)
  if (spec.spineShadow || options.scanMode === 'photo') {
    const spineW = spec.spineShadow ? 68 : 44;
    const spineGrad = ctx.createLinearGradient(0, 0, spineW, 0);
    spineGrad.addColorStop(0, 'rgba(38, 42, 52, 0.16)');
    spineGrad.addColorStop(0.28, 'rgba(38, 42, 52, 0.06)');
    spineGrad.addColorStop(1, 'rgba(38, 42, 52, 0)');
    ctx.fillStyle = spineGrad;
    ctx.fillRect(0, 0, spineW, PAGE_HEIGHT);
  }

  // Optional faint date / page header label in top corner for realism
  if (options.showHeaderMarks) {
    ctx.save();
    ctx.strokeStyle = 'rgba(128, 154, 188, 0.45)';
    ctx.lineWidth = 1;
    const boxY = spec.topMargin - spec.lineHeight - 44;
    if (boxY > 56) {
      ctx.font = 'italic 20px Georgia, serif';
      ctx.fillStyle = 'rgba(128, 148, 178, 0.52)';
      ctx.fillText('Date:', PAGE_WIDTH - 290, boxY);
      drawOrganicRuleLine(
        ctx,
        PAGE_WIDTH - 230,
        boxY + 4,
        PAGE_WIDTH - 80,
        boxY + 4,
        pageSeed + 313,
        'rgba(128, 154, 188, 0.42)',
        0.95
      );
    }
    ctx.restore();
  }
}

/**
 * Post-processing realism layer applied after handwriting is drawn:
 * - Natural ballpoint paper-tooth micro-skips
 * - Optional desk photo / scanned shadow & warm overhead lighting gradient
 */
export function applyPaperAndInkRealism(ctx, pageSeed, options = {}) {
  const rng = createRng(pageSeed ^ 0xa8c39);
  const { scanMode = 'clean', pageNumber = 1, totalPages = 1, showPageNumber = true } = options;

  if (showPageNumber && totalPages > 1) {
    ctx.save();
    ctx.font = `300 24px ${options.fontFamily || "'Kalam', cursive"}`;
    ctx.fillStyle = options.inkHex || '#1b3b8b';
    ctx.globalAlpha = 0.72;
    const label = `${pageNumber}`;
    const px = PAGE_WIDTH - 102 + signedRange(rng, 4);
    const py = PAGE_HEIGHT - 44 + signedRange(rng, 2);
    ctx.translate(px, py);
    ctx.rotate(signedRange(rng, 0.04));
    ctx.fillText(label, 0, 0);
    // Small hand-drawn dash/underline or subtle circle around page number
    ctx.strokeStyle = options.inkHex || '#1b3b8b';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-4, 5);
    ctx.quadraticCurveTo(8, 7, 19, 4);
    ctx.stroke();
    ctx.restore();
  }

  if (scanMode === 'photo') {
    // Warm overhead desk lamp gradient (bright top-left, soft shadow bottom-right)
    const lightGrad = ctx.createRadialGradient(
      PAGE_WIDTH * (0.28 + signedRange(rng, 0.08)),
      PAGE_HEIGHT * (0.22 + signedRange(rng, 0.06)),
      120,
      PAGE_WIDTH * 0.56,
      PAGE_HEIGHT * 0.55,
      PAGE_HEIGHT * 0.92
    );
    lightGrad.addColorStop(0, 'rgba(255, 251, 240, 0.09)');
    lightGrad.addColorStop(0.55, 'rgba(245, 238, 224, 0.0)');
    lightGrad.addColorStop(1, 'rgba(54, 46, 36, 0.14)');
    ctx.fillStyle = lightGrad;
    ctx.fillRect(0, 0, PAGE_WIDTH, PAGE_HEIGHT);

    // Subtle page edge fold / corner shadow
    const edgeGrad = ctx.createLinearGradient(0, 0, 48, 0);
    edgeGrad.addColorStop(0, 'rgba(60, 50, 38, 0.09)');
    edgeGrad.addColorStop(1, 'rgba(60, 50, 38, 0)');
    ctx.fillStyle = edgeGrad;
    ctx.fillRect(0, 0, 48, PAGE_HEIGHT);

    // Subtle bottom-right curl shadow
    const cornerGrad = ctx.createRadialGradient(
      PAGE_WIDTH,
      PAGE_HEIGHT,
      10,
      PAGE_WIDTH,
      PAGE_HEIGHT,
      260
    );
    cornerGrad.addColorStop(0, 'rgba(46, 38, 30, 0.12)');
    cornerGrad.addColorStop(1, 'rgba(46, 38, 30, 0)');
    ctx.fillStyle = cornerGrad;
    ctx.fillRect(PAGE_WIDTH - 260, PAGE_HEIGHT - 260, 260, 260);
  } else {
    // Clean scanner mode: ultra-gentle natural vignette so paper never feels sterile flat white
    const scanGrad = ctx.createRadialGradient(
      PAGE_WIDTH * 0.5,
      PAGE_HEIGHT * 0.48,
      PAGE_WIDTH * 0.35,
      PAGE_WIDTH * 0.5,
      PAGE_HEIGHT * 0.5,
      PAGE_HEIGHT * 0.78
    );
    scanGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
    scanGrad.addColorStop(1, 'rgba(92, 82, 66, 0.035)');
    ctx.fillStyle = scanGrad;
    ctx.fillRect(0, 0, PAGE_WIDTH, PAGE_HEIGHT);
  }
}
