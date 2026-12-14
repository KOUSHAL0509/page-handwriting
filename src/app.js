import {
  HANDWRITING_PRESETS,
  INK_PRESETS,
  ensureFontsLoaded,
  generateHandwrittenPages,
} from './handwriting-engine.js';
import { PAPER_SPECS } from './paper-renderer.js';
import {
  downloadAllCanvasesAsPdf,
  downloadCanvasAsPng,
} from './pdf-exporter.js';

const DIAGRAM_TEMPLATES = {
  ipo: `/Input/ -> <set of rules to obtain the expected output from the given input> -> /Output/`,
  vertical: `vertical:
(Start)
[Read Input N]
<Is N > 0?>
[Calculate Result]
(End)`,
  tree: `tree:
Algorithm Analysis
- Priori Analysis
- Posteriori Analysis
- Space Complexity`,
  cycle: `cycle:
Plan -> Design -> Build -> Test`,
  box: `box:
Time Complexity: O(n log n)
Space Complexity: O(n)`,
};

const SAMPLES = {
  algorithms: `Unit I
Introduction to Algorithm:-
Definition:- An algorithm is a sequence of unambiguous instructions for solving a problem.

(*) It is a step by step procedure with the input to solve the problem in a finite amount of time to obtain the required output.

[diagram]
/Input/ -> <set of rules to obtain the expected output from the given input> -> /Output/
[/diagram]

Uses of Algorithm:-
Computer Science, Mathematics, Operations Research, AI, Data Science.

Characteristics of an Algorithm:-
(*) Clear and unambiguous
(*) Well-defined Inputs
(*) Well-defined Outputs
(*) Finite-ness
(*) Language Independent

Properties of Algorithm:-
(*) It should terminate after a finite time
(*) It should produce at least one output
(*) It should take zero or more input
(*) It should be deterministic means giving the same output for the same input case.`,

  biology: `# Cellular Respiration

Cellular respiration is the process by which living cells break down glucose in the presence of oxygen to release usable energy in the form of ATP.

- Glycolysis occurs in the cytoplasm and splits one glucose molecule into two pyruvate molecules.
- The Krebs cycle takes place inside the mitochondrial matrix and generates NADH and FADH2.
- The electron transport chain produces the majority of ATP across the inner membrane.

Overall Equation:
C6H12O6 + 6O2 -> 6CO2 + 6H2O + Energy (ATP)`,

  exam: `Q1. Explain two major causes of the Industrial Revolution in Britain.
Ans: First, Britain had abundant accessible coal and iron deposits close to waterways, which powered early steam engines and factories. Second, the Agricultural Revolution freed up labor and increased food production, allowing urban populations to grow rapidly.

Q2. Why did canals and railways accelerate economic growth?
Ans: Canals and steam railways dramatically reduced the cost and time needed to transport raw materials and finished goods between mining towns, ports, and industrial cities.`,

  essay: `Consistency Over Intensity

Good habits rarely feel dramatic while we are building them. Writing a single page of notes, reviewing one chapter before dinner, or practicing a difficult concept for twenty minutes rarely changes anything overnight. Yet over the course of a semester, those quiet daily efforts compound in ways that last-minute cramming never can.

When we focus on showing up steadily instead of waiting for sudden bursts of motivation, studying stops feeling like an emergency and starts becoming second nature.`,
};

const state = {
  presetId: 'student-notebook',
  paperId: 'unruled-notebook',
  inkId: 'navy-ballpoint',
  messiness: 0.48,
  strikeouts: 'none',
  scanMode: 'clean',
  backGhosting: true,
  showHeaderMarks: false,
  showPageNumbers: true,
  isGenerating: false,
};

const dom = {
  sidebar: document.getElementById('sidebar'),
  sidebarBackdrop: document.getElementById('sidebar-backdrop'),
  openSidebarBtn: document.getElementById('open-sidebar-btn'),
  closeSidebarBtn: document.getElementById('close-sidebar-btn'),
  mobileStyleBtn: document.getElementById('mobile-style-btn'),
  newChatBtn: document.getElementById('new-chat-btn'),
  presetList: document.getElementById('preset-list'),
  paperList: document.getElementById('paper-list'),
  inkList: document.getElementById('ink-list'),
  messinessSlider: document.getElementById('messiness-slider'),
  messinessValue: document.getElementById('messiness-value'),
  backGhostingToggle: document.getElementById('back-ghosting-toggle'),
  strikeoutsToggle: document.getElementById('strikeouts-toggle'),
  scanModeToggle: document.getElementById('scan-mode-toggle'),
  headerMarksToggle: document.getElementById('header-marks-toggle'),
  pageNumbersToggle: document.getElementById('page-numbers-toggle'),
  activeConfigPill: document.getElementById('active-config-pill'),
  chatFeed: document.getElementById('chat-feed'),
  welcomeView: document.getElementById('welcome-view'),
  chatForm: document.getElementById('chat-form'),
  textInput: document.getElementById('text-input'),
  textStats: document.getElementById('text-stats'),
  openDiagramBtn: document.getElementById('open-diagram-btn'),
  diagramPanel: document.getElementById('diagram-panel'),
  closeDiagramBtn: document.getElementById('close-diagram-btn'),
  diagramTemplateRow: document.getElementById('diagram-template-row'),
  diagramEditor: document.getElementById('diagram-editor'),
  insertDiagramBtn: document.getElementById('insert-diagram-btn'),
  clearInputBtn: document.getElementById('clear-input-btn'),
  generateBtn: document.getElementById('generate-btn'),
  lightbox: document.getElementById('lightbox'),
  lightboxImg: document.getElementById('lightbox-img'),
  lightboxLabel: document.getElementById('lightbox-page-label'),
  lightboxPrev: document.getElementById('lightbox-prev'),
  lightboxNext: document.getElementById('lightbox-next'),
  lightboxDownloadPng: document.getElementById('lightbox-download-png'),
  lightboxClose: document.getElementById('lightbox-close'),
};

let lightboxState = {
  canvases: [],
  dataUrls: [],
  index: 0,
};

function setSidebarOpen(open) {
  dom.sidebar.classList.toggle('open', open);
  dom.sidebarBackdrop.hidden = !open;
}

function getMessinessLabel(val) {
  if (val <= 0.28) return 'Neat';
  if (val <= 0.58) return 'Average';
  if (val <= 0.78) return 'Casual';
  return 'Hurried';
}

function updateConfigPill() {
  const preset = HANDWRITING_PRESETS[state.presetId];
  const paper = PAPER_SPECS[state.paperId];
  const ink = INK_PRESETS[state.inkId];
  dom.activeConfigPill.textContent = `${preset.name} · ${paper.label} · ${ink.label}`;
}

function renderSidebarControls() {
  // Handwriting presets
  dom.presetList.innerHTML = '';
  for (const preset of Object.values(HANDWRITING_PRESETS)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `preset-btn ${state.presetId === preset.id ? 'active' : ''}`;
    btn.innerHTML = `
      <div class="preset-top">
        <span class="preset-name">${preset.name}</span>
        <span class="preset-sample" style="font-family: ${preset.fontFamily}; font-weight: ${preset.fontWeight};">Abc</span>
      </div>
      <span class="preset-sub">${preset.subtitle}</span>
    `;
    btn.addEventListener('click', () => {
      state.presetId = preset.id;
      state.messiness = preset.defaultMessiness;
      dom.messinessSlider.value = String(Math.round(state.messiness * 100));
      dom.messinessValue.textContent = getMessinessLabel(state.messiness);
      renderSidebarControls();
      updateConfigPill();
    });
    dom.presetList.appendChild(btn);
  }

  // Paper options
  dom.paperList.innerHTML = '';
  for (const paper of Object.values(PAPER_SPECS)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `chip-btn ${state.paperId === paper.id ? 'active' : ''}`;
    btn.textContent = paper.label;
    btn.addEventListener('click', () => {
      state.paperId = paper.id;
      renderSidebarControls();
      updateConfigPill();
    });
    dom.paperList.appendChild(btn);
  }

  // Ink options
  dom.inkList.innerHTML = '';
  for (const ink of Object.values(INK_PRESETS)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `ink-btn ${state.inkId === ink.id ? 'active' : ''}`;
    btn.innerHTML = `
      <span class="ink-swatch" style="background: ${ink.hex};"></span>
      <span>${ink.label}</span>
    `;
    btn.addEventListener('click', () => {
      state.inkId = ink.id;
      renderSidebarControls();
      updateConfigPill();
    });
    dom.inkList.appendChild(btn);
  }

  dom.messinessSlider.value = String(Math.round(state.messiness * 100));
  dom.messinessValue.textContent = getMessinessLabel(state.messiness);
  updateConfigPill();
}

function autoResizeTextarea() {
  const el = dom.textInput;
  el.style.height = 'auto';
  el.style.height = `${Math.min(220, Math.max(54, el.scrollHeight))}px`;
}

function updateInputStats() {
  const text = dom.textInput.value;
  const trimmed = text.trim();
  const words = trimmed ? trimmed.split(/\s+/).length : 0;
  const approxPages = Math.max(1, Math.ceil(words / 185));
  dom.textStats.textContent = `${words} word${words === 1 ? '' : 's'} · ~${approxPages} page${approxPages === 1 ? '' : 's'}`;
  dom.clearInputBtn.hidden = text.length === 0;
  dom.generateBtn.disabled = state.isGenerating || trimmed.length === 0;
}

function openLightbox(canvases, dataUrls, index) {
  lightboxState = { canvases, dataUrls, index };
  updateLightboxView();
  dom.lightbox.hidden = false;
}

function updateLightboxView() {
  const { dataUrls, index } = lightboxState;
  if (!dataUrls.length) return;
  dom.lightboxImg.src = dataUrls[index];
  dom.lightboxLabel.textContent = `Page ${index + 1} of ${dataUrls.length}`;
  dom.lightboxPrev.disabled = index <= 0;
  dom.lightboxNext.disabled = index >= dataUrls.length - 1;
}

function closeLightbox() {
  dom.lightbox.hidden = true;
}

function createTurnElements(text, configSnapshot) {
  const turn = document.createElement('div');
  turn.className = 'chat-turn';

  // User prompt bubble
  const userWrap = document.createElement('div');
  userWrap.className = 'user-bubble-wrap';
  const bubble = document.createElement('div');
  bubble.className = 'user-bubble';

  const lineCount = text.split(/\r?\n/).length;
  const isLong = lineCount > 6 || text.length > 360;

  const userPara = document.createElement('p');
  userPara.className = `user-text ${isLong ? 'clamped' : ''}`;
  userPara.textContent = text;
  bubble.appendChild(userPara);

  const bubbleActions = document.createElement('div');
  bubbleActions.className = 'user-bubble-actions';

  const wordCount = text.trim().split(/\s+/).length;
  const metaSpan = document.createElement('span');
  metaSpan.textContent = `${wordCount} words`;
  bubbleActions.appendChild(metaSpan);

  const btnGroup = document.createElement('div');
  btnGroup.style.display = 'flex';
  btnGroup.style.gap = '12px';

  if (isLong) {
    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'inline-link-btn';
    toggleBtn.textContent = 'Show full text';
    toggleBtn.addEventListener('click', () => {
      const clamped = userPara.classList.toggle('clamped');
      toggleBtn.textContent = clamped ? 'Show full text' : 'Collapse';
    });
    btnGroup.appendChild(toggleBtn);
  }

  const reuseBtn = document.createElement('button');
  reuseBtn.type = 'button';
  reuseBtn.className = 'inline-link-btn';
  reuseBtn.textContent = 'Edit in box';
  reuseBtn.addEventListener('click', () => {
    dom.textInput.value = text;
    autoResizeTextarea();
    updateInputStats();
    dom.textInput.focus();
  });
  btnGroup.appendChild(reuseBtn);

  bubbleActions.appendChild(btnGroup);
  bubble.appendChild(bubbleActions);
  userWrap.appendChild(bubble);
  turn.appendChild(userWrap);

  // Assistant generated pages card
  const card = document.createElement('article');
  card.className = 'assistant-card';

  const header = document.createElement('div');
  header.className = 'assistant-header';

  const statusWrap = document.createElement('div');
  statusWrap.className = 'assistant-status';
  const dot = document.createElement('span');
  dot.className = 'status-dot rendering';
  const statusText = document.createElement('span');
  statusText.textContent = 'Writing handwritten pages...';
  statusWrap.append(dot, statusText);

  const metaEl = document.createElement('div');
  metaEl.className = 'assistant-meta';
  header.append(statusWrap, metaEl);

  const pagesGrid = document.createElement('div');
  pagesGrid.className = 'pages-grid';

  const actionsRow = document.createElement('div');
  actionsRow.className = 'card-actions';
  actionsRow.hidden = true;

  card.append(header, pagesGrid, actionsRow);
  turn.appendChild(card);

  return {
    turn,
    card,
    dot,
    statusText,
    metaEl,
    pagesGrid,
    actionsRow,
    config: configSnapshot,
  };
}

async function renderIntoTurn(text, turnHandle) {
  const { dot, statusText, metaEl, pagesGrid, actionsRow, config } = turnHandle;
  dot.classList.add('rendering');
  statusText.textContent = 'Writing handwritten pages...';

  const result = await generateHandwrittenPages(text, config, (curr, total) => {
    statusText.textContent = `Writing page ${curr} of ${total}...`;
  });

  const canvases = result.pages;
  const dataUrls = canvases.map((c) => c.toDataURL('image/png'));

  dot.classList.remove('rendering');
  statusText.textContent = `Generated ${result.stats.pageCount} page${result.stats.pageCount === 1 ? '' : 's'}`;
  metaEl.textContent = `${result.stats.presetName} · ${result.stats.paperName} · ${result.stats.inkName}`;

  pagesGrid.innerHTML = '';
  canvases.forEach((canvas, idx) => {
    const pageCard = document.createElement('div');
    pageCard.className = 'page-card';
    pageCard.title = 'Click to inspect full resolution';

    const img = document.createElement('img');
    img.className = 'page-preview-img';
    img.src = dataUrls[idx];
    img.alt = `Handwritten page ${idx + 1}`;

    const overlay = document.createElement('div');
    overlay.className = 'page-overlay';
    overlay.innerHTML = `<span>Page ${idx + 1}</span>`;

    const dlBtn = document.createElement('button');
    dlBtn.type = 'button';
    dlBtn.className = 'page-mini-btn';
    dlBtn.textContent = 'PNG';
    dlBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      downloadCanvasAsPng(canvas, `handwritten-page-${idx + 1}.png`);
    });
    overlay.appendChild(dlBtn);

    pageCard.append(img, overlay);
    pageCard.addEventListener('click', () => openLightbox(canvases, dataUrls, idx));
    pagesGrid.appendChild(pageCard);
  });

  // Build Export & Quick-Tweak controls
  actionsRow.innerHTML = '';
  actionsRow.hidden = false;

  const exportGroup = document.createElement('div');
  exportGroup.className = 'action-group';

  const pdfBtn = document.createElement('button');
  pdfBtn.type = 'button';
  pdfBtn.className = 'action-btn primary';
  pdfBtn.textContent = `Download PDF (${canvases.length}p)`;
  pdfBtn.addEventListener('click', () => {
    downloadAllCanvasesAsPdf(canvases, 'student-handwriting.pdf');
  });
  exportGroup.appendChild(pdfBtn);

  const pngAllBtn = document.createElement('button');
  pngAllBtn.type = 'button';
  pngAllBtn.className = 'action-btn';
  pngAllBtn.textContent = canvases.length === 1 ? 'Download PNG' : `Download All PNGs`;
  pngAllBtn.addEventListener('click', () => {
    canvases.forEach((canvas, idx) => {
      setTimeout(() => {
        downloadCanvasAsPng(canvas, `handwritten-page-${idx + 1}.png`);
      }, idx * 140);
    });
  });
  exportGroup.appendChild(pngAllBtn);

  const regenBtn = document.createElement('button');
  regenBtn.type = 'button';
  regenBtn.className = 'action-btn';
  regenBtn.textContent = 'New Seed Variation';
  regenBtn.addEventListener('click', async () => {
    config.seed = Math.floor(Math.random() * 0xffffffff);
    await renderIntoTurn(text, turnHandle);
  });
  exportGroup.appendChild(regenBtn);

  const tweakRow = document.createElement('div');
  tweakRow.className = 'tweak-row';
  const label = document.createElement('span');
  label.className = 'tweak-label';
  label.textContent = 'Quick tweak:';
  tweakRow.appendChild(label);

  const addTweak = (title, mutator) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'tweak-chip';
    chip.textContent = title;
    chip.addEventListener('click', async () => {
      mutator(config);
      await renderIntoTurn(text, turnHandle);
    });
    tweakRow.appendChild(chip);
  };

  addTweak('Switch Ink', (cfg) => {
    cfg.inkId = cfg.inkId === 'black-gel' ? 'navy-ballpoint' : 'black-gel';
  });
  addTweak('Unruled ↔ Ruled', (cfg) => {
    cfg.paperId = cfg.paperId === 'unruled-notebook' ? 'college-ruled' : 'unruled-notebook';
  });
  addTweak('Messier', (cfg) => {
    cfg.messiness = Math.min(1, (cfg.messiness ?? 0.5) + 0.2);
  });
  addTweak('Neater', (cfg) => {
    cfg.messiness = Math.max(0.08, (cfg.messiness ?? 0.5) - 0.2);
  });
  addTweak('Photo Lighting', (cfg) => {
    cfg.scanMode = cfg.scanMode === 'photo' ? 'clean' : 'photo';
  });

  actionsRow.append(exportGroup, tweakRow);
}

async function handleGenerate(rawText) {
  const text = rawText.trim();
  if (!text || state.isGenerating) return;

  state.isGenerating = true;
  updateInputStats();

  if (dom.welcomeView) {
    dom.welcomeView.hidden = true;
  }

  const configSnapshot = {
    presetId: state.presetId,
    paperId: state.paperId,
    inkId: state.inkId,
    messiness: state.messiness,
    strikeouts: state.strikeouts,
    scanMode: state.scanMode,
    backGhosting: state.backGhosting,
    showHeaderMarks: state.showHeaderMarks,
    showPageNumbers: state.showPageNumbers,
    seed: Math.floor(Math.random() * 0xffffffff),
  };

  const turnHandle = createTurnElements(rawText, configSnapshot);
  dom.chatFeed.appendChild(turnHandle.turn);
  dom.chatFeed.scrollTop = dom.chatFeed.scrollHeight;

  dom.textInput.value = '';
  autoResizeTextarea();

  try {
    await renderIntoTurn(rawText, turnHandle);
    dom.chatFeed.scrollTop = dom.chatFeed.scrollHeight;
  } finally {
    state.isGenerating = false;
    updateInputStats();
  }
}

function resetSession() {
  const turns = dom.chatFeed.querySelectorAll('.chat-turn');
  turns.forEach((el) => el.remove());
  if (dom.welcomeView) {
    dom.welcomeView.hidden = false;
  }
  dom.textInput.focus();
}

function init() {
  renderSidebarControls();
  updateInputStats();
  ensureFontsLoaded();

  dom.openSidebarBtn.addEventListener('click', () => setSidebarOpen(true));
  dom.mobileStyleBtn.addEventListener('click', () => setSidebarOpen(true));
  dom.closeSidebarBtn.addEventListener('click', () => setSidebarOpen(false));
  dom.sidebarBackdrop.addEventListener('click', () => setSidebarOpen(false));
  dom.newChatBtn.addEventListener('click', resetSession);

  dom.messinessSlider.addEventListener('input', (e) => {
    state.messiness = Number(e.target.value) / 100;
    dom.messinessValue.textContent = getMessinessLabel(state.messiness);
  });

  dom.backGhostingToggle.addEventListener('change', (e) => {
    state.backGhosting = e.target.checked;
  });

  dom.strikeoutsToggle.addEventListener('change', (e) => {
    state.strikeouts = e.target.checked ? 'occasional' : 'none';
  });

  dom.scanModeToggle.addEventListener('change', (e) => {
    state.scanMode = e.target.checked ? 'photo' : 'clean';
  });

  dom.headerMarksToggle.addEventListener('change', (e) => {
    state.showHeaderMarks = e.target.checked;
  });

  dom.pageNumbersToggle.addEventListener('change', (e) => {
    state.showPageNumbers = e.target.checked;
  });

  dom.textInput.addEventListener('input', () => {
    autoResizeTextarea();
    updateInputStats();
  });

  dom.textInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (dom.textInput.value.trim()) {
        handleGenerate(dom.textInput.value);
      }
    }
  });

  dom.clearInputBtn.addEventListener('click', () => {
    dom.textInput.value = '';
    autoResizeTextarea();
    updateInputStats();
    dom.textInput.focus();
  });

  dom.chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    handleGenerate(dom.textInput.value);
  });

  // Hand-Drawn Diagram Builder
  dom.diagramEditor.value = DIAGRAM_TEMPLATES.ipo;
  dom.openDiagramBtn.addEventListener('click', () => {
    dom.diagramPanel.hidden = !dom.diagramPanel.hidden;
    if (!dom.diagramPanel.hidden) {
      dom.diagramEditor.focus();
    }
  });
  dom.closeDiagramBtn.addEventListener('click', () => {
    dom.diagramPanel.hidden = true;
  });
  dom.diagramTemplateRow.querySelectorAll('[data-template]').forEach((btn) => {
    btn.addEventListener('click', () => {
      dom.diagramTemplateRow.querySelectorAll('[data-template]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const key = btn.getAttribute('data-template');
      dom.diagramEditor.value = DIAGRAM_TEMPLATES[key] || DIAGRAM_TEMPLATES.ipo;
      dom.diagramEditor.focus();
    });
  });
  dom.insertDiagramBtn.addEventListener('click', () => {
    const rawDiag = dom.diagramEditor.value.trim();
    if (!rawDiag) return;
    const blockText = `[diagram]\n${rawDiag}\n[/diagram]`;
    const el = dom.textInput;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    const before = el.value.slice(0, start);
    const after = el.value.slice(end);
    const prefixNewline = before && !before.endsWith('\n\n') ? (before.endsWith('\n') ? '\n' : '\n\n') : '';
    const suffixNewline = after && !after.startsWith('\n\n') ? (after.startsWith('\n') ? '\n' : '\n\n') : '';
    el.value = `${before}${prefixNewline}${blockText}${suffixNewline}${after}`;
    dom.diagramPanel.hidden = true;
    autoResizeTextarea();
    updateInputStats();
    el.focus();
  });

  // Sample cards
  document.querySelectorAll('.sample-card').forEach((card) => {
    card.addEventListener('click', () => {
      const key = card.getAttribute('data-sample');
      const text = SAMPLES[key];
      if (!text) return;
      if (key === 'exam') {
        state.paperId = 'exam-sheet';
        renderSidebarControls();
      }
      handleGenerate(text);
    });
  });

  // Lightbox controls
  dom.lightboxClose.addEventListener('click', closeLightbox);
  dom.lightboxPrev.addEventListener('click', () => {
    if (lightboxState.index > 0) {
      lightboxState.index--;
      updateLightboxView();
    }
  });
  dom.lightboxNext.addEventListener('click', () => {
    if (lightboxState.index < lightboxState.dataUrls.length - 1) {
      lightboxState.index++;
      updateLightboxView();
    }
  });
  dom.lightboxDownloadPng.addEventListener('click', () => {
    const canvas = lightboxState.canvases[lightboxState.index];
    if (canvas) {
      downloadCanvasAsPng(canvas, `handwritten-page-${lightboxState.index + 1}.png`);
    }
  });
  dom.lightbox.addEventListener('click', (e) => {
    if (e.target === dom.lightbox || e.target.classList.contains('lightbox-stage')) {
      closeLightbox();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (dom.lightbox.hidden) return;
    if (e.key === 'Escape') closeLightbox();
    if (e.key === 'ArrowLeft' && lightboxState.index > 0) {
      lightboxState.index--;
      updateLightboxView();
    }
    if (e.key === 'ArrowRight' && lightboxState.index < lightboxState.dataUrls.length - 1) {
      lightboxState.index++;
      updateLightboxView();
    }
  });
}

init();
