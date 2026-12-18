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
import { loadImageFile } from './image-sketch.js';
import { importDocumentFile, isSupportedDocumentFile } from './file-importer.js';
import { assembleScannedContent, analyzePhotoFull, scanPhotoWithOcrAndDiagrams } from './page-scanner.js';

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
  filesDropzone: document.getElementById('files-dropzone'),
  docFileInput: document.getElementById('doc-file-input'),
  browseFilesBtn: document.getElementById('browse-files-btn'),
  filesStatus: document.getElementById('files-status'),
  filesList: document.getElementById('files-list'),
  generateAllFilesBtn: document.getElementById('generate-all-files-btn'),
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
  scanBanner: document.getElementById('scan-banner'),
  attachmentStrip: document.getElementById('attachment-strip'),
  pictureFileInput: document.getElementById('picture-file-input'),
  addFileBtn: document.getElementById('add-file-btn'),
  addPictureBtn: document.getElementById('add-picture-btn'),
  panelUploadPictureBtn: document.getElementById('panel-upload-picture-btn'),
  openDiagramBtn: document.getElementById('open-diagram-btn'),
  diagramPanel: document.getElementById('diagram-panel'),
  closeDiagramBtn: document.getElementById('close-diagram-btn'),
  diagramTemplateRow: document.getElementById('diagram-template-row'),
  diagramEditor: document.getElementById('diagram-editor'),
  insertDiagramBtn: document.getElementById('insert-diagram-btn'),
  clearInputBtn: document.getElementById('clear-input-btn'),
  generateBtn: document.getElementById('generate-btn'),
  openOcrBtn: document.getElementById('open-ocr-btn'),
  ocrModal: document.getElementById('ocr-modal'),
  closeOcrBtn: document.getElementById('close-ocr-btn'),
  ocrFileInput: document.getElementById('ocr-file-input'),
  ocrBrowseBtn: document.getElementById('ocr-browse-btn'),
  ocrPresetSelect: document.getElementById('ocr-preset-select'),
  ocrDetectDiagrams: document.getElementById('ocr-detect-diagrams'),
  ocrReanalyzeBtn: document.getElementById('ocr-reanalyze-btn'),
  ocrStatus: document.getElementById('ocr-status'),
  ocrViewTabs: document.getElementById('ocr-view-tabs'),
  ocrStage: document.getElementById('ocr-stage'),
  ocrEmptyDrop: document.getElementById('ocr-empty-drop'),
  ocrPreviewImg: document.getElementById('ocr-preview-img'),
  ocrMetrics: document.getElementById('ocr-metrics'),
  ocrCopyBtn: document.getElementById('ocr-copy-btn'),
  ocrOutputText: document.getElementById('ocr-output-text'),
  ocrLoadChatBtn: document.getElementById('ocr-load-chat-btn'),
  ocrGenerateBtn: document.getElementById('ocr-generate-btn'),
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

const imageRegistry = new Map();
let imageCounter = 0;
const importedFiles = [];
let fileCounter = 0;

function setFilesStatus(message, isError = false) {
  if (!message) {
    dom.filesStatus.hidden = true;
    dom.filesStatus.textContent = '';
    dom.filesStatus.classList.remove('error');
    return;
  }
  dom.filesStatus.hidden = false;
  dom.filesStatus.textContent = message;
  dom.filesStatus.classList.toggle('error', isError);
}

function renderFilesList() {
  dom.filesList.innerHTML = '';
  if (importedFiles.length === 0) {
    dom.filesList.hidden = true;
    dom.generateAllFilesBtn.hidden = true;
    return;
  }

  dom.filesList.hidden = false;
  dom.generateAllFilesBtn.hidden = importedFiles.length < 2;
  dom.generateAllFilesBtn.textContent = `Generate All (${importedFiles.length} Files)`;

  for (const item of importedFiles) {
    const card = document.createElement('div');
    card.className = 'file-item';

    const top = document.createElement('div');
    top.className = 'file-item-top';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'file-item-title-wrap';
    const badge = document.createElement('span');
    badge.className = 'file-ext-badge';
    badge.textContent = item.ext;
    titleWrap.appendChild(badge);

    const nameSpan = document.createElement('span');
    nameSpan.className = 'file-item-name';
    nameSpan.textContent = item.name;
    nameSpan.title = item.name;
    titleWrap.appendChild(nameSpan);

    const rmBtn = document.createElement('button');
    rmBtn.type = 'button';
    rmBtn.className = 'attachment-remove-btn';
    rmBtn.setAttribute('aria-label', `Remove ${item.name}`);
    rmBtn.textContent = '×';
    rmBtn.addEventListener('click', () => {
      const idx = importedFiles.findIndex((f) => f.id === item.id);
      if (idx >= 0) importedFiles.splice(idx, 1);
      renderFilesList();
      if (importedFiles.length === 0) setFilesStatus('');
    });

    top.append(titleWrap, rmBtn);

    const meta = document.createElement('div');
    meta.className = 'file-item-meta';
    const diagPart =
      item.diagrams && item.diagrams.length > 0
        ? ` · ${item.diagrams.length} diagram${item.diagrams.length === 1 ? '' : 's'}`
        : '';
    meta.textContent = `${item.wordCount} words${diagPart} · ~${item.approxPages} page${item.approxPages === 1 ? '' : 's'}`;

    const actions = document.createElement('div');
    actions.className = 'file-item-actions';

    const genBtn = document.createElement('button');
    genBtn.type = 'button';
    genBtn.className = 'file-mini-btn primary';
    genBtn.textContent = 'Generate';
    genBtn.addEventListener('click', async () => {
      if (item.diagrams) {
        for (const d of item.diagrams) imageRegistry.set(d.id, { ...d });
      }
      setSidebarOpen(false);
      await handleGenerate(item.text);
    });

    const loadBtn = document.createElement('button');
    loadBtn.type = 'button';
    loadBtn.className = 'file-mini-btn';
    loadBtn.textContent = 'Load in Chat';
    loadBtn.addEventListener('click', () => {
      if (item.diagrams) {
        for (const d of item.diagrams) imageRegistry.set(d.id, { ...d });
      }
      dom.textInput.value = item.text;
      autoResizeTextarea();
      updateInputStats();
      renderAttachmentStrip();
      setSidebarOpen(false);
      dom.textInput.focus();
    });

    actions.append(genBtn, loadBtn);
    card.append(top, meta, actions);
    dom.filesList.appendChild(card);
  }
}

async function handleUploadedFiles(
  fileList,
  { insertIntoComposer = false, scanImagesAsDocs = true } = {}
) {
  const all = Array.from(fileList || []);
  if (!all.length) return;

  const images = scanImagesAsDocs
    ? []
    : all.filter((f) => f.type && f.type.startsWith('image/'));
  const docs = scanImagesAsDocs
    ? all
    : all.filter((f) => !(f.type && f.type.startsWith('image/')));

  if (images.length > 0) {
    await attachPictureFiles(images);
  }

  for (const file of docs) {
    if (!isSupportedDocumentFile(file)) {
      setFilesStatus(
        `Unsupported file "${file.name}". Use .txt, .md, .docx, .pdf, photos, or code files.`,
        true
      );
      continue;
    }

    setFilesStatus(`Scanning "${file.name}"...`, false);
    try {
      const parsed = await importDocumentFile(file, {
        allocateId: () => `img_${++imageCounter}`,
        onProgress: (msg) => setFilesStatus(msg, false),
      });

      if (parsed.diagrams) {
        for (const d of parsed.diagrams) {
          imageRegistry.set(d.id, { ...d });
        }
      }

      const entry = {
        id: `doc_${++fileCounter}`,
        ...parsed,
      };
      importedFiles.unshift(entry);
      renderFilesList();
      const diagSummary =
        parsed.diagrams.length > 0
          ? `, ${parsed.diagrams.length} diagram${parsed.diagrams.length === 1 ? '' : 's'}`
          : '';
      setFilesStatus(`Ready: "${parsed.name}" (${parsed.wordCount} words${diagSummary}).`, false);

      if (insertIntoComposer) {
        insertBlockAtCursor(dom.textInput, parsed.text);
        dom.textInput.focus();
      }
    } catch (err) {
      setFilesStatus(err?.message || `Failed to read "${file.name}".`, true);
    }
  }
}

function extractReferencedImageIds(text) {
  const ids = [];
  const regex = /\[image-diagram:([^\s|\]]+)(?:\s*\|[^\]]*)?\]/gi;
  let m;
  while ((m = regex.exec(text || '')) !== null) {
    if (!ids.includes(m[1])) ids.push(m[1]);
  }
  return ids;
}

function insertBlockAtCursor(textarea, blockText) {
  const start = textarea.selectionStart ?? textarea.value.length;
  const end = textarea.selectionEnd ?? textarea.value.length;
  const before = textarea.value.slice(0, start);
  const after = textarea.value.slice(end);
  const prefix = before && !before.endsWith('\n\n') ? (before.endsWith('\n') ? '\n' : '\n\n') : '';
  const suffix = after && !after.startsWith('\n\n') ? (after.startsWith('\n') ? '\n' : '\n\n') : '';
  textarea.value = `${before}${prefix}${blockText}${suffix}${after}`;
  autoResizeTextarea();
  updateInputStats();
  renderAttachmentStrip();
}

function renderAttachmentStrip() {
  const referencedIds = extractReferencedImageIds(dom.textInput.value);
  const entries = referencedIds.map((id) => imageRegistry.get(id)).filter(Boolean);

  dom.attachmentStrip.innerHTML = '';
  if (entries.length === 0) {
    dom.attachmentStrip.hidden = true;
    return;
  }

  dom.attachmentStrip.hidden = false;
  for (const entry of entries) {
    const chip = document.createElement('div');
    chip.className = 'attachment-chip';

    const thumb = document.createElement('img');
    thumb.className = 'attachment-thumb';
    thumb.src = entry.previewUrl;
    thumb.alt = entry.name;

    const meta = document.createElement('div');
    meta.className = 'attachment-meta';

    const nameEl = document.createElement('span');
    nameEl.className = 'attachment-name';
    nameEl.textContent = entry.name;

    const modeRow = document.createElement('div');
    modeRow.className = 'attachment-mode-row';

    const modeBtn = document.createElement('button');
    modeBtn.type = 'button';
    modeBtn.className = 'attachment-mode-btn';
    modeBtn.title = 'Click to switch between Outline Sketch and Detailed Trace';
    modeBtn.textContent = entry.mode === 'trace' ? 'Detailed Trace' : 'Outline Sketch';
    modeBtn.addEventListener('click', () => {
      entry.mode = entry.mode === 'trace' ? 'outline' : 'trace';
      modeBtn.textContent = entry.mode === 'trace' ? 'Detailed Trace' : 'Outline Sketch';
    });

    const scanBtn = document.createElement('button');
    scanBtn.type = 'button';
    scanBtn.className = 'attachment-mode-btn attachment-scan-btn';
    scanBtn.title = 'Extract text via OCR and keep only diagram regions as hand-drawn sketches';
    scanBtn.textContent = 'Scan Text + Diagrams';
    scanBtn.addEventListener('click', async () => {
      scanBtn.disabled = true;
      scanBtn.textContent = 'Scanning...';
      try {
        const blocks = await scanPhotoWithOcrAndDiagrams(entry.img, (msg) => {
          scanBtn.textContent = msg.slice(0, 26);
        });
        const assembled = assembleScannedContent(blocks, () => `img_${++imageCounter}`);
        if (assembled.text) {
          for (const d of assembled.diagrams) {
            imageRegistry.set(d.id, { ...d });
          }
          const escapedId = entry.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const tagRegex = new RegExp(`\\[image-diagram:${escapedId}(?:\\s*\\|[^\\]]*)?\\]`, 'gi');
          dom.textInput.value = dom.textInput.value.replace(tagRegex, assembled.text);
          autoResizeTextarea();
          updateInputStats();
          renderAttachmentStrip();
          return;
        }
      } catch {
        // Restore button on OCR error
      }
      scanBtn.disabled = false;
      scanBtn.textContent = 'Scan Text + Diagrams';
    });

    modeRow.append(modeBtn, scanBtn);
    meta.append(nameEl, modeRow);

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'attachment-remove-btn';
    removeBtn.setAttribute('aria-label', `Remove ${entry.name}`);
    removeBtn.textContent = '×';
    removeBtn.addEventListener('click', () => {
      const escapedId = entry.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const tagRegex = new RegExp(`\\n?\\[image-diagram:${escapedId}(?:\\s*\\|[^\\]]*)?\\]\\n?`, 'gi');
      dom.textInput.value = dom.textInput.value.replace(tagRegex, '\n').replace(/\n{3,}/g, '\n\n').trim();
      autoResizeTextarea();
      updateInputStats();
      renderAttachmentStrip();
    });

    chip.append(thumb, meta, removeBtn);
    dom.attachmentStrip.appendChild(chip);
  }
}

function showScanBanner(message, fallbackAction = null) {
  dom.scanBanner.innerHTML = '';
  if (!message) {
    dom.scanBanner.hidden = true;
    return;
  }
  dom.scanBanner.hidden = false;

  const msgSpan = document.createElement('span');
  msgSpan.textContent = message;
  dom.scanBanner.appendChild(msgSpan);

  const actions = document.createElement('div');
  actions.className = 'scan-banner-actions';

  if (fallbackAction) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'inline-link-btn';
    btn.textContent = fallbackAction.label;
    btn.addEventListener('click', fallbackAction.onClick);
    actions.appendChild(btn);
  }

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'attachment-remove-btn';
  closeBtn.setAttribute('aria-label', 'Dismiss notice');
  closeBtn.textContent = '×';
  closeBtn.addEventListener('click', () => showScanBanner(''));
  actions.appendChild(closeBtn);

  dom.scanBanner.appendChild(actions);
}

async function attachPictureFiles(files) {
  const imageFiles = Array.from(files || []).filter((f) => f && f.type && f.type.startsWith('image/'));
  if (!imageFiles.length) return;

  dom.diagramPanel.hidden = true;

  for (const file of imageFiles) {
    try {
      const loaded = await loadImageFile(file);
      const cleanName = loaded.name.replace(/[\[\]|]/g, '');
      showScanBanner(`Scanning "${cleanName}" for text and diagrams...`);

      const analysis = await analyzePhotoFull(loaded.img, {
        preset: 'auto',
        detectDiagrams: true,
        onProgress: (msg) => {
          showScanBanner(`Scanning "${cleanName}": ${msg}`);
        },
      });

      const hasProseText = analysis.stats.wordCount >= 4 && analysis.stats.lineCount >= 1;

      if (hasProseText) {
        const assembled = assembleScannedContent(analysis.blocks, () => `img_${++imageCounter}`);
        for (const d of assembled.diagrams) {
          imageRegistry.set(d.id, { ...d });
        }
        insertBlockAtCursor(dom.textInput, assembled.text);

        const diagNote =
          assembled.diagrams.length > 0
            ? ` + ${assembled.diagrams.length} diagram${assembled.diagrams.length === 1 ? '' : 's'}`
            : ' (text only)';

        showScanBanner(
          `Extracted ${analysis.stats.wordCount} words${diagNote} from "${cleanName}".`,
          {
            label: 'Use full photo as sketch instead',
            onClick: () => {
              const id = `img_${++imageCounter}`;
              imageRegistry.set(id, {
                id,
                name: cleanName,
                img: loaded.img,
                width: loaded.width,
                height: loaded.height,
                previewUrl: loaded.previewUrl,
                mode: 'outline',
              });
              dom.textInput.value = dom.textInput.value.replace(assembled.text, `[image-diagram:${id} | ${cleanName}]`);
              autoResizeTextarea();
              updateInputStats();
              renderAttachmentStrip();
              showScanBanner('');
            },
          }
        );
      } else {
        // Pure diagram image (no surrounding prose text): keep as hand-drawn sketch
        const id = `img_${++imageCounter}`;
        imageRegistry.set(id, {
          id,
          name: cleanName,
          img: loaded.img,
          width: loaded.width,
          height: loaded.height,
          previewUrl: loaded.previewUrl,
          mode: 'outline',
        });
        insertBlockAtCursor(dom.textInput, `[image-diagram:${id} | ${cleanName}]`);
        showScanBanner(`Added "${cleanName}" as a hand-drawn diagram.`);
      }
    } catch {
      showScanBanner(`Could not scan "${file.name}".`);
    }
  }
  dom.textInput.focus();
}

let ocrState = {
  loadedImage: null,
  activeView: 'annotated',
  previews: { annotated: '', ocr: '', source: '' },
  diagrams: [],
  isAnalyzing: false,
};

function updateOcrPreviewView() {
  const src = ocrState.previews[ocrState.activeView] || ocrState.previews.source;
  if (!src) {
    dom.ocrPreviewImg.hidden = true;
    dom.ocrEmptyDrop.hidden = false;
    return;
  }
  dom.ocrEmptyDrop.hidden = true;
  dom.ocrPreviewImg.hidden = false;
  dom.ocrPreviewImg.src = src;
}

function renderOcrMetrics(stats) {
  dom.ocrMetrics.innerHTML = '';
  if (!stats) {
    dom.ocrMetrics.hidden = true;
    return;
  }
  const pills = [
    `Confidence: ${stats.meanConfidence}%`,
    `${stats.wordCount} words`,
    `${stats.lineCount} lines`,
    `${stats.detectedHeadings} headings`,
    `${stats.detectedBullets} bullets`,
    `${stats.diagramCount} diagrams`,
    `${stats.processingMs} ms`,
  ];
  for (const txt of pills) {
    const span = document.createElement('span');
    span.className = 'ocr-metric-pill';
    span.textContent = txt;
    dom.ocrMetrics.appendChild(span);
  }
  dom.ocrMetrics.hidden = false;
}

async function runOcrStudioAnalysis() {
  if (!ocrState.loadedImage || ocrState.isAnalyzing) return;
  ocrState.isAnalyzing = true;
  dom.ocrReanalyzeBtn.disabled = true;
  dom.ocrLoadChatBtn.disabled = true;
  dom.ocrGenerateBtn.disabled = true;
  dom.ocrStatus.textContent = 'Starting OCR analysis...';

  try {
    const analysis = await analyzePhotoFull(ocrState.loadedImage.img, {
      preset: dom.ocrPresetSelect.value,
      detectDiagrams: dom.ocrDetectDiagrams.checked,
      onProgress: (msg) => {
        dom.ocrStatus.textContent = msg;
      },
    });

    const assembled = assembleScannedContent(analysis.blocks, () => `img_${++imageCounter}`);
    ocrState.diagrams = assembled.diagrams;
    ocrState.previews = {
      annotated: analysis.annotatedCanvas.toDataURL('image/png'),
      ocr: analysis.ocrCanvas.toDataURL('image/png'),
      source: analysis.sourceCanvas.toDataURL('image/png'),
    };
    updateOcrPreviewView();
    renderOcrMetrics(analysis.stats);

    dom.ocrOutputText.value = assembled.text;
    const hasOutput = assembled.text.trim().length > 0;
    dom.ocrCopyBtn.hidden = !hasOutput;
    dom.ocrLoadChatBtn.disabled = !hasOutput;
    dom.ocrGenerateBtn.disabled = !hasOutput;
    dom.ocrStatus.textContent = hasOutput
      ? `Done in ${analysis.stats.processingMs} ms (${analysis.stats.meanConfidence}% avg confidence)`
      : 'No readable text or diagrams detected. Try switching Preprocess mode.';
  } catch (err) {
    dom.ocrStatus.textContent = err?.message || 'Failed to analyze image.';
  } finally {
    ocrState.isAnalyzing = false;
    dom.ocrReanalyzeBtn.disabled = !ocrState.loadedImage;
  }
}

async function loadImageIntoOcrModal(file) {
  if (!file || !file.type || !file.type.startsWith('image/')) return;
  try {
    dom.ocrStatus.textContent = `Loading "${file.name || 'image'}"...`;
    const loaded = await loadImageFile(file);
    ocrState.loadedImage = loaded;
    ocrState.previews = {
      annotated: loaded.previewUrl,
      ocr: loaded.previewUrl,
      source: loaded.previewUrl,
    };
    updateOcrPreviewView();
    await runOcrStudioAnalysis();
  } catch (err) {
    dom.ocrStatus.textContent = err?.message || 'Could not load image file.';
  }
}

function commitOcrDiagramsToRegistry() {
  for (const d of ocrState.diagrams) {
    imageRegistry.set(d.id, { ...d });
  }
}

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
  const imgCount = extractReferencedImageIds(text).length;
  const textWithoutImgTags = text.replace(/\[image-diagram:[^\]]+\]/gi, '').trim();
  const words = textWithoutImgTags ? textWithoutImgTags.split(/\s+/).length : 0;
  const approxPages = Math.max(1, Math.ceil((words + imgCount * 65) / 185));
  const picPart = imgCount > 0 ? ` · ${imgCount} picture${imgCount === 1 ? '' : 's'}` : '';
  dom.textStats.textContent = `${words} word${words === 1 ? '' : 's'}${picPart} · ~${approxPages} page${approxPages === 1 ? '' : 's'}`;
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

  // Show miniature thumbnails if user attached direct pictures in this turn
  const refIds = extractReferencedImageIds(text);
  const turnEntries = refIds
    .map((id) => configSnapshot.imageRegistry?.get(id))
    .filter(Boolean);
  if (turnEntries.length > 0) {
    const thumbRow = document.createElement('div');
    thumbRow.className = 'user-attachments';
    for (const entry of turnEntries) {
      const im = document.createElement('img');
      im.className = 'user-attachment-thumb';
      im.src = entry.previewUrl;
      im.alt = entry.name;
      im.title = `${entry.name} (${entry.mode === 'trace' ? 'Detailed Trace' : 'Outline Sketch'})`;
      thumbRow.appendChild(im);
    }
    bubble.appendChild(thumbRow);
  }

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
    if (configSnapshot.imageRegistry) {
      for (const [id, entry] of configSnapshot.imageRegistry.entries()) {
        imageRegistry.set(id, { ...entry });
      }
    }
    autoResizeTextarea();
    updateInputStats();
    renderAttachmentStrip();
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

  const turnRegistry = new Map();
  for (const id of extractReferencedImageIds(rawText)) {
    const entry = imageRegistry.get(id);
    if (entry) turnRegistry.set(id, { ...entry });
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
    imageRegistry: turnRegistry,
    seed: Math.floor(Math.random() * 0xffffffff),
  };

  const turnHandle = createTurnElements(rawText, configSnapshot);
  dom.chatFeed.appendChild(turnHandle.turn);
  dom.chatFeed.scrollTop = dom.chatFeed.scrollHeight;

  dom.textInput.value = '';
  autoResizeTextarea();
  renderAttachmentStrip();
  showScanBanner('');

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
    renderAttachmentStrip();
  });

  dom.textInput.addEventListener('paste', (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const imgFiles = [];
    for (const item of items) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) imgFiles.push(f);
      }
    }
    if (imgFiles.length > 0) {
      e.preventDefault();
      attachPictureFiles(imgFiles);
    }
  });

  dom.chatForm.addEventListener('dragover', (e) => {
    if (e.dataTransfer?.types?.includes('Files')) {
      e.preventDefault();
      dom.chatForm.classList.add('drag-over');
    }
  });

  dom.chatForm.addEventListener('dragleave', () => {
    dom.chatForm.classList.remove('drag-over');
  });

  dom.chatForm.addEventListener('drop', (e) => {
    dom.chatForm.classList.remove('drag-over');
    if (e.dataTransfer?.files?.length) {
      e.preventDefault();
      handleUploadedFiles(e.dataTransfer.files, {
        insertIntoComposer: true,
        scanImagesAsDocs: false,
      });
    }
  });

  // Files Section (Sidebar dropzone + file list + + File composer button)
  let fileDropOpensComposer = false;
  dom.addFileBtn.addEventListener('click', () => {
    fileDropOpensComposer = true;
    dom.docFileInput.click();
  });
  dom.browseFilesBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    fileDropOpensComposer = false;
    dom.docFileInput.click();
  });
  dom.filesDropzone.addEventListener('click', () => {
    fileDropOpensComposer = false;
    dom.docFileInput.click();
  });
  dom.filesDropzone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fileDropOpensComposer = false;
      dom.docFileInput.click();
    }
  });
  dom.filesDropzone.addEventListener('dragover', (e) => {
    if (e.dataTransfer?.types?.includes('Files')) {
      e.preventDefault();
      dom.filesDropzone.classList.add('drag-over');
    }
  });
  dom.filesDropzone.addEventListener('dragleave', () => {
    dom.filesDropzone.classList.remove('drag-over');
  });
  dom.filesDropzone.addEventListener('drop', (e) => {
    dom.filesDropzone.classList.remove('drag-over');
    if (e.dataTransfer?.files?.length) {
      e.preventDefault();
      handleUploadedFiles(e.dataTransfer.files, { insertIntoComposer: false });
    }
  });
  dom.docFileInput.addEventListener('change', (e) => {
    if (e.target.files?.length) {
      handleUploadedFiles(e.target.files, { insertIntoComposer: fileDropOpensComposer });
      e.target.value = '';
    }
  });
  dom.generateAllFilesBtn.addEventListener('click', async () => {
    if (state.isGenerating || importedFiles.length === 0) return;
    setSidebarOpen(false);
    const snapshot = [...importedFiles].reverse();
    for (const item of snapshot) {
      if (item.diagrams) {
        for (const d of item.diagrams) imageRegistry.set(d.id, { ...d });
      }
      await handleGenerate(item.text);
    }
  });

  dom.addPictureBtn.addEventListener('click', () => {
    dom.pictureFileInput.click();
  });

  dom.panelUploadPictureBtn.addEventListener('click', () => {
    dom.pictureFileInput.click();
  });

  dom.pictureFileInput.addEventListener('change', (e) => {
    if (e.target.files?.length) {
      attachPictureFiles(e.target.files);
      e.target.value = '';
    }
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
    renderAttachmentStrip();
    showScanBanner('');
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
    insertBlockAtCursor(dom.textInput, `[diagram]\n${rawDiag}\n[/diagram]`);
    dom.diagramPanel.hidden = true;
    dom.textInput.focus();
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

  // OCR Analyzer Modal controls
  dom.openOcrBtn.addEventListener('click', () => {
    dom.ocrModal.hidden = false;
  });
  dom.closeOcrBtn.addEventListener('click', () => {
    dom.ocrModal.hidden = true;
  });
  dom.ocrModal.addEventListener('click', (e) => {
    if (e.target === dom.ocrModal) {
      dom.ocrModal.hidden = true;
    }
  });
  dom.ocrBrowseBtn.addEventListener('click', () => {
    dom.ocrFileInput.click();
  });
  dom.ocrStage.addEventListener('click', () => {
    if (!ocrState.loadedImage) {
      dom.ocrFileInput.click();
    }
  });
  dom.ocrFileInput.addEventListener('change', (e) => {
    if (e.target.files?.[0]) {
      loadImageIntoOcrModal(e.target.files[0]);
      e.target.value = '';
    }
  });
  dom.ocrStage.addEventListener('dragover', (e) => {
    if (e.dataTransfer?.types?.includes('Files')) {
      e.preventDefault();
      dom.ocrStage.classList.add('drag-over');
    }
  });
  dom.ocrStage.addEventListener('dragleave', () => {
    dom.ocrStage.classList.remove('drag-over');
  });
  dom.ocrStage.addEventListener('drop', (e) => {
    dom.ocrStage.classList.remove('drag-over');
    const file = Array.from(e.dataTransfer?.files || []).find((f) => f.type?.startsWith('image/'));
    if (file) {
      e.preventDefault();
      loadImageIntoOcrModal(file);
    }
  });
  dom.ocrReanalyzeBtn.addEventListener('click', () => {
    runOcrStudioAnalysis();
  });
  dom.ocrPresetSelect.addEventListener('change', () => {
    if (ocrState.loadedImage) runOcrStudioAnalysis();
  });
  dom.ocrDetectDiagrams.addEventListener('change', () => {
    if (ocrState.loadedImage) runOcrStudioAnalysis();
  });
  dom.ocrViewTabs.querySelectorAll('[data-ocr-view]').forEach((tab) => {
    tab.addEventListener('click', () => {
      dom.ocrViewTabs.querySelectorAll('[data-ocr-view]').forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      ocrState.activeView = tab.getAttribute('data-ocr-view') || 'annotated';
      updateOcrPreviewView();
    });
  });
  dom.ocrOutputText.addEventListener('input', () => {
    const hasText = dom.ocrOutputText.value.trim().length > 0;
    dom.ocrCopyBtn.hidden = !hasText;
    dom.ocrLoadChatBtn.disabled = !hasText;
    dom.ocrGenerateBtn.disabled = !hasText;
  });
  dom.ocrCopyBtn.addEventListener('click', async () => {
    const txt = dom.ocrOutputText.value;
    if (!txt) return;
    try {
      await navigator.clipboard.writeText(txt);
      dom.ocrCopyBtn.textContent = 'Copied!';
      setTimeout(() => {
        dom.ocrCopyBtn.textContent = 'Copy Text';
      }, 1400);
    } catch {
      // Clipboard fallback ignored
    }
  });
  dom.ocrLoadChatBtn.addEventListener('click', () => {
    const txt = dom.ocrOutputText.value.trim();
    if (!txt) return;
    commitOcrDiagramsToRegistry();
    insertBlockAtCursor(dom.textInput, txt);
    dom.ocrModal.hidden = true;
    dom.textInput.focus();
  });
  dom.ocrGenerateBtn.addEventListener('click', async () => {
    const txt = dom.ocrOutputText.value.trim();
    if (!txt) return;
    commitOcrDiagramsToRegistry();
    dom.ocrModal.hidden = true;
    await handleGenerate(txt);
  });
  document.addEventListener('paste', (e) => {
    if (dom.ocrModal.hidden) return;
    const item = Array.from(e.clipboardData?.items || []).find(
      (it) => it.kind === 'file' && it.type.startsWith('image/')
    );
    const file = item?.getAsFile();
    if (file) {
      e.preventDefault();
      loadImageIntoOcrModal(file);
    }
  });
  document.addEventListener('keydown', (e) => {
    if (!dom.ocrModal.hidden && e.key === 'Escape') {
      dom.ocrModal.hidden = true;
    }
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
