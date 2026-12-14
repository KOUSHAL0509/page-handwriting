/**
 * Client-side file importer supporting plain text, Markdown, code/CSV,
 * Word (.docx via ZIP+XML), and PDF (.pdf via local PDF.js).
 */

const TEXT_EXTENSIONS = new Set([
  'txt', 'md', 'markdown', 'csv', 'tsv', 'log', 'json',
  'py', 'js', 'mjs', 'ts', 'jsx', 'tsx', 'java', 'c', 'cpp', 'h',
  'html', 'htm', 'css', 'sql', 'xml', 'yaml', 'yml', 'ini', 'cfg', 'rtf',
]);

let pdfJsPromise = null;

async function getPdfJs() {
  if (!pdfJsPromise) {
    pdfJsPromise = import('../assets/vendor/pdf.min.mjs').then((mod) => {
      mod.GlobalWorkerOptions.workerSrc = new URL(
        '../assets/vendor/pdf.worker.min.mjs',
        import.meta.url
      ).href;
      return mod;
    });
  }
  return pdfJsPromise;
}

function getExtension(filename) {
  const parts = (filename || '').toLowerCase().split('.');
  return parts.length > 1 ? parts.pop() : '';
}

async function inflateRawBytes(compressedBytes) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser does not support DecompressionStream for .docx files.');
  }
  const stream = new Blob([compressedBytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

/**
 * Extracts readable paragraphs, headings, and bullet items from a .docx ArrayBuffer.
 */
async function extractTextFromDocx(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  const view = new DataView(arrayBuffer);
  const decoder = new TextDecoder('utf-8');

  // Find End of Central Directory record (PK\x05\x06)
  let eocdPos = -1;
  const minScan = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minScan; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdPos = i;
      break;
    }
  }
  if (eocdPos < 0) {
    throw new Error('Invalid .docx file (missing ZIP directory).');
  }

  const entryCount = view.getUint16(eocdPos + 10, true);
  let cdOffset = view.getUint32(eocdPos + 16, true);
  let docXmlBytes = null;

  for (let i = 0; i < entryCount; i++) {
    if (cdOffset + 46 > bytes.length || view.getUint32(cdOffset, true) !== 0x02014b50) {
      break;
    }
    const method = view.getUint16(cdOffset + 10, true);
    const compSize = view.getUint32(cdOffset + 20, true);
    const nameLen = view.getUint16(cdOffset + 28, true);
    const extraLen = view.getUint16(cdOffset + 30, true);
    const commentLen = view.getUint16(cdOffset + 32, true);
    const localOffset = view.getUint32(cdOffset + 42, true);

    const entryName = decoder.decode(bytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen));
    cdOffset += 46 + nameLen + extraLen + commentLen;

    if (entryName === 'word/document.xml') {
      if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034b50) {
        throw new Error('Corrupted .docx document entry.');
      }
      const lhNameLen = view.getUint16(localOffset + 26, true);
      const lhExtraLen = view.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + lhNameLen + lhExtraLen;
      const slice = bytes.subarray(dataStart, dataStart + compSize);

      if (method === 0) {
        docXmlBytes = slice;
      } else if (method === 8) {
        docXmlBytes = await inflateRawBytes(slice);
      } else {
        throw new Error(`Unsupported .docx compression method (${method}).`);
      }
      break;
    }
  }

  if (!docXmlBytes) {
    throw new Error('Could not find document body inside .docx file.');
  }

  const xmlText = decoder.decode(docXmlBytes);
  const xmlDoc = new DOMParser().parseFromString(xmlText, 'application/xml');
  const paragraphs = xmlDoc.getElementsByTagNameNS('*', 'p');
  const outputLines = [];

  for (const p of paragraphs) {
    let prefix = '';
    const pPr = p.getElementsByTagNameNS('*', 'pPr')[0];
    if (pPr) {
      const pStyle = pPr.getElementsByTagNameNS('*', 'pStyle')[0];
      const styleVal = pStyle?.getAttribute('w:val') || pStyle?.getAttribute('val') || '';
      if (/^(Heading1|Title)$/i.test(styleVal)) {
        prefix = '# ';
      } else if (/^Heading[2-6]$/i.test(styleVal)) {
        prefix = '## ';
      } else if (pPr.getElementsByTagNameNS('*', 'numPr').length > 0) {
        prefix = '- ';
      }
    }

    let lineBuf = '';
    const walkRuns = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType !== 1) continue;
        const local = child.localName;
        if (local === 't') {
          lineBuf += child.textContent || '';
        } else if (local === 'tab') {
          lineBuf += '  ';
        } else if (local === 'br' || local === 'cr') {
          lineBuf += '\n';
        } else if (local !== 'pPr') {
          walkRuns(child);
        }
      }
    };
    walkRuns(p);

    const trimmed = lineBuf.trim();
    if (!trimmed) {
      if (outputLines.length > 0 && outputLines[outputLines.length - 1] !== '') {
        outputLines.push('');
      }
    } else {
      outputLines.push(`${prefix}${trimmed}`);
    }
  }

  return outputLines.join('\n').trim();
}

/**
 * Extracts line-structured text from a text-based PDF using local PDF.js.
 */
async function extractTextFromPdf(arrayBuffer) {
  const pdfjs = await getPdfJs();
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(arrayBuffer) });
  const pdf = await loadingTask.promise;
  const pageTexts = [];

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();
    const items = (content.items || []).filter((it) => typeof it.str === 'string' && it.str.length > 0);

    if (items.length === 0) continue;

    // Sort top-to-bottom (descending PDF y), then left-to-right (ascending x)
    const positioned = items.map((it) => ({
      str: it.str,
      x: it.transform[4],
      y: it.transform[5],
      h: Math.abs(it.transform[3]) || it.height || 12,
      w: it.width || 0,
      hasEOL: Boolean(it.hasEOL),
    }));

    positioned.sort((a, b) => {
      const dy = b.y - a.y;
      if (Math.abs(dy) > Math.max(a.h, b.h) * 0.45) return dy;
      return a.x - b.x;
    });

    const lines = [];
    let currentLine = [];
    let currentY = positioned[0].y;
    let currentH = positioned[0].h;

    for (const item of positioned) {
      if (Math.abs(item.y - currentY) > Math.max(currentH, item.h) * 0.5) {
        lines.push({ y: currentY, h: currentH, items: currentLine });
        currentLine = [item];
        currentY = item.y;
        currentH = item.h;
      } else {
        currentLine.push(item);
      }
    }
    if (currentLine.length > 0) {
      lines.push({ y: currentY, h: currentH, items: currentLine });
    }

    const pageLines = [];
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i];
      ln.items.sort((a, b) => a.x - b.x);
      let lineStr = '';
      let prevEnd = null;
      for (const it of ln.items) {
        if (prevEnd !== null && it.x - prevEnd > it.h * 0.25 && !lineStr.endsWith(' ') && !it.str.startsWith(' ')) {
          lineStr += ' ';
        }
        lineStr += it.str;
        prevEnd = it.x + it.w;
      }

      const cleaned = lineStr.replace(/\s+/g, ' ').trim();
      if (!cleaned) continue;

      if (i > 0) {
        const gap = lines[i - 1].y - ln.y;
        if (gap > ln.h * 1.75 && pageLines.length > 0 && pageLines[pageLines.length - 1] !== '') {
          pageLines.push('');
        }
      }
      pageLines.push(cleaned);
    }

    if (pageLines.length > 0) {
      pageTexts.push(pageLines.join('\n'));
    }
  }

  return {
    text: pageTexts.join('\n\n').trim(),
    sourcePages: pdf.numPages,
  };
}

function formatCsvToNotes(raw) {
  const lines = raw.replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim().length > 0);
  return lines
    .map((line, idx) => {
      const cols = line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
      if (idx === 0) return cols.join('  |  ');
      return `- ${cols.join(' — ')}`;
    })
    .join('\n');
}

export function isSupportedDocumentFile(file) {
  if (!file) return false;
  const ext = getExtension(file.name);
  if (ext === 'pdf' || ext === 'docx' || TEXT_EXTENSIONS.has(ext)) return true;
  if (file.type && (file.type.startsWith('text/') || file.type === 'application/json' || file.type === 'application/pdf')) {
    return true;
  }
  return false;
}

/**
 * Extracts clean text for handwriting generation from a File object.
 * Returns { name, ext, text, wordCount, approxPages, sizeBytes }.
 */
export async function importDocumentFile(file) {
  const ext = getExtension(file.name);
  let text = '';

  if (ext === 'pdf' || file.type === 'application/pdf') {
    const buf = await file.arrayBuffer();
    const res = await extractTextFromPdf(buf);
    text = res.text;
    if (!text) {
      throw new Error(
        `No selectable text found in "${file.name}". If it is a scanned PDF, take a screenshot of the diagram and use + Picture.`
      );
    }
  } else if (
    ext === 'docx' ||
    file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    const buf = await file.arrayBuffer();
    text = await extractTextFromDocx(buf);
    if (!text) {
      throw new Error(`No readable text found in "${file.name}".`);
    }
  } else {
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    const probeLen = Math.min(bytes.length, 4096);
    for (let i = 0; i < probeLen; i++) {
      if (bytes[i] === 0) {
        throw new Error(
          `Unsupported binary file "${file.name}". Supported files: .txt, .md, .docx, .pdf, .csv, and code files.`
        );
      }
    }
    const rawText = new TextDecoder('utf-8').decode(bytes).replace(/\r\n/g, '\n').trim();
    text = ext === 'csv' ? formatCsvToNotes(rawText) : rawText;
    if (!text) {
      throw new Error(`"${file.name}" appears to be empty.`);
    }
  }

  const wordCount = text.split(/\s+/).filter(Boolean).length;
  const approxPages = Math.max(1, Math.ceil(wordCount / 185));

  return {
    name: file.name || 'document.txt',
    ext: ext || 'txt',
    text,
    wordCount,
    approxPages,
    sizeBytes: file.size || 0,
  };
}
