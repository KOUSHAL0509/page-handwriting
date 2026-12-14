import { createRng, hashString, signedRange, smoothNoise1D } from './prng.js';
import {
  PAGE_WIDTH,
  PAGE_HEIGHT,
  PAPER_SPECS,
  renderPaperBackground,
  applyPaperAndInkRealism,
} from './paper-renderer.js';
import {
  parseDiagramSpec,
  layoutDiagramBlock,
  renderDiagramBlock,
} from './sketch-renderer.js';
import {
  computeImageDiagramSize,
  renderImageAsHandSketch,
} from './image-sketch.js';

export const HANDWRITING_PRESETS = {
  'student-notebook': {
    id: 'student-notebook',
    name: 'Student Notebook',
    subtitle: 'Fine ballpoint print (Reference)',
    fontFamily: "'Waiting for the Sunrise', 'Shadows Into Light Two', 'Ink Free', cursive",
    fontWeight: '400',
    fontSize: 35,
    baseSlant: -0.025,
    letterSpacing: 0.5,
    wordSpacing: 19,
    defaultMessiness: 0.48,
    baselineOffset: -10,
    bulletStyle: 'circled-star',
    doubleUnderline: true,
    fineStroke: true,
  },
  'register-fast': {
    id: 'register-fast',
    name: 'Fast Register',
    subtitle: 'Light, hurried fine-pen notes',
    fontFamily: "'Reenie Beanie', 'Nothing You Could Do', cursive",
    fontWeight: '400',
    fontSize: 37,
    baseSlant: -0.05,
    letterSpacing: 0.4,
    wordSpacing: 18,
    defaultMessiness: 0.56,
    baselineOffset: -10,
    bulletStyle: 'circled-star',
    doubleUnderline: false,
    fineStroke: true,
  },
  'clean-print': {
    id: 'clean-print',
    name: 'Clean Student Print',
    subtitle: 'Balanced upright notebook hand',
    fontFamily: "'Coming Soon', 'Patrick Hand', cursive",
    fontWeight: '400',
    fontSize: 27,
    baseSlant: -0.03,
    letterSpacing: 0.4,
    wordSpacing: 17,
    defaultMessiness: 0.36,
    baselineOffset: -10,
    bulletStyle: 'dot',
    doubleUnderline: false,
    fineStroke: true,
  },
  'average-student': {
    id: 'average-student',
    name: 'Average Student',
    subtitle: 'Natural ballpoint semi-print',
    fontFamily: "'Kalam', 'Ink Free', 'Segoe Print', cursive",
    fontWeight: '300',
    fontSize: 31,
    baseSlant: -0.08,
    letterSpacing: -0.6,
    wordSpacing: 11,
    defaultMessiness: 0.5,
    baselineOffset: -9,
  },
  'semi-cursive': {
    id: 'semi-cursive',
    name: 'Fast Semi-Cursive',
    subtitle: 'Flowing lecture-note hand',
    fontFamily: "'Caveat', 'Segoe Script', cursive",
    fontWeight: '400',
    fontSize: 37,
    baseSlant: -0.1,
    letterSpacing: -1.4,
    wordSpacing: 10,
    defaultMessiness: 0.54,
    baselineOffset: -9,
  },
  'hurried-notes': {
    id: 'hurried-notes',
    name: 'Hurried Notes',
    subtitle: 'Quick, slightly messy flow',
    fontFamily: "'Nothing You Could Do', 'Ink Free', cursive",
    fontWeight: '400',
    fontSize: 29,
    baseSlant: -0.11,
    letterSpacing: -0.3,
    wordSpacing: 12,
    defaultMessiness: 0.7,
    baselineOffset: -9,
  },
  'neat-assignment': {
    id: 'neat-assignment',
    name: 'Neat Assignment',
    subtitle: 'Clean, steady notebook hand',
    fontFamily: "'Patrick Hand', 'Segoe Print', cursive",
    fontWeight: '400',
    fontSize: 33,
    baseSlant: -0.04,
    letterSpacing: 0.2,
    wordSpacing: 11,
    defaultMessiness: 0.28,
    baselineOffset: -9,
  },
  'casual-print': {
    id: 'casual-print',
    name: 'Casual Rounded',
    subtitle: 'Relaxed everyday print',
    fontFamily: "'Handlee', 'Segoe Print', cursive",
    fontWeight: '400',
    fontSize: 30,
    baseSlant: -0.05,
    letterSpacing: -0.3,
    wordSpacing: 11,
    defaultMessiness: 0.44,
    baselineOffset: -9,
  },
  'tall-script': {
    id: 'tall-script',
    name: 'Tall Notebook',
    subtitle: 'Narrow upright penmanship',
    fontFamily: "'Shadows Into Light Two', 'Ink Free', cursive",
    fontWeight: '400',
    fontSize: 32,
    baseSlant: -0.06,
    letterSpacing: 0.3,
    wordSpacing: 12,
    defaultMessiness: 0.48,
    baselineOffset: -9,
  },
};

export const INK_PRESETS = {
  'navy-ballpoint': {
    id: 'navy-ballpoint',
    label: 'Ballpoint Navy',
    hex: '#1e3162',
    alphaBase: 0.87,
    isPencil: false,
  },
  'blue-ballpoint': {
    id: 'blue-ballpoint',
    label: 'Blue Ballpoint',
    hex: '#1c3d8f',
    alphaBase: 0.89,
    isPencil: false,
  },
  'black-gel': {
    id: 'black-gel',
    label: 'Black Gel',
    hex: '#1d1f26',
    alphaBase: 0.92,
    isPencil: false,
  },
  'dark-blue-gel': {
    id: 'dark-blue-gel',
    label: 'Dark Navy Gel',
    hex: '#102554',
    alphaBase: 0.91,
    isPencil: false,
  },
  pencil: {
    id: 'pencil',
    label: 'HB Pencil',
    hex: '#4b4e57',
    alphaBase: 0.77,
    isPencil: true,
  },
};

// Fast cursive bigrams slightly tighten horizontal advance like real hand flow
const FAST_BIGRAMS = new Set([
  'th', 'he', 'in', 'er', 'an', 're', 'on', 'at', 'es', 'en',
  'ti', 'te', 'or', 'st', 'ar', 'nd', 'to', 'nt', 'is', 'ou',
  'it', 'll', 'oo', 'ee', 'ss', 'tt', 'le', 'al', 'se', 'ha',
  'ed', 'ing', 'ch', 'sh', 'wh',
]);

// Reusable scratch canvas for per-glyph organic deformation
const SCRATCH_SIZE = 128;
let scratchCanvas = null;
let scratchCtx = null;

function getScratch() {
  if (!scratchCanvas) {
    scratchCanvas = document.createElement('canvas');
    scratchCanvas.width = SCRATCH_SIZE;
    scratchCanvas.height = SCRATCH_SIZE;
    scratchCtx = scratchCanvas.getContext('2d');
  }
  return { canvas: scratchCanvas, ctx: scratchCtx };
}

export async function ensureFontsLoaded() {
  if (!document.fonts) return;
  const targets = [
    "400 35px 'Waiting for the Sunrise'",
    "400 37px 'Reenie Beanie'",
    "400 27px 'Coming Soon'",
    "300 32px 'Kalam'",
    "400 32px 'Kalam'",
    "400 36px 'Caveat'",
    "400 30px 'Nothing You Could Do'",
    "400 32px 'Patrick Hand'",
    "400 30px 'Handlee'",
    "400 32px 'Shadows Into Light Two'",
  ];
  try {
    await Promise.allSettled(targets.map((spec) => document.fonts.load(spec)));
    await document.fonts.ready;
  } catch {
    // Proceed gracefully with local fallback fonts if font loading throws
  }
}

function makeTypoPrefix(word, rng) {
  const letters = word.replace(/[^a-zA-Z]/g, '');
  if (letters.length < 4) return null;
  const cut = Math.min(letters.length - 1, 2 + Math.floor(rng() * 2));
  let prefix = letters.slice(0, cut);
  const chars = prefix.split('');
  if (chars.length >= 2 && rng() < 0.65) {
    const idx = chars.length - 1;
    const tmp = chars[idx - 1];
    chars[idx - 1] = chars[idx];
    chars[idx] = tmp;
  } else {
    const vowels = ['a', 'e', 'i', 'o', 'u'];
    const pos = chars.findIndex((c) => vowels.includes(c.toLowerCase()));
    if (pos >= 0) {
      const alt = vowels[Math.floor(rng() * vowels.length)];
      chars[pos] = chars[pos] === chars[pos].toUpperCase() ? alt.toUpperCase() : alt;
    } else {
      chars.push(chars[chars.length - 1]);
    }
  }
  const result = chars.join('');
  return result.toLowerCase() === letters.slice(0, result.length).toLowerCase()
    ? prefix + prefix[prefix.length - 1]
    : result;
}

function parseInputLines(rawText) {
  const normalized = (rawText || '').replace(/\r\n/g, '\n').replace(/\t/g, '  ');
  const lines = normalized.split('\n');
  const blocks = [];

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();

    if (!trimmed) {
      blocks.push({ type: 'blank' });
      continue;
    }

    // Direct uploaded picture diagram tag e.g. "[image-diagram:img_1 | photo.png]"
    const imgMatch = trimmed.match(/^\[image-diagram:([^\s|\]]+)(?:\s*\|\s*([^\]]+))?\]$/i);
    if (imgMatch) {
      blocks.push({
        type: 'image-diagram',
        imageId: imgMatch[1].trim(),
        label: imgMatch[2] ? imgMatch[2].trim() : '',
      });
      continue;
    }

    // Fenced [diagram]...[/diagram] or ```diagram ... ``` blocks
    if (/^\[diagram\]$/i.test(trimmed) || /^```diagram$/i.test(trimmed)) {
      const closePattern = /^\[diagram\]$/i.test(trimmed) ? /^\[\/diagram\]$/i : /^```$/;
      const diagLines = [];
      let j = i + 1;
      while (j < lines.length && !closePattern.test(lines[j].trim())) {
        diagLines.push(lines[j]);
        j++;
      }
      i = j;
      const spec = parseDiagramSpec(diagLines);
      if (spec) {
        blocks.push({ type: 'diagram', spec });
      }
      continue;
    }

    // Inline shorthand arrow diagram e.g. "/Input/ -> <Rules> -> /Output/" or "(Start) -> [Step] -> (End)"
    if (
      /\s*(?:-->|->|=>|→)\s*/.test(trimmed) &&
      /^(\/[^/]+\/|\[[^\]]+\]|<[^>]+>|\{[^}]+\}|\([^)]+\))/.test(trimmed)
    ) {
      const spec = parseDiagramSpec([trimmed]);
      if (spec) {
        blocks.push({ type: 'diagram', spec });
        continue;
      }
    }

    // Markdown headings
    const hMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (hMatch) {
      const headingText = hMatch[2].trim();
      const isUnit = i === 0 && /^(Unit|Chapter|Module|Part)\b/i.test(headingText);
      blocks.push({
        type: 'heading',
        level: hMatch[1].length,
        centered: isUnit,
        doubleUnderline: isUnit || hMatch[1].length === 1,
        text: headingText,
      });
      continue;
    }

    // Centered top unit/chapter title without '#' (e.g. "Unit I", "Chapter 2")
    if (i <= 1 && /^(Unit|Chapter|Module|Part)\s+[IVX0-9]+(?:\s*[-:]\s*.*)?$/i.test(trimmed)) {
      blocks.push({
        type: 'heading',
        level: 1,
        centered: true,
        doubleUnderline: true,
        text: trimmed,
      });
      continue;
    }

    // Bullet lists including "(*) item", "- item", "* item"
    const bMatch = trimmed.match(/^(?:\(\*\)|[-*•])\s+(.+)$/);
    if (bMatch) {
      blocks.push({
        type: 'bullet',
        text: bMatch[1].trim(),
      });
      continue;
    }

    // Hanging label prefix like "Definition:- An algorithm is..."
    const hangMatch = trimmed.match(
      /^(Definition|Note|Example|Theorem|Formula|Proof|Syntax|Remark)\s*(?::-|:)\s+(.+)$/i
    );
    if (hangMatch) {
      const hasDash = trimmed.includes(':-');
      blocks.push({
        type: 'hanging',
        prefix: `${hangMatch[1].trim()}${hasDash ? ':-' : ':'}`,
        text: hangMatch[2].trim(),
      });
      continue;
    }

    // Topic heading ending with ":-" (e.g. "Introduction to Algorithm:-")
    if (/^.{3,68}:-$/.test(trimmed)) {
      blocks.push({
        type: 'heading',
        level: 2,
        centered: false,
        doubleUnderline: true,
        text: trimmed,
      });
      continue;
    }

    // Question / numbered prefix e.g. "Q1.", "1.", "2)", "Ans:"
    const qMatch = trimmed.match(/^(Q\.?\s*\d+[.:)]?|\d+[.)]|Ans(?:wer)?\s*:)\s+(.+)$/i);
    if (qMatch) {
      blocks.push({
        type: 'numbered',
        prefix: qMatch[1].trim(),
        text: qMatch[2].trim(),
      });
      continue;
    }

    // Short standalone title line on the very first line ending with ':' or clearly a short title
    const wordsInLine = trimmed.split(/\s+/);
    const isFirstTitle =
      i === 0 &&
      lines.length > 1 &&
      trimmed.length <= 36 &&
      !/[.,;!?]$/.test(trimmed) &&
      (trimmed.endsWith(':') || wordsInLine.length <= 4);

    if (isFirstTitle) {
      blocks.push({
        type: 'heading',
        level: 1,
        text: trimmed,
      });
      continue;
    }

    // Preserve explicit indentation if user indented paragraph start
    const leadingSpaces = raw.match(/^\s*/)[0].length;
    blocks.push({
      type: 'paragraph',
      indent: leadingSpaces >= 2 ? 32 : 0,
      text: trimmed,
    });
  }

  return blocks;
}

function drawHandUnderline(ctx, x1, x2, y, inkHex, alpha, rng, double = false, fineStroke = false) {
  const strokes = double ? 2 : 1;
  for (let s = 0; s < strokes; s++) {
    ctx.save();
    ctx.strokeStyle = inkHex;
    ctx.globalAlpha = alpha * (s === 0 ? 0.85 : 0.72);
    ctx.lineWidth = (fineStroke ? 1.45 : 1.95) + rng() * 0.45;
    ctx.lineCap = 'round';
    ctx.beginPath();
    const yOff = s * (4.5 + rng() * 1.2);
    const xStart = x1 - 2 + s * (3 + rng() * 4);
    const xEnd = x2 + 3 - s * (2 + rng() * 5);
    const midX = (xStart + xEnd) * 0.5;
    const startY = y + yOff + signedRange(rng, 1.4);
    const midY = y + yOff + signedRange(rng, 2.0);
    const endY = y + yOff + signedRange(rng, 1.6);
    ctx.moveTo(xStart, startY);
    ctx.quadraticCurveTo(midX, midY, xEnd, endY);
    ctx.stroke();
    ctx.restore();
  }
}

function drawHandStrikeout(ctx, x1, x2, midY, inkHex, alpha, rng) {
  ctx.save();
  ctx.strokeStyle = inkHex;
  ctx.globalAlpha = alpha * 0.92;
  ctx.lineCap = 'round';

  const strokes = rng() < 0.65 ? 2 : 1;
  for (let s = 0; s < strokes; s++) {
    ctx.lineWidth = 2.1 + rng() * 0.7;
    ctx.beginPath();
    const yStart = midY + signedRange(rng, 4);
    const yEnd = midY + signedRange(rng, 4);
    const cx = (x1 + x2) * 0.5 + signedRange(rng, 6);
    const cy = midY + signedRange(rng, 5);
    ctx.moveTo(x1 - 3, yStart);
    ctx.quadraticCurveTo(cx, cy, x2 + 4, yEnd);
    ctx.stroke();
  }
  ctx.restore();
}

function drawHandBullet(ctx, x, baselineY, fontSize, inkHex, alpha, rng, style = 'dot') {
  ctx.save();
  ctx.strokeStyle = inkHex;
  ctx.fillStyle = inkHex;
  ctx.globalAlpha = alpha;
  const cy =
    baselineY -
    fontSize * (style === 'circled-star' ? 0.22 : 0.27) +
    signedRange(rng, 1.2);
  const cx = x + signedRange(rng, 1.2);

  if (style === 'circled-star') {
    // Iconic hand-drawn small circle with star/asterisk inside (from reference notebook)
    ctx.lineWidth = 1.35 + rng() * 0.35;
    ctx.lineCap = 'round';
    const rx = 7.4 + rng() * 1.4;
    const ry = 6.8 + rng() * 1.4;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, signedRange(rng, 0.35), 0, Math.PI * 2);
    ctx.stroke();

    // Inner star/asterisk (3 short intersecting strokes)
    ctx.lineWidth = 1.15 + rng() * 0.25;
    const sr = 3.8 + rng() * 0.9;
    for (let k = 0; k < 3; k++) {
      const ang = (k * Math.PI) / 3 + signedRange(rng, 0.18);
      ctx.beginPath();
      ctx.moveTo(cx - Math.cos(ang) * sr, cy - Math.sin(ang) * sr);
      ctx.lineTo(cx + Math.cos(ang) * sr, cy + Math.sin(ang) * sr);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (rng() < 0.72) {
    // Organic filled pen dot / slightly irregular loop
    ctx.beginPath();
    const rx = 3.2 + rng() * 0.9;
    const ry = 2.8 + rng() * 0.9;
    ctx.ellipse(cx, cy, rx, ry, signedRange(rng, 0.5), 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Quick hand dash
    ctx.lineWidth = 2.3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 5, cy + signedRange(rng, 1));
    ctx.quadraticCurveTo(cx, cy + signedRange(rng, 1.2), cx + 6, cy + signedRange(rng, 1));
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Draws a single character with authentic human micro-variation:
 * - Per-glyph scale, slant, rotation, and baseline offset
 * - Baseline-anchored 5-band horizontal wave warp (unique glyph shapes every time!)
 * - Ballpoint ink pooling & pressure opacity
 */
function drawOrganicGlyph(pageCtx, ch, x, y, params, rng) {
  const {
    fontSpec,
    fontSize,
    inkHex,
    alphaBase,
    isPencil,
    fineStroke,
    messiness,
    baseSlant,
    charWidth,
  } = params;

  const { canvas: sCanvas, ctx: sCtx } = getScratch();
  const originX = 64;
  const originY = 78;

  sCtx.clearRect(0, 0, SCRATCH_SIZE, SCRATCH_SIZE);
  sCtx.font = fontSpec;
  sCtx.textBaseline = 'alphabetic';
  sCtx.textAlign = 'center';
  sCtx.fillStyle = inkHex;

  // Slight pressure variation per stroke
  const pressure = Math.max(0.55, Math.min(0.98, alphaBase + signedRange(rng, isPencil ? 0.08 : 0.06)));

  sCtx.globalAlpha = pressure;
  sCtx.fillText(ch, originX, originY);

  // Subtle ballpoint ink bleed / pooling pass (kept subtle for fine ballpoint presets)
  if (!isPencil && !fineStroke) {
    sCtx.globalAlpha = pressure * 0.22;
    sCtx.fillText(ch, originX + 0.35, originY + 0.25);
  } else if (isPencil) {
    // Pencil tooth grain micro-gaps
    sCtx.globalCompositeOperation = 'destination-out';
    sCtx.fillStyle = 'rgba(0,0,0,0.35)';
    for (let g = 0; g < 6; g++) {
      sCtx.fillRect(
        originX - 18 + rng() * 36,
        originY - fontSize + rng() * (fontSize * 1.3),
        1.2,
        1.2
      );
    }
    sCtx.globalCompositeOperation = 'source-over';
  }
  sCtx.globalAlpha = 1;

  // Compute human per-instance geometric transforms
  const rot = signedRange(rng, 0.014 + messiness * 0.044);
  const slant = baseSlant + signedRange(rng, 0.018 + messiness * 0.055);
  const sx = 1 + signedRange(rng, 0.025 + messiness * 0.055);
  const sy = 1 + signedRange(rng, 0.025 + messiness * 0.065);
  const yJitter = signedRange(rng, 0.4 + messiness * 1.15);

  pageCtx.save();
  pageCtx.translate(x + charWidth * 0.5, y + yJitter);
  pageCtx.rotate(rot);
  pageCtx.transform(1, 0, slant, 1, 0, 0);
  pageCtx.scale(sx, sy);

  // Baseline-anchored strip warp: preserves baseline continuity while giving
  // stems, loops, and descenders subtly unique curvature on every occurrence.
  const topY = Math.max(4, Math.floor(originY - fontSize * 1.2));
  const bottomY = Math.min(SCRATCH_SIZE - 4, Math.ceil(originY + fontSize * 0.55));
  const bands = 5;
  const totalH = bottomY - topY;
  const bandH = Math.ceil(totalH / bands);

  const warpAmp = (0.45 + messiness * 1.35) * (rng() < 0.5 ? -1 : 1);
  const warpFreq = 0.8 + rng() * 1.1;
  const warpPhase = rng() * Math.PI * 2;

  const srcX = Math.max(0, Math.floor(originX - charWidth * 0.9 - 14));
  const srcW = Math.min(SCRATCH_SIZE - srcX, Math.ceil(charWidth * 1.8 + 28));
  const destX = srcX - originX;

  for (let b = 0; b < bands; b++) {
    const sy0 = topY + b * bandH;
    const sh = Math.min(bandH, bottomY - sy0);
    if (sh <= 0) break;
    const bandMidY = sy0 + sh * 0.5;
    const distNorm = Math.min(1.2, Math.abs(bandMidY - originY) / Math.max(12, fontSize * 0.75));
    const dx = Math.sin(warpPhase + b * warpFreq) * warpAmp * distNorm;
    pageCtx.drawImage(
      sCanvas,
      srcX,
      sy0,
      srcW,
      sh,
      destX + dx,
      sy0 - originY,
      srcW,
      sh
    );
  }

  // Occasional micro ballpoint skip (tiny paper fiber break) on fast strokes
  if (!isPencil && messiness > 0.3 && rng() < 0.22) {
    pageCtx.globalCompositeOperation = 'destination-out';
    pageCtx.fillStyle = 'rgba(0,0,0,0.28)';
    pageCtx.fillRect(
      signedRange(rng, charWidth * 0.35),
      -fontSize * (0.2 + rng() * 0.45),
      1.3,
      1.3
    );
    pageCtx.globalCompositeOperation = 'source-over';
  }

  pageCtx.restore();
}

function measureTokenTokens(measureCtx, word, preset, messiness) {
  let width = 0;
  for (let i = 0; i < word.length; i++) {
    const ch = word[i];
    const w = measureCtx.measureText(ch).width;
    let kerning = preset.letterSpacing;
    if (i > 0) {
      const pair = (word[i - 1] + ch).toLowerCase();
      if (FAST_BIGRAMS.has(pair)) {
        kerning -= 0.75 + messiness * 0.45;
      }
    }
    width += Math.max(2, w + kerning);
  }
  return width;
}

/**
 * Generates rendered Canvas pages for the supplied text and style options.
 * Returns { pages: HTMLCanvasElement[], stats: { pageCount, wordCount, charCount } }.
 */
export async function generateHandwrittenPages(text, config = {}, onProgress = null) {
  await ensureFontsLoaded();

  const preset = HANDWRITING_PRESETS[config.presetId] || HANDWRITING_PRESETS['student-notebook'];
  const paper = PAPER_SPECS[config.paperId] || PAPER_SPECS['unruled-notebook'];
  const ink = INK_PRESETS[config.inkId] || INK_PRESETS['navy-ballpoint'];

  const messiness =
    typeof config.messiness === 'number' ? Math.max(0, Math.min(1, config.messiness)) : preset.defaultMessiness;
  const seedBase = config.seed ?? hashString(`${text}|${preset.id}|${paper.id}|${ink.id}`);
  const strikeouts = config.strikeouts || 'none'; // 'none' | 'occasional'
  const scanMode = config.scanMode || 'clean'; // 'clean' | 'photo'
  const showHeaderMarks = Boolean(config.showHeaderMarks);
  const showPageNumbers = config.showPageNumbers !== false;
  const backGhosting = Boolean(config.backGhosting);

  const blocks = parseInputLines(text);
  const pages = [];

  // Offscreen measurement context
  const measureCanvas = document.createElement('canvas');
  const measureCtx = measureCanvas.getContext('2d');

  // Step 1: Build layout lines across pages so we know totalPages before final post-processing
  const layoutPages = [];
  let currentLines = [];
  let cursorY = paper.topMargin;
  const maxContentY = PAGE_HEIGHT - paper.bottomMargin;
  const lineSpacing = paper.lineHeight;

  const pushNewPage = () => {
    if (currentLines.length > 0 || layoutPages.length === 0) {
      layoutPages.push(currentLines);
    }
    currentLines = [];
    cursorY = paper.topMargin;
  };

  let wordCounter = 0;
  let nextStrikeAt = 48 + Math.floor(createRng(seedBase ^ 0x19d3)() * 55);
  const strikeRng = createRng(seedBase ^ 0x87a1);

  for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
    const block = blocks[bIdx];

    if (block.type === 'blank') {
      // Only add blank spacing if we are not at the very top of a page
      if (currentLines.length > 0) {
        cursorY += lineSpacing;
        if (cursorY > maxContentY) {
          pushNewPage();
        }
      }
      continue;
    }

    if (block.type === 'image-diagram') {
      const registry = config.imageRegistry;
      const entry =
        registry instanceof Map
          ? registry.get(block.imageId)
          : registry
            ? registry[block.imageId]
            : null;
      if (!entry || !entry.img) {
        continue;
      }

      const availWidth = PAGE_WIDTH - paper.leftMargin - paper.rightMargin;
      const maxPageH = PAGE_HEIGHT - paper.topMargin - paper.bottomMargin;
      const targetSize = computeImageDiagramSize(entry, availWidth, maxPageH);
      const sketchCanvas = renderImageAsHandSketch(
        entry.img,
        targetSize.width,
        targetSize.height,
        ink,
        messiness,
        entry.mode || 'outline',
        (seedBase + bIdx * 131 + 17) >>> 0
      );

      let startY = cursorY - 20;
      if (currentLines.length > 0 && startY + sketchCanvas.height > maxContentY) {
        pushNewPage();
        startY = cursorY - 20;
      }
      const startX = Math.max(
        paper.leftMargin,
        Math.round(paper.leftMargin + (availWidth - sketchCanvas.width) * 0.5)
      );

      currentLines.push({
        isImageDiagram: true,
        startX,
        startY,
        sketchCanvas,
      });

      const afterY = startY + sketchCanvas.height + 18;
      if (paper.ruled) {
        const k = Math.max(0, Math.ceil((afterY - paper.topMargin) / lineSpacing));
        cursorY = paper.topMargin + k * lineSpacing;
      } else {
        cursorY = afterY + 20;
      }
      if (cursorY > maxContentY) {
        pushNewPage();
      }
      continue;
    }

    if (block.type === 'diagram') {
      const diagLayout = layoutDiagramBlock(
        block.spec,
        paper.leftMargin,
        PAGE_WIDTH - paper.rightMargin,
        preset,
        messiness,
        measureCtx,
        measureTokenTokens
      );
      let startY = cursorY - 20;
      if (currentLines.length > 0 && startY + diagLayout.height > maxContentY) {
        pushNewPage();
        startY = cursorY - 20;
      }
      currentLines.push({
        isDiagram: true,
        startY,
        layout: diagLayout,
      });

      const afterY = startY + diagLayout.height + 16;
      if (paper.ruled) {
        const k = Math.max(0, Math.ceil((afterY - paper.topMargin) / lineSpacing));
        cursorY = paper.topMargin + k * lineSpacing;
      } else {
        cursorY = afterY + 20;
      }
      if (cursorY > maxContentY) {
        pushNewPage();
      }
      continue;
    }

    const isHeading = block.type === 'heading';
    const scaleFactor = isHeading ? (block.level === 1 ? 1.12 : 1.05) : 1.0;
    const fontSize = Math.round(preset.fontSize * scaleFactor);
    const fontSpec = `${preset.fontWeight} ${fontSize}px ${preset.fontFamily}`;
    measureCtx.font = fontSpec;

    let indentX = 0;
    let hangingPrefixWidth = 0;
    if (block.type === 'bullet') indentX = 36;
    else if (block.type === 'paragraph' && block.indent) indentX = block.indent;
    else if (block.type === 'hanging') {
      hangingPrefixWidth = measureTokenTokens(measureCtx, block.prefix, preset, messiness) + preset.wordSpacing;
      indentX = hangingPrefixWidth;
    } else if (block.type === 'numbered') {
      const marginFits = paper.marginLineX > 0 && block.prefix.length <= 5;
      indentX = marginFits ? 0 : measureTokenTokens(measureCtx, block.prefix + ' ', preset, messiness);
    }

    const baseStartX = paper.leftMargin + indentX;
    const continuationX =
      block.type === 'bullet'
        ? paper.leftMargin + 36
        : block.type === 'hanging'
          ? paper.leftMargin + hangingPrefixWidth
          : paper.leftMargin;
    const maxLineX = PAGE_WIDTH - paper.rightMargin;
    const words = block.text.split(/\s+/).filter(Boolean);

    let lineWords = [];
    let lineX = baseStartX;
    let isFirstLineOfBlock = true;

    const flushLine = (squeezeRatio = 1) => {
      if (cursorY > maxContentY) {
        pushNewPage();
      }
      let startX = isFirstLineOfBlock ? baseStartX : continuationX;
      if (block.centered && lineWords.length > 0) {
        const totalLineW = lineWords.reduce(
          (sum, tok) => sum + (tok.spaceBefore || 0) + (tok.typoWidth || 0) + tok.width,
          0
        );
        startX = Math.max(paper.leftMargin, Math.round((PAGE_WIDTH - totalLineW) * 0.5));
      }
      currentLines.push({
        y: cursorY,
        startX,
        words: lineWords,
        squeezeRatio,
        fontSize,
        fontSpec,
        isHeading,
        headingLevel: block.level || 0,
        doubleUnderline: Boolean(block.doubleUnderline),
        bulletOnFirst: isFirstLineOfBlock && block.type === 'bullet',
        hangingPrefix: isFirstLineOfBlock && block.type === 'hanging' ? block.prefix : null,
        marginPrefix:
          isFirstLineOfBlock && block.type === 'numbered' ? block.prefix : null,
      });
      cursorY += lineSpacing + (isHeading ? (block.level === 1 ? 8 : 4) : 0);
      lineWords = [];
      lineX = continuationX;
      isFirstLineOfBlock = false;
    };

    for (let wIdx = 0; wIdx < words.length; wIdx++) {
      let word = words[wIdx];
      wordCounter++;

      // Optional natural crossed-out typo before a regular body word
      let typoPrefix = null;
      if (
        strikeouts === 'occasional' &&
        !isHeading &&
        wordCounter >= nextStrikeAt &&
        /^[a-z]{4,8}[.,;]?$/i.test(word)
      ) {
        const candidate = makeTypoPrefix(word, strikeRng);
        if (candidate) {
          typoPrefix = candidate;
          nextStrikeAt = wordCounter + 65 + Math.floor(strikeRng() * 65);
        }
      }

      const spaceW = preset.wordSpacing + (strikeRng() - 0.5) * (2 + messiness * 3);
      const typoW = typoPrefix
        ? measureTokenTokens(measureCtx, typoPrefix, preset, messiness) + 12
        : 0;
      const wordW = measureTokenTokens(measureCtx, word, preset, messiness);
      const totalAdd = (lineWords.length > 0 ? spaceW : 0) + typoW + wordW;

      // If single giant token exceeds full line width, break it into chunks
      if (lineWords.length === 0 && totalAdd > maxLineX - lineX) {
        let chunk = '';
        for (const ch of word) {
          const nextChunk = chunk + ch;
          if (measureTokenTokens(measureCtx, nextChunk, preset, messiness) > maxLineX - lineX && chunk.length > 0) {
            lineWords.push({ text: chunk, width: measureTokenTokens(measureCtx, chunk, preset, messiness), spaceBefore: 0, typoPrefix: null });
            flushLine(1);
            chunk = ch;
          } else {
            chunk = nextChunk;
          }
        }
        if (chunk) {
          const cw = measureTokenTokens(measureCtx, chunk, preset, messiness);
          lineWords.push({ text: chunk, width: cw, spaceBefore: 0, typoPrefix: null });
          lineX += cw;
        }
        continue;
      }

      if (lineX + totalAdd > maxLineX && lineWords.length > 0) {
        // Real students gently squeeze short final words when just 2-20px over margin
        const overflow = lineX + totalAdd - maxLineX;
        if (overflow <= 20 && word.length <= 7 && !typoPrefix) {
          lineWords.push({
            text: word,
            width: wordW,
            spaceBefore: spaceW,
            typoPrefix: null,
          });
          const lineSpan = lineX + totalAdd - (isFirstLineOfBlock ? baseStartX : paper.leftMargin);
          const availSpan = maxLineX - (isFirstLineOfBlock ? baseStartX : paper.leftMargin);
          const squeeze = Math.max(0.89, availSpan / Math.max(1, lineSpan));
          flushLine(squeeze);
          continue;
        }

        flushLine(1);
        lineWords.push({
          text: word,
          width: wordW,
          spaceBefore: 0,
          typoPrefix,
          typoWidth: typoW,
        });
        lineX += typoW + wordW;
      } else {
        lineWords.push({
          text: word,
          width: wordW,
          spaceBefore: lineWords.length > 0 ? spaceW : 0,
          typoPrefix,
          typoWidth: typoW,
        });
        lineX += totalAdd;
      }
    }

    if (lineWords.length > 0) {
      flushLine(1);
    }
  }

  if (currentLines.length > 0 || layoutPages.length === 0) {
    layoutPages.push(currentLines);
  }

  // Step 2: Render each page onto high-DPI canvas
  const totalPages = layoutPages.length;

  for (let pIdx = 0; pIdx < totalPages; pIdx++) {
    if (onProgress) {
      onProgress(pIdx + 1, totalPages);
    }
    // Yield to UI event loop so page feed stays smooth
    await new Promise((r) => setTimeout(r, 0));

    const pageSeed = (seedBase + (pIdx + 1) * 7919) >>> 0;
    const rng = createRng(pageSeed);
    const canvas = document.createElement('canvas');
    canvas.width = PAGE_WIDTH;
    canvas.height = PAGE_HEIGHT;
    const ctx = canvas.getContext('2d');

    renderPaperBackground(ctx, paper.id, pageSeed, {
      showHeaderMarks,
      backGhosting,
      scanMode,
    });

    const lines = layoutPages[pIdx];
    const unruledSlopeScale = paper.ruled ? 0.14 : 1.0;
    let plainDriftAccum = 0;

    for (let lIdx = 0; lIdx < lines.length; lIdx++) {
      const line = lines[lIdx];
      const lineSeed = (pageSeed + lIdx * 104729) >>> 0;
      const lineRng = createRng(lineSeed);

      if (line.isImageDiagram) {
        ctx.drawImage(line.sketchCanvas, line.startX, line.startY);
        continue;
      }

      if (line.isDiagram) {
        renderDiagramBlock(
          ctx,
          line.layout,
          line.startY,
          ink,
          preset,
          messiness,
          measureCtx,
          drawWordString,
          lineSeed
        );
        continue;
      }

      // Unruled paper naturally has gentle line-to-line slope & spacing drift
      if (!paper.ruled && lIdx > 0) {
        plainDriftAccum += signedRange(lineRng, 1.4 + messiness * 2.2);
        plainDriftAccum = Math.max(-14, Math.min(14, plainDriftAccum));
      }

      const lineSlope = signedRange(lineRng, (0.002 + messiness * 0.0065) * unruledSlopeScale);
      const lineStartJitter = signedRange(lineRng, 2.0 + messiness * 4.5);
      const lineBaseY = line.y + preset.baselineOffset + plainDriftAccum + signedRange(lineRng, paper.ruled ? 1.2 + messiness * 1.4 : 2.5);

      // Wrist pivot arc phase & span along this line
      const wristSpan = 175 + lineRng() * 65;
      const wristAmp = (0.7 + messiness * 1.8) * (paper.ruled ? 0.72 : 1.15);

      let cursorX = line.startX + lineStartJitter;

      // Draw margin prefix (e.g. "Q1." or "1.") in left margin gutter on ruled/exam sheets
      if (line.marginPrefix) {
        const prefixW = measureTokenTokens(
          measureCtx,
          line.marginPrefix,
          preset,
          messiness
        );
        let px;
        if (paper.marginLineX > 0 && line.marginPrefix.length <= 5) {
          px = paper.marginLineX - prefixW - 14 + signedRange(lineRng, 3);
        } else {
          px = paper.leftMargin + signedRange(lineRng, 2);
        }
        const py = lineBaseY + signedRange(lineRng, 1.2);
        drawWordString(ctx, line.marginPrefix, px, py, {
          fontSpec: line.fontSpec,
          fontSize: line.fontSize,
          inkHex: ink.hex,
          alphaBase: ink.alphaBase,
          isPencil: ink.isPencil,
          fineStroke: Boolean(preset.fineStroke),
          messiness,
          baseSlant: preset.baseSlant,
          letterSpacing: preset.letterSpacing,
          measureCtx,
          squeezeRatio: 1,
        }, lineRng);

        if (!(paper.marginLineX > 0 && line.marginPrefix.length <= 5)) {
          cursorX = px + prefixW + 14;
        }
      }

      // Draw hanging label prefix (e.g. "Definition:-") at left margin
      if (line.hangingPrefix) {
        const hpX = paper.leftMargin + signedRange(lineRng, 2.5);
        const hpY = lineBaseY + signedRange(lineRng, 1.2);
        const hpW = drawWordString(ctx, line.hangingPrefix, hpX, hpY, {
          fontSpec: line.fontSpec,
          fontSize: line.fontSize,
          inkHex: ink.hex,
          alphaBase: Math.min(0.96, ink.alphaBase + 0.03),
          isPencil: ink.isPencil,
          fineStroke: Boolean(preset.fineStroke),
          messiness,
          baseSlant: preset.baseSlant,
          letterSpacing: preset.letterSpacing,
          measureCtx,
          squeezeRatio: 1,
        }, lineRng);
        drawHandUnderline(
          ctx,
          hpX,
          hpX + hpW - 14,
          hpY + 6,
          ink.hex,
          ink.alphaBase,
          lineRng,
          false,
          Boolean(preset.fineStroke)
        );
      }

      // Draw hand-drawn bullet (circled-star, dot, or dash)
      if (line.bulletOnFirst) {
        drawHandBullet(
          ctx,
          line.startX - 20,
          lineBaseY,
          line.fontSize,
          ink.hex,
          ink.alphaBase,
          lineRng,
          preset.bulletStyle || 'dot'
        );
      }

      const contentStartX = cursorX;
      let contentEndX = cursorX;

      for (let wIdx = 0; wIdx < line.words.length; wIdx++) {
        const token = line.words[wIdx];
        cursorX += token.spaceBefore * line.squeezeRatio;

        // Helper for smooth wrist-pivot arc + smooth 1D noise along the line
        const getBaselineYAt = (xPos) => {
          const relX = xPos - line.startX;
          const wristWave = Math.sin((relX / wristSpan) * Math.PI) * wristAmp * 0.65;
          const driftNoise = smoothNoise1D(relX * 0.008, lineSeed) * (0.9 + messiness * 2.2) * (paper.ruled ? 0.78 : 1.2);
          const slopeY = relX * lineSlope;
          return lineBaseY + wristWave + driftNoise + slopeY;
        };

        // Optional crossed-out typo prefix before the real word
        if (token.typoPrefix) {
          const typoStartX = cursorX;
          const typoY = getBaselineYAt(typoStartX);
          const typoWidth = drawWordString(
            ctx,
            token.typoPrefix,
            typoStartX,
            typoY,
            {
              fontSpec: line.fontSpec,
              fontSize: line.fontSize,
              inkHex: ink.hex,
              alphaBase: ink.alphaBase,
              isPencil: ink.isPencil,
              fineStroke: Boolean(preset.fineStroke),
              messiness,
              baseSlant: preset.baseSlant,
              letterSpacing: preset.letterSpacing,
              measureCtx,
              squeezeRatio: line.squeezeRatio,
            },
            lineRng
          );
          drawHandStrikeout(
            ctx,
            typoStartX,
            typoStartX + typoWidth,
            typoY - line.fontSize * 0.28,
            ink.hex,
            ink.alphaBase,
            lineRng
          );
          cursorX += typoWidth + (10 + lineRng() * 4) * line.squeezeRatio;
        }

        const wordY = getBaselineYAt(cursorX) + signedRange(lineRng, 0.4 + messiness * 0.85);
        const drawnW = drawWordString(
          ctx,
          token.text,
          cursorX,
          wordY,
          {
            fontSpec: line.fontSpec,
            fontSize: line.fontSize,
            inkHex: ink.hex,
            alphaBase: Math.min(0.96, ink.alphaBase + (line.isHeading ? 0.04 : 0)),
            isPencil: ink.isPencil,
            fineStroke: Boolean(preset.fineStroke),
            messiness,
            baseSlant: preset.baseSlant,
            letterSpacing: preset.letterSpacing,
            measureCtx,
            squeezeRatio: line.squeezeRatio,
          },
          lineRng
        );

        cursorX += drawnW;
        contentEndX = cursorX;
      }

      // Subtle hand-drawn single or double underline on headings
      if (line.isHeading && contentEndX > contentStartX + 10) {
        drawHandUnderline(
          ctx,
          contentStartX,
          contentEndX,
          lineBaseY + 7 + (contentEndX - contentStartX) * lineSlope * 0.5,
          ink.hex,
          ink.alphaBase,
          lineRng,
          Boolean(line.doubleUnderline || preset.doubleUnderline),
          Boolean(preset.fineStroke)
        );
      }
    }

    applyPaperAndInkRealism(ctx, pageSeed, {
      scanMode,
      pageNumber: pIdx + 1,
      totalPages,
      showPageNumber: showPageNumbers,
      inkHex: ink.hex,
      fontFamily: preset.fontFamily,
    });

    pages.push(canvas);
  }

  const trimmed = (text || '').trim();
  const wordCount = trimmed ? trimmed.split(/\s+/).length : 0;

  return {
    pages,
    stats: {
      pageCount: pages.length,
      wordCount,
      charCount: (text || '').length,
      presetName: preset.name,
      paperName: paper.label,
      inkName: ink.label,
    },
  };
}

function drawWordString(ctx, word, startX, baseY, opts, rng) {
  const {
    fontSpec,
    fontSize,
    inkHex,
    alphaBase,
    isPencil,
    fineStroke,
    messiness,
    baseSlant,
    letterSpacing,
    measureCtx,
    squeezeRatio,
  } = opts;

  measureCtx.font = fontSpec;
  let x = startX;

  for (let i = 0; i < word.length; i++) {
    const ch = word[i];
    const rawW = measureCtx.measureText(ch).width;
    let spacing = letterSpacing;

    if (i > 0) {
      const pair = (word[i - 1] + ch).toLowerCase();
      if (FAST_BIGRAMS.has(pair)) {
        spacing -= 0.75 + messiness * 0.45;
      }
    }

    const jitterSpacing = signedRange(rng, 0.35 + messiness * 1.1);
    const charY = baseY + signedRange(rng, 0.3 + messiness * 0.65);

    if (ch !== ' ') {
      drawOrganicGlyph(
        ctx,
        ch,
        x,
        charY,
        {
          fontSpec,
          fontSize,
          inkHex,
          alphaBase,
          isPencil,
          fineStroke,
          messiness,
          baseSlant,
          charWidth: rawW,
        },
        rng
      );
    }

    x += Math.max(2, (rawW + spacing) * squeezeRatio + jitterSpacing);
  }

  return x - startX;
}
