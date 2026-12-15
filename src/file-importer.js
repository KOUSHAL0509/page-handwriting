import { loadImageFile } from './image-sketch.js';
import {
  assembleScannedContent,
  extractPdfPageMixedContent,
  scanPhotoWithOcrAndDiagrams,
} from './page-scanner.js';

/**
 * Client-side file importer supporting plain text, Markdown, code/CSV,
 * Word (.docx with embedded diagrams), PDF (text + diagrams & scanned OCR),
 * and direct photo/image scanning (OCR text + diagram regions).
 */

const TEXT_EXTENSIONS = new Set([
  'txt', 'md', 'markdown', 'csv', 'tsv', 'log', 'json',
  'py', 'js', 'mjs', 'ts', 'jsx', 'tsx', 'java', 'c', 'cpp', 'h',
  'html', 'htm', 'css', 'sql', 'xml', 'yaml', 'yml', 'ini', 'cfg', 'rtf',
]);

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif']);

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

function getMimeFromFilename(name) {
  const ext = getExtension(name);
  if (ext === 'png') return 'image/png';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'bmp') return 'image/bmp';
  return 'image/png';
}

async function inflateRawBytes(compressedBytes) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser does not support DecompressionStream for .docx files.');
  }
  const stream = new Blob([compressedBytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

async function readZipEntries(arrayBuffer, filterFn) {
  const bytes = new Uint8Array(arrayBuffer);
  const view = new DataView(arrayBuffer);
  const decoder = new TextDecoder('utf-8');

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
  const entries = new Map();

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

    if (filterFn && !filterFn(entryName)) continue;

    if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034b50) {
      continue;
    }
    const lhNameLen = view.getUint16(localOffset + 26, true);
    const lhExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + lhNameLen + lhExtraLen;
    const slice = bytes.subarray(dataStart, dataStart + compSize);

    if (method === 0) {
      entries.set(entryName, slice);
    } else if (method === 8) {
      entries.set(entryName, await inflateRawBytes(slice));
    }
  }

  return entries;
}

/**
 * Extracts readable paragraphs, headings, bullets, AND embedded pictures/diagrams
 * from a .docx file in exact document reading order.
 */
async function extractContentFromDocx(arrayBuffer, allocateId) {
  const entries = await readZipEntries(
    arrayBuffer,
    (name) =>
      name === 'word/document.xml' ||
      name === 'word/_rels/document.xml.rels' ||
      name.startsWith('word/media/')
  );

  const docXmlBytes = entries.get('word/document.xml');
  if (!docXmlBytes) {
    throw new Error('Could not find document body inside .docx file.');
  }

  const decoder = new TextDecoder('utf-8');
  const relMap = new Map();
  const relsBytes = entries.get('word/_rels/document.xml.rels');
  if (relsBytes) {
    const relsDoc = new DOMParser().parseFromString(decoder.decode(relsBytes), 'application/xml');
    const relNodes = relsDoc.getElementsByTagName('Relationship');
    for (const rel of relNodes) {
      const rId = rel.getAttribute('Id');
      const target = rel.getAttribute('Target') || '';
      if (rId && target) {
        const normalized = target.startsWith('/') ? target.slice(1) : `word/${target.replace(/^\.\//, '')}`;
        relMap.set(rId, normalized);
      }
    }
  }

  // Decode embedded media images upfront
  const mediaLoaded = new Map();
  for (const [path, bytes] of entries.entries()) {
    if (!path.startsWith('word/media/')) continue;
    const ext = getExtension(path);
    if (!IMAGE_EXTENSIONS.has(ext)) continue;
    try {
      const blob = new File([bytes], path.split('/').pop() || 'diagram.png', {
        type: getMimeFromFilename(path),
      });
      const loaded = await loadImageFile(blob);
      mediaLoaded.set(path, loaded);
    } catch {
      // Skip unsupported image formats like WMF/EMF gracefully
    }
  }

  const xmlDoc = new DOMParser().parseFromString(decoder.decode(docXmlBytes), 'application/xml');
  const paragraphs = xmlDoc.getElementsByTagNameNS('*', 'p');
  const blocks = [];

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
    const paragraphImages = [];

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
        } else if (local === 'blip') {
          const rId =
            child.getAttribute('r:embed') ||
            child.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed');
          if (rId && relMap.has(rId)) {
            const mediaPath = relMap.get(rId);
            if (mediaLoaded.has(mediaPath)) {
              paragraphImages.push(mediaLoaded.get(mediaPath));
            }
          }
        } else if (local === 'imagedata') {
          const rId =
            child.getAttribute('r:id') ||
            child.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
          if (rId && relMap.has(rId)) {
            const mediaPath = relMap.get(rId);
            if (mediaLoaded.has(mediaPath)) {
              paragraphImages.push(mediaLoaded.get(mediaPath));
            }
          }
        } else if (local !== 'pPr') {
          walkRuns(child);
        }
      }
    };
    walkRuns(p);

    const trimmed = lineBuf.trim();
    if (trimmed) {
      blocks.push({ type: 'text', text: `${prefix}${trimmed}` });
    } else if (paragraphImages.length === 0) {
      blocks.push({ type: 'blank' });
    }

    for (const imgEntry of paragraphImages) {
      blocks.push({
        type: 'diagram',
        diagram: {
          name: imgEntry.name,
          img: imgEntry.img,
          width: imgEntry.width,
          height: imgEntry.height,
          previewUrl: imgEntry.previewUrl,
          mode: 'outline',
        },
      });
    }
  }

  return assembleScannedContent(blocks, allocateId);
}

/**
 * Extracts text AND diagrams from every page of a PDF (supports both digital
 * vector/text PDFs and scanned PDFs via OCR).
 */
async function extractContentFromPdf(arrayBuffer, allocateId, onProgress = null) {
  const pdfjs = await getPdfJs();
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(arrayBuffer) });
  const pdf = await loadingTask.promise;
  const allBlocks = [];

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    if (onProgress) {
      onProgress(`Scanning PDF page ${pageNum} of ${pdf.numPages}...`);
    }
    const page = await pdf.getPage(pageNum);
    const pageBlocks = await extractPdfPageMixedContent(pdfjs, page, pageNum, onProgress);
    if (allBlocks.length > 0 && pageBlocks.length > 0) {
      allBlocks.push({ type: 'blank' });
    }
    allBlocks.push(...pageBlocks);
  }

  return assembleScannedContent(allBlocks, allocateId);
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
  if (ext === 'pdf' || ext === 'docx' || TEXT_EXTENSIONS.has(ext) || IMAGE_EXTENSIONS.has(ext)) {
    return true;
  }
  if (
    file.type &&
    (file.type.startsWith('text/') ||
      file.type.startsWith('image/') ||
      file.type === 'application/json' ||
      file.type === 'application/pdf')
  ) {
    return true;
  }
  return false;
}

/**
 * Imports any supported document or photo file (.txt, .md, .docx, .pdf, .png, .jpg, etc.),
 * extracting prose text AND inline diagrams for handwritten generation.
 */
export async function importDocumentFile(file, options = {}) {
  const ext = getExtension(file.name);
  const allocateId = options.allocateId || (() => `img_${Date.now()}_${Math.floor(Math.random() * 1000)}`);
  const onProgress = options.onProgress || null;

  let text = '';
  let diagrams = [];

  if (IMAGE_EXTENSIONS.has(ext) || (file.type && file.type.startsWith('image/'))) {
    if (onProgress) onProgress(`Loading "${file.name}"...`);
    const loaded = await loadImageFile(file);
    const blocks = await scanPhotoWithOcrAndDiagrams(loaded.img, onProgress);
    const assembled = assembleScannedContent(blocks, allocateId);
    text = assembled.text;
    diagrams = assembled.diagrams;

    // If neither text nor isolated diagram boxes were found, keep the whole image as a sketch
    if (!text && diagrams.length === 0) {
      const id = allocateId();
      const cleanName = loaded.name.replace(/[\[\]|]/g, '');
      diagrams = [{ id, ...loaded, name: cleanName, mode: 'outline' }];
      text = `[image-diagram:${id} | ${cleanName}]`;
    }
  } else if (ext === 'pdf' || file.type === 'application/pdf') {
    const buf = await file.arrayBuffer();
    const res = await extractContentFromPdf(buf, allocateId, onProgress);
    text = res.text;
    diagrams = res.diagrams;
    if (!text && diagrams.length === 0) {
      throw new Error(`No readable text or diagrams found in "${file.name}".`);
    }
  } else if (
    ext === 'docx' ||
    file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    const buf = await file.arrayBuffer();
    const res = await extractContentFromDocx(buf, allocateId);
    text = res.text;
    diagrams = res.diagrams;
    if (!text && diagrams.length === 0) {
      throw new Error(`No readable content found in "${file.name}".`);
    }
  } else {
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    const probeLen = Math.min(bytes.length, 4096);
    for (let i = 0; i < probeLen; i++) {
      if (bytes[i] === 0) {
        throw new Error(
          `Unsupported binary file "${file.name}". Supported files: .txt, .md, .docx, .pdf, photos, or code files.`
        );
      }
    }
    const rawText = new TextDecoder('utf-8').decode(bytes).replace(/\r\n/g, '\n').trim();
    text = ext === 'csv' ? formatCsvToNotes(rawText) : rawText;
    if (!text) {
      throw new Error(`"${file.name}" appears to be empty.`);
    }
  }

  const textOnly = text.replace(/\[image-diagram:[^\]]+\]/gi, '').trim();
  const wordCount = textOnly ? textOnly.split(/\s+/).filter(Boolean).length : 0;
  const approxPages = Math.max(1, Math.ceil((wordCount + diagrams.length * 65) / 185));

  return {
    name: file.name || 'document.txt',
    ext: ext || 'txt',
    text,
    diagrams,
    wordCount,
    approxPages,
    sizeBytes: file.size || 0,
  };
}
