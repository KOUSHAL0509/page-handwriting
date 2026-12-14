import { createRng, signedRange } from './prng.js';
import { PAGE_WIDTH } from './paper-renderer.js';

/**
 * Parses node token syntax to infer shape and clean label:
 * - <label> or {label} -> diamond (decision / rule block)
 * - /label/            -> parallelogram (input / output)
 * - ((label))          -> circle
 * - (label)            -> oval (start / end)
 * - [label] or plain   -> rectangle box
 */
export function parseDiagramNode(rawToken) {
  const t = (rawToken || '').trim();
  if (!t) return { shape: 'rect', label: '' };

  if (t.startsWith('((') && t.endsWith('))') && t.length > 4) {
    return { shape: 'circle', label: t.slice(2, -2).trim() };
  }
  if (t.startsWith('<') && t.endsWith('>') && t.length > 2) {
    return { shape: 'diamond', label: t.slice(1, -1).trim() };
  }
  if (t.startsWith('{') && t.endsWith('}') && t.length > 2) {
    return { shape: 'diamond', label: t.slice(1, -1).trim() };
  }
  if (t.startsWith('/') && t.endsWith('/') && t.length > 2) {
    return { shape: 'parallelogram', label: t.slice(1, -1).trim() };
  }
  if (t.startsWith('(') && t.endsWith(')') && t.length > 2) {
    return { shape: 'oval', label: t.slice(1, -1).trim() };
  }
  if (t.startsWith('[') && t.endsWith(']') && t.length > 2) {
    return { shape: 'rect', label: t.slice(1, -1).trim() };
  }
  return { shape: 'rect', label: t };
}

/**
 * Parses a diagram block text into a structured diagram spec:
 * Modes supported:
 *  - "flow:" or single-line "A -> B -> C" -> horizontal flow
 *  - "vertical:" or multi-line "A\n-> B\n-> C" / "A -> B\n-> C" -> vertical flow
 *  - "tree:" -> root line followed by indented or "-" child branches
 *  - "cycle:" -> "A -> B -> C -> D" drawn in a circular loop
 */
export function parseDiagramSpec(rawLines) {
  const lines = rawLines.map((l) => l.trimEnd()).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return null;

  let mode = 'auto';
  let contentLines = [...lines];

  const firstLower = contentLines[0].trim().toLowerCase();
  if (/^(flow|horizontal)\s*:$/.test(firstLower)) {
    mode = 'horizontal';
    contentLines.shift();
  } else if (/^(vertical|flowchart|top-down)\s*:$/.test(firstLower)) {
    mode = 'vertical';
    contentLines.shift();
  } else if (/^tree\s*:$/.test(firstLower)) {
    mode = 'tree';
    contentLines.shift();
  } else if (/^cycle\s*:$/.test(firstLower)) {
    mode = 'cycle';
    contentLines.shift();
  } else if (/^(box|callout)\s*:$/.test(firstLower)) {
    mode = 'box';
    contentLines.shift();
  }

  if (contentLines.length === 0) return null;

  const arrowSplitRegex = /\s*(?:-->|->|=>|→)\s*/;

  if (mode === 'tree') {
    const rootRaw = contentLines[0].trim();
    const children = [];
    for (let i = 1; i < contentLines.length; i++) {
      const cleaned = contentLines[i].trim().replace(/^[-*•|├└]+\s*/, '');
      if (cleaned) children.push(parseDiagramNode(cleaned));
    }
    if (children.length === 0 && arrowSplitRegex.test(rootRaw)) {
      const parts = rootRaw.split(arrowSplitRegex).filter(Boolean);
      return {
        kind: 'tree',
        root: parseDiagramNode(parts[0]),
        children: parts.slice(1).map(parseDiagramNode),
      };
    }
    return {
      kind: 'tree',
      root: parseDiagramNode(rootRaw),
      children,
    };
  }

  if (mode === 'cycle') {
    const joined = contentLines.join(' -> ');
    const parts = joined.split(arrowSplitRegex).filter(Boolean).slice(0, 6);
    return {
      kind: 'cycle',
      nodes: parts.map(parseDiagramNode),
    };
  }

  if (mode === 'box') {
    return {
      kind: 'box',
      lines: contentLines.map((l) => l.trim()),
    };
  }

  // Check if content contains tree-like branch lines (e.g. "Root" followed by "- Child1", "- Child2")
  if (
    mode === 'auto' &&
    contentLines.length >= 3 &&
    !arrowSplitRegex.test(contentLines[0]) &&
    contentLines.slice(1).every((l) => /^\s*[-*•]/.test(l))
  ) {
    return {
      kind: 'tree',
      root: parseDiagramNode(contentLines[0].trim()),
      children: contentLines.slice(1).map((l) => parseDiagramNode(l.trim().replace(/^[-*•]\s*/, ''))),
    };
  }

  // Single-line arrow sequence -> horizontal if <= 4 nodes, else vertical
  if (contentLines.length === 1) {
    const parts = contentLines[0].split(arrowSplitRegex).filter(Boolean);
    if (parts.length >= 2) {
      const chosenKind =
        mode === 'vertical' ? 'vertical' : parts.length <= 4 ? 'horizontal' : 'vertical';
      return {
        kind: chosenKind,
        nodes: parts.map(parseDiagramNode),
      };
    }
    return {
      kind: 'box',
      lines: [contentLines[0].trim()],
    };
  }

  // Multi-line vertical flow (lines separated by newlines or "->")
  if (mode === 'horizontal') {
    const parts = contentLines.join(' -> ').split(arrowSplitRegex).filter(Boolean);
    return {
      kind: 'horizontal',
      nodes: parts.slice(0, 4).map(parseDiagramNode),
    };
  }

  const verticalNodes = [];
  for (const line of contentLines) {
    const stripped = line.trim().replace(/^(?:-->|->|=>|→|↓|\|)\s*/, '');
    if (!stripped) continue;
    if (arrowSplitRegex.test(stripped)) {
      for (const p of stripped.split(arrowSplitRegex)) {
        if (p.trim()) verticalNodes.push(parseDiagramNode(p));
      }
    } else {
      verticalNodes.push(parseDiagramNode(stripped));
    }
  }
  return {
    kind: 'vertical',
    nodes: verticalNodes,
  };
}

/**
 * Draws an organic hand-sketched line segment with subtle wobble and natural pen bow.
 */
export function drawSketchLine(ctx, x1, y1, x2, y2, inkHex, alpha, rng, messiness = 0.5, lineWidth = 1.8) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 1) return;

  const nx = -dy / len;
  const ny = dx / len;
  const segments = Math.max(3, Math.min(18, Math.round(len / 24)));
  const wobbleMag = 0.75 + messiness * 1.9;
  const bowMag = signedRange(rng, 0.8 + messiness * 2.2);

  // Subtle hand overshoot at start/end for authentic ballpoint sketch feel
  const overStart = rng() < 0.55 ? rng() * 2.5 : -rng() * 1.2;
  const overEnd = rng() < 0.6 ? rng() * 3.0 : -rng() * 1.0;
  const ux = dx / len;
  const uy = dy / len;

  const pts = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const baseDist =
      i === 0 ? -overStart : i === segments ? len + overEnd : t * len;
    const bow = Math.sin(t * Math.PI) * bowMag;
    const jitter = i === 0 || i === segments ? signedRange(rng, 0.8) : signedRange(rng, wobbleMag);
    pts.push({
      x: x1 + ux * baseDist + nx * (bow + jitter),
      y: y1 + uy * baseDist + ny * (bow + jitter),
    });
  }

  ctx.save();
  ctx.strokeStyle = inkHex;
  ctx.globalAlpha = Math.max(0.55, Math.min(0.95, alpha + signedRange(rng, 0.05)));
  ctx.lineWidth = lineWidth + signedRange(rng, 0.25);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i].x + pts[i + 1].x) * 0.5;
    const my = (pts[i].y + pts[i + 1].y) * 0.5;
    ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
  }
  ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
  ctx.stroke();
  ctx.restore();
}

export function drawSketchRect(ctx, x, y, w, h, inkHex, alpha, rng, messiness, lw) {
  const tl = { x: x + signedRange(rng, 1.5), y: y + signedRange(rng, 1.5) };
  const tr = { x: x + w + signedRange(rng, 1.5), y: y + signedRange(rng, 1.5) };
  const br = { x: x + w + signedRange(rng, 1.5), y: y + h + signedRange(rng, 1.5) };
  const bl = { x: x + signedRange(rng, 1.5), y: y + h + signedRange(rng, 1.5) };

  drawSketchLine(ctx, tl.x, tl.y, tr.x, tr.y, inkHex, alpha, rng, messiness, lw);
  drawSketchLine(ctx, tr.x, tr.y, br.x, br.y, inkHex, alpha, rng, messiness, lw);
  drawSketchLine(ctx, br.x, br.y, bl.x, bl.y, inkHex, alpha, rng, messiness, lw);
  drawSketchLine(ctx, bl.x, bl.y, tl.x, tl.y, inkHex, alpha, rng, messiness, lw);
}

export function drawSketchParallelogram(ctx, x, y, w, h, inkHex, alpha, rng, messiness, lw) {
  const skew = Math.min(26, Math.max(14, h * 0.28));
  const tl = { x: x + skew + signedRange(rng, 1.5), y: y + signedRange(rng, 1.5) };
  const tr = { x: x + w + signedRange(rng, 1.5), y: y + signedRange(rng, 1.5) };
  const br = { x: x + w - skew + signedRange(rng, 1.5), y: y + h + signedRange(rng, 1.5) };
  const bl = { x: x + signedRange(rng, 1.5), y: y + h + signedRange(rng, 1.5) };

  drawSketchLine(ctx, tl.x, tl.y, tr.x, tr.y, inkHex, alpha, rng, messiness, lw);
  drawSketchLine(ctx, tr.x, tr.y, br.x, br.y, inkHex, alpha, rng, messiness, lw);
  drawSketchLine(ctx, br.x, br.y, bl.x, bl.y, inkHex, alpha, rng, messiness, lw);
  drawSketchLine(ctx, bl.x, bl.y, tl.x, tl.y, inkHex, alpha, rng, messiness, lw);
}

export function drawSketchDiamond(ctx, cx, cy, w, h, inkHex, alpha, rng, messiness, lw) {
  const top = { x: cx + signedRange(rng, 2), y: cy - h * 0.5 + signedRange(rng, 2) };
  const right = { x: cx + w * 0.5 + signedRange(rng, 2), y: cy + signedRange(rng, 2) };
  const bottom = { x: cx + signedRange(rng, 2), y: cy + h * 0.5 + signedRange(rng, 2) };
  const left = { x: cx - w * 0.5 + signedRange(rng, 2), y: cy + signedRange(rng, 2) };

  drawSketchLine(ctx, top.x, top.y, right.x, right.y, inkHex, alpha, rng, messiness, lw);
  drawSketchLine(ctx, right.x, right.y, bottom.x, bottom.y, inkHex, alpha, rng, messiness, lw);
  drawSketchLine(ctx, bottom.x, bottom.y, left.x, left.y, inkHex, alpha, rng, messiness, lw);
  drawSketchLine(ctx, left.x, left.y, top.x, top.y, inkHex, alpha, rng, messiness, lw);
}

export function drawSketchOval(ctx, cx, cy, rx, ry, inkHex, alpha, rng, messiness, lw) {
  ctx.save();
  ctx.strokeStyle = inkHex;
  ctx.globalAlpha = alpha;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.beginPath();

  const steps = 28;
  const phase = rng() * Math.PI * 2;
  const wobble = 1.1 + messiness * 2.1;
  // Slightly overshoot end angle to mimic natural hand closing a loop
  const totalAngle = Math.PI * 2 + 0.14;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const ang = t * totalAngle;
    const rNoise = Math.sin(ang * 3 + phase) * wobble + signedRange(rng, 0.7);
    const px = cx + Math.cos(ang) * (rx + rNoise);
    const py = cy + Math.sin(ang) * (ry + rNoise * 0.85);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();
  ctx.restore();
}

export function drawSketchArrowHead(ctx, tipX, tipY, angle, inkHex, alpha, rng, messiness, lw) {
  const headLen = 10 + rng() * 4;
  const spread1 = 0.44 + signedRange(rng, 0.08 + messiness * 0.08);
  const spread2 = 0.46 + signedRange(rng, 0.08 + messiness * 0.08);

  const xA = tipX - Math.cos(angle - spread1) * headLen;
  const yA = tipY - Math.sin(angle - spread1) * headLen;
  const xB = tipX - Math.cos(angle + spread2) * headLen;
  const yB = tipY - Math.sin(angle + spread2) * headLen;

  drawSketchLine(ctx, xA, yA, tipX, tipY, inkHex, alpha, rng, messiness * 0.6, lw);
  drawSketchLine(ctx, xB, yB, tipX, tipY, inkHex, alpha, rng, messiness * 0.6, lw);
}

export function drawSketchArrow(ctx, x1, y1, x2, y2, inkHex, alpha, rng, messiness, lw) {
  drawSketchLine(ctx, x1, y1, x2, y2, inkHex, alpha, rng, messiness, lw);
  const angle = Math.atan2(y2 - y1, x2 - x1);
  drawSketchArrowHead(ctx, x2, y2, angle, inkHex, alpha, rng, messiness, lw);
}

export function drawSketchCurvedArrow(ctx, x1, y1, cx, cy, x2, y2, inkHex, alpha, rng, messiness, lw) {
  ctx.save();
  ctx.strokeStyle = inkHex;
  ctx.globalAlpha = alpha;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x1 + signedRange(rng, 1), y1 + signedRange(rng, 1));
  ctx.quadraticCurveTo(
    cx + signedRange(rng, 2 + messiness * 3),
    cy + signedRange(rng, 2 + messiness * 3),
    x2,
    y2
  );
  ctx.stroke();
  ctx.restore();

  const angle = Math.atan2(y2 - cy, x2 - cx);
  drawSketchArrowHead(ctx, x2, y2, angle, inkHex, alpha, rng, messiness, lw);
}

function wrapDiagramText(measureCtx, label, maxWidth, preset, messiness, measureWordFn) {
  const words = (label || '').split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines = [];
  let curr = [];
  let currW = 0;
  const spaceW = Math.max(8, preset.wordSpacing * 0.85);

  for (const w of words) {
    const ww = measureWordFn(measureCtx, w, preset, messiness);
    if (curr.length > 0 && currW + spaceW + ww > maxWidth) {
      lines.push(curr.join(' '));
      curr = [w];
      currW = ww;
    } else {
      currW += (curr.length > 0 ? spaceW : 0) + ww;
      curr.push(w);
    }
  }
  if (curr.length > 0) lines.push(curr.join(' '));
  return lines;
}

/**
 * Computes layout geometry and exact vertical height for a parsed diagram so
 * pagination keeps the entire diagram intact on one page.
 */
export function layoutDiagramBlock(spec, areaLeft, areaRight, preset, messiness, measureCtx, measureWordFn) {
  const availWidth = areaRight - areaLeft;
  const diagFontSize = Math.max(22, Math.round(preset.fontSize * 0.88));
  const diagFontSpec = `${preset.fontWeight} ${diagFontSize}px ${preset.fontFamily}`;
  const lineStep = Math.round(diagFontSize * 1.18);
  measureCtx.font = diagFontSpec;

  const measureTextW = (str) => {
    const words = str.split(/\s+/).filter(Boolean);
    let w = 0;
    words.forEach((word, idx) => {
      w += measureWordFn(measureCtx, word, preset, messiness);
      if (idx > 0) w += preset.wordSpacing * 0.85;
    });
    return w;
  };

  if (spec.kind === 'horizontal') {
    const nodes = spec.nodes;
    const n = nodes.length;
    const arrowGap = n <= 2 ? 78 : n === 3 ? 62 : 44;
    const totalArrowW = arrowGap * Math.max(0, n - 1);
    const maxBudgetW = Math.min(availWidth - 16, 980);
    const availNodesW = maxBudgetW - totalArrowW;

    // Give diamonds a bit more room than short label boxes
    const weights = nodes.map((nd) => {
      const rawW = measureTextW(nd.label);
      const base = nd.shape === 'diamond' ? Math.max(150, Math.min(310, rawW * 0.85 + 80)) : Math.max(115, Math.min(240, rawW + 56));
      return base;
    });
    const sumWeights = weights.reduce((a, b) => a + b, 0);
    const scale = sumWeights > availNodesW ? availNodesW / sumWeights : 1;

    const placed = [];
    let maxHeight = 76;

    for (let i = 0; i < n; i++) {
      const nd = nodes[i];
      const boxW = Math.round(weights[i] * scale);
      const innerTextW = nd.shape === 'diamond' ? Math.max(76, boxW * 0.56) : Math.max(70, boxW - 34);
      const lines = wrapDiagramText(measureCtx, nd.label, innerTextW, preset, messiness, measureWordFn);
      const textH = lines.length * lineStep;
      const boxH = nd.shape === 'diamond' ? Math.max(126, textH + 74) : Math.max(66, textH + 28);
      if (boxH > maxHeight) maxHeight = boxH;
      placed.push({ ...nd, w: boxW, h: boxH, lines });
    }

    const totalW = placed.reduce((s, p) => s + p.w, 0) + totalArrowW;
    let curX = areaLeft + Math.max(0, Math.round((availWidth - totalW) * 0.5));
    for (const p of placed) {
      p.x = curX;
      curX += p.w + arrowGap;
    }

    return {
      kind: 'horizontal',
      placed,
      arrowGap,
      height: maxHeight + 40,
      diagFontSize,
      diagFontSpec,
      lineStep,
    };
  }

  if (spec.kind === 'vertical') {
    const arrowGap = 44;
    const placed = [];
    let totalH = 24;

    for (const nd of spec.nodes) {
      const maxTextW = nd.shape === 'diamond' ? 240 : Math.min(440, availWidth * 0.58);
      const lines = wrapDiagramText(measureCtx, nd.label, maxTextW, preset, messiness, measureWordFn);
      const textW = Math.max(...lines.map(measureTextW), 60);
      const boxW =
        nd.shape === 'diamond'
          ? Math.max(190, Math.min(availWidth * 0.72, textW * 1.48 + 70))
          : Math.max(160, Math.min(availWidth * 0.72, textW + 58));
      const boxH =
        nd.shape === 'diamond'
          ? Math.max(110, lines.length * lineStep + 64)
          : Math.max(62, lines.length * lineStep + 26);

      placed.push({
        ...nd,
        w: Math.round(boxW),
        h: Math.round(boxH),
        lines,
        x: Math.round(areaLeft + (availWidth - boxW) * 0.5),
        offsetY: totalH,
      });
      totalH += boxH + arrowGap;
    }

    return {
      kind: 'vertical',
      placed,
      arrowGap,
      height: totalH - arrowGap + 26,
      diagFontSize,
      diagFontSpec,
      lineStep,
    };
  }

  if (spec.kind === 'tree') {
    const rootMaxW = Math.min(340, availWidth * 0.52);
    const rootLines = wrapDiagramText(measureCtx, spec.root.label, rootMaxW, preset, messiness, measureWordFn);
    const rootTextW = Math.max(...rootLines.map(measureTextW), 80);
    const rootW = Math.round(Math.max(160, Math.min(availWidth * 0.65, rootTextW + 56)));
    const rootH = Math.round(Math.max(60, rootLines.length * lineStep + 26));
    const rootNode = {
      ...spec.root,
      w: rootW,
      h: rootH,
      lines: rootLines,
      x: Math.round(areaLeft + (availWidth - rootW) * 0.5),
      offsetY: 16,
    };

    const children = spec.children;
    const m = Math.max(1, children.length);
    const gap = m <= 3 ? 28 : 18;
    const childBudgetW = (availWidth - 20 - gap * (m - 1)) / m;
    const placedChildren = [];
    let maxChildH = 60;

    for (const ch of children) {
      const cw = Math.round(Math.min(240, Math.max(105, childBudgetW)));
      const lines = wrapDiagramText(measureCtx, ch.label, Math.max(68, cw - 28), preset, messiness, measureWordFn);
      const chH = Math.round(Math.max(58, lines.length * lineStep + 24));
      if (chH > maxChildH) maxChildH = chH;
      placedChildren.push({ ...ch, w: cw, h: chH, lines });
    }

    const totalChildrenW = placedChildren.reduce((s, c) => s + c.w, 0) + gap * (m - 1);
    let cx = areaLeft + Math.max(0, Math.round((availWidth - totalChildrenW) * 0.5));
    const childOffsetY = 16 + rootH + 64;
    for (const c of placedChildren) {
      c.x = cx;
      c.offsetY = childOffsetY;
      cx += c.w + gap;
    }

    return {
      kind: 'tree',
      rootNode,
      placedChildren,
      height: childOffsetY + maxChildH + 28,
      diagFontSize,
      diagFontSpec,
      lineStep,
    };
  }

  if (spec.kind === 'cycle') {
    const nodes = spec.nodes;
    const count = Math.max(2, nodes.length);
    const radiusX = Math.min(260, availWidth * 0.32);
    const radiusY = count <= 3 ? 115 : 138;
    const centerX = areaLeft + availWidth * 0.5;
    const topOffset = 22;
    const placed = [];

    let maxBoxH = 64;
    for (let i = 0; i < count; i++) {
      const nd = nodes[i];
      const ang = -Math.PI / 2 + (i * Math.PI * 2) / count;
      const lines = wrapDiagramText(measureCtx, nd.label, 140, preset, messiness, measureWordFn);
      const tw = Math.max(...lines.map(measureTextW), 60);
      const w = Math.round(Math.max(115, Math.min(185, tw + 42)));
      const h = Math.round(Math.max(54, lines.length * lineStep + 22));
      if (h > maxBoxH) maxBoxH = h;
      placed.push({
        ...nd,
        w,
        h,
        lines,
        cx: centerX + Math.cos(ang) * radiusX,
        cy: topOffset + maxBoxH * 0.5 + radiusY + Math.sin(ang) * radiusY,
      });
    }

    return {
      kind: 'cycle',
      placed,
      centerX,
      centerY: topOffset + maxBoxH * 0.5 + radiusY,
      height: radiusY * 2 + maxBoxH + 54,
      diagFontSize,
      diagFontSpec,
      lineStep,
    };
  }

  // Fallback 'box': hand-drawn callout box around wrapped lines
  const maxBoxTextW = Math.min(620, availWidth - 84);
  const allWrapped = [];
  for (const rawLine of spec.lines) {
    allWrapped.push(...wrapDiagramText(measureCtx, rawLine, maxBoxTextW, preset, messiness, measureWordFn));
  }
  const maxLineW = Math.max(...allWrapped.map(measureTextW), 140);
  const boxW = Math.round(Math.min(availWidth - 24, maxLineW + 64));
  const boxH = Math.round(Math.max(68, allWrapped.length * lineStep + 34));
  return {
    kind: 'box',
    x: Math.round(areaLeft + (availWidth - boxW) * 0.5),
    w: boxW,
    h: boxH,
    lines: allWrapped,
    height: boxH + 34,
    diagFontSize,
    diagFontSpec,
    lineStep,
  };
}

function drawShapeWithText(ctx, shapeObj, topY, layout, ink, preset, messiness, measureCtx, drawWordFn, rng) {
  const { x, w, h, shape, lines } = shapeObj;
  const lw = preset.fineStroke ? 1.55 : 2.05;
  const alpha = ink.alphaBase;
  const cx = x + w * 0.5;
  const cy = topY + h * 0.5;

  if (shape === 'diamond') {
    drawSketchDiamond(ctx, cx, cy, w, h, ink.hex, alpha, rng, messiness, lw);
  } else if (shape === 'parallelogram') {
    drawSketchParallelogram(ctx, x, topY, w, h, ink.hex, alpha, rng, messiness, lw);
  } else if (shape === 'oval') {
    drawSketchOval(ctx, cx, cy, w * 0.5, h * 0.5, ink.hex, alpha, rng, messiness, lw);
  } else if (shape === 'circle') {
    const r = Math.max(w, h) * 0.5;
    drawSketchOval(ctx, cx, cy, r, r, ink.hex, alpha, rng, messiness, lw);
  } else {
    drawSketchRect(ctx, x, topY, w, h, ink.hex, alpha, rng, messiness, lw);
  }

  // Draw handwritten label centered vertically & horizontally inside shape
  measureCtx.font = layout.diagFontSpec;
  const totalTextH = lines.length * layout.lineStep;
  let lineY = cy - totalTextH * 0.5 + layout.diagFontSize * 0.82;

  for (const lineStr of lines) {
    const words = lineStr.split(/\s+/).filter(Boolean);
    const spaceW = Math.max(8, preset.wordSpacing * 0.85);
    let lineW = 0;
    const wordWidths = words.map((wd) => {
      let ww = 0;
      for (let i = 0; i < wd.length; i++) {
        ww += Math.max(2, measureCtx.measureText(wd[i]).width + preset.letterSpacing);
      }
      return ww;
    });
    for (let i = 0; i < wordWidths.length; i++) {
      lineW += wordWidths[i] + (i > 0 ? spaceW : 0);
    }

    let wx = cx - lineW * 0.5 + signedRange(rng, 1.5);
    for (let i = 0; i < words.length; i++) {
      const wy = lineY + signedRange(rng, 1.0 + messiness * 1.1);
      const drawn = drawWordFn(
        ctx,
        words[i],
        wx,
        wy,
        {
          fontSpec: layout.diagFontSpec,
          fontSize: layout.diagFontSize,
          inkHex: ink.hex,
          alphaBase: ink.alphaBase,
          isPencil: ink.isPencil,
          fineStroke: Boolean(preset.fineStroke),
          messiness,
          baseSlant: preset.baseSlant,
          letterSpacing: preset.letterSpacing,
          measureCtx,
          squeezeRatio: 1,
        },
        rng
      );
      wx += drawn + spaceW;
    }
    lineY += layout.lineStep;
  }
}

export function renderDiagramBlock(ctx, layout, startY, ink, preset, messiness, measureCtx, drawWordFn, seed) {
  const rng = createRng(seed);
  const lw = preset.fineStroke ? 1.55 : 2.05;

  if (layout.kind === 'horizontal') {
    const midY = startY + layout.height * 0.5;
    for (let i = 0; i < layout.placed.length; i++) {
      const p = layout.placed[i];
      const topY = Math.round(midY - p.h * 0.5 + signedRange(rng, 2));
      drawShapeWithText(ctx, p, topY, layout, ink, preset, messiness, measureCtx, drawWordFn, rng);

      if (i < layout.placed.length - 1) {
        const nextP = layout.placed[i + 1];
        const x1 = p.x + p.w + (p.shape === 'parallelogram' ? -10 : 3);
        const x2 = nextP.x + (nextP.shape === 'parallelogram' ? 10 : -4);
        const y1 = midY + signedRange(rng, 2.5);
        const y2 = midY + signedRange(rng, 2.5);
        drawSketchArrow(ctx, x1, y1, x2, y2, ink.hex, ink.alphaBase, rng, messiness, lw);
      }
    }
    return;
  }

  if (layout.kind === 'vertical') {
    for (let i = 0; i < layout.placed.length; i++) {
      const p = layout.placed[i];
      const topY = startY + p.offsetY;
      drawShapeWithText(ctx, p, topY, layout, ink, preset, messiness, measureCtx, drawWordFn, rng);

      if (i < layout.placed.length - 1) {
        const nextP = layout.placed[i + 1];
        const x1 = p.x + p.w * 0.5 + signedRange(rng, 2);
        const y1 = topY + p.h + 3;
        const x2 = nextP.x + nextP.w * 0.5 + signedRange(rng, 2);
        const y2 = startY + nextP.offsetY - 4;
        drawSketchArrow(ctx, x1, y1, x2, y2, ink.hex, ink.alphaBase, rng, messiness, lw);
      }
    }
    return;
  }

  if (layout.kind === 'tree') {
    const root = layout.rootNode;
    const rootY = startY + root.offsetY;
    drawShapeWithText(ctx, root, rootY, layout, ink, preset, messiness, measureCtx, drawWordFn, rng);

    const rootMidX = root.x + root.w * 0.5;
    const rootBottomY = rootY + root.h + 2;
    const branchY = rootBottomY + 26;

    if (layout.placedChildren.length === 1) {
      const c = layout.placedChildren[0];
      const cTopY = startY + c.offsetY;
      drawShapeWithText(ctx, c, cTopY, layout, ink, preset, messiness, measureCtx, drawWordFn, rng);
      drawSketchArrow(ctx, rootMidX, rootBottomY, c.x + c.w * 0.5, cTopY - 4, ink.hex, ink.alphaBase, rng, messiness, lw);
      return;
    }

    // Stem down from root to horizontal distributor bar
    drawSketchLine(ctx, rootMidX, rootBottomY, rootMidX, branchY, ink.hex, ink.alphaBase, rng, messiness, lw);
    const firstChild = layout.placedChildren[0];
    const lastChild = layout.placedChildren[layout.placedChildren.length - 1];
    const barLeft = firstChild.x + firstChild.w * 0.5;
    const barRight = lastChild.x + lastChild.w * 0.5;
    drawSketchLine(ctx, barLeft, branchY, barRight, branchY, ink.hex, ink.alphaBase, rng, messiness, lw);

    for (const c of layout.placedChildren) {
      const cTopY = startY + c.offsetY;
      const cx = c.x + c.w * 0.5;
      drawSketchArrow(ctx, cx, branchY, cx, cTopY - 4, ink.hex, ink.alphaBase, rng, messiness, lw);
      drawShapeWithText(ctx, c, cTopY, layout, ink, preset, messiness, measureCtx, drawWordFn, rng);
    }
    return;
  }

  if (layout.kind === 'cycle') {
    const nodes = layout.placed;
    for (let i = 0; i < nodes.length; i++) {
      const nd = nodes[i];
      const topY = startY + (nd.cy - nd.h * 0.5);
      const boxObj = { ...nd, x: nd.cx - nd.w * 0.5 };
      drawShapeWithText(ctx, boxObj, topY, layout, ink, preset, messiness, measureCtx, drawWordFn, rng);

      const next = nodes[(i + 1) % nodes.length];
      const dx = next.cx - nd.cx;
      const dy = next.cy - nd.cy;
      const dist = Math.max(1, Math.hypot(dx, dy));
      const ux = dx / dist;
      const uy = dy / dist;

      const tOut = Math.min(
        (nd.w * 0.5 + 6) / Math.max(0.01, Math.abs(ux)),
        (nd.h * 0.5 + 6) / Math.max(0.01, Math.abs(uy))
      );
      const tIn = Math.min(
        (next.w * 0.5 + 7) / Math.max(0.01, Math.abs(ux)),
        (next.h * 0.5 + 7) / Math.max(0.01, Math.abs(uy))
      );

      const x1 = nd.cx + ux * tOut;
      const y1 = startY + nd.cy + uy * tOut;
      const x2 = next.cx - ux * tIn;
      const y2 = startY + next.cy - uy * tIn;

      // Push control point gently outward from cycle center
      const midX = (x1 + x2) * 0.5;
      const midY = (y1 + y2) * 0.5;
      const outX = midX - layout.centerX;
      const outY = midY - (startY + layout.centerY);
      const outLen = Math.max(1, Math.hypot(outX, outY));
      const ctrlX = midX + (outX / outLen) * 26;
      const ctrlY = midY + (outY / outLen) * 26;

      drawSketchCurvedArrow(ctx, x1, y1, ctrlX, ctrlY, x2, y2, ink.hex, ink.alphaBase, rng, messiness, lw);
    }
    return;
  }

  // Fallback 'box'
  const boxObj = {
    x: layout.x,
    w: layout.w,
    h: layout.h,
    shape: 'rect',
    lines: layout.lines,
  };
  drawShapeWithText(ctx, boxObj, startY + 14, layout, ink, preset, messiness, measureCtx, drawWordFn, rng);
}
