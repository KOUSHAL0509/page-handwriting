# PageHand — Text to Average Student Handwriting

A zero-setup local web studio that turns pasted text into realistic **average student handwritten pages** (with organic baseline drift, wrist-pivot arcs, per-glyph micro-deformation, ballpoint ink grain, optional strike-outs, ruled/A4/exam/grid sheets, multi-page pagination, and instant PNG & PDF export).

## Quick Start

Requires Python 3 (no Node.js or external pip packages needed):

```powershell
python server.py --open
```

Or double-click `start.bat` on Windows to start the local server and open `http://127.0.0.1:8080/`.

## Features

- **Chat-Style Generator**: Paste paragraphs, `# headings`, `:-` topic headings, `(*)`/`-` bullet lists, `Q1.` questions, `[diagram]` blocks, or upload/paste a **diagram picture** directly (`+ Picture`) and click **Generate**.
- **Image-to-Text Analyzer & OCR Studio**: Click **OCR Analyzer** in the top bar to scan images with selectable preprocessing (`Auto Detect`, `Shadowed Photo`, `Clean Screenshot`, `High Contrast`), inspect detected text lines vs diagram boxes visually, edit extracted text, and send directly to handwriting generation.
- **Files & Photo Scanning**: Upload or drag-and-drop `.txt`, `.md`, `.docx`, `.pdf`, or photos (`.png`, `.jpg`) via the sidebar **Files** section or **`+ File`** button — extracts text (including OCR for photos and scanned PDFs) AND embedded/drawn diagram regions, then renders handwritten pages with both.
- **Human-Drawn Diagrams & Picture-to-Sketch**: Create flowcharts, trees, and cycles inline with `+ Diagram`, or attach any picture/screenshot to automatically extract edges and trace it onto the page in the active ballpoint ink.
- **Average Student Handwriting Engine**:
  - Smooth wrist-pivot arc and 1D noise baseline drift across each line
  - Baseline-anchored per-glyph deformation so repeated letters (`e`, `a`, `t`, `s`) never look identical
  - Context-aware bigram pacing, right-margin squeeze fitting, and natural ballpoint ink variation
  - Optional crossed-out typo fixes and warm desk-photo lighting
- **Paper & Ink Presets**: College Ruled, Wide Ruled, Exam Sheet, Plain A4, and Graph/Grid with Blue Ballpoint, Black Gel, Dark Navy Gel, and HB Pencil.
- **Export**: Download individual pages as high-resolution PNGs or export all pages together as an A4 multi-page PDF.
