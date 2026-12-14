/**
 * Zero-dependency client-side PNG and multi-page A4 PDF exporter.
 * Embeds JPEG-encoded high-DPI canvases directly into a valid PDF 1.4 binary.
 */

const A4_WIDTH_PT = 595.28;
const A4_HEIGHT_PT = 841.89;

function base64ToBytes(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function canvasToJpegBytes(canvas, quality = 0.93) {
  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  const base64 = dataUrl.split(',')[1];
  return base64ToBytes(base64);
}

export function buildPdfBlobFromCanvases(canvases) {
  if (!canvases || canvases.length === 0) {
    throw new Error('No pages available to export.');
  }

  const encoder = new TextEncoder();
  const chunks = [];
  let offset = 0;
  const offsets = [0]; // object 0 is always free

  const pushBytes = (bytes) => {
    chunks.push(bytes);
    offset += bytes.length;
  };

  const pushText = (str) => {
    pushBytes(encoder.encode(str));
  };

  const beginObject = (id) => {
    offsets[id] = offset;
    pushText(`${id} 0 obj\n`);
  };

  const endObject = () => {
    pushText('\nendobj\n');
  };

  pushText('%PDF-1.4\n');
  pushBytes(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  const pageCount = canvases.length;
  const kidsRefs = [];
  for (let i = 0; i < pageCount; i++) {
    kidsRefs.push(`${3 + i * 3} 0 R`);
  }

  // 1: Catalog
  beginObject(1);
  pushText('<< /Type /Catalog /Pages 2 0 R >>');
  endObject();

  // 2: Pages root
  beginObject(2);
  pushText(`<< /Type /Pages /Kids [ ${kidsRefs.join(' ')} ] /Count ${pageCount} >>`);
  endObject();

  // Per page: Page object, Image XObject, Content stream
  for (let i = 0; i < pageCount; i++) {
    const canvas = canvases[i];
    const jpegBytes = canvasToJpegBytes(canvas, 0.93);
    const pageId = 3 + i * 3;
    const imgId = 4 + i * 3;
    const contentId = 5 + i * 3;

    beginObject(pageId);
    pushText(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4_WIDTH_PT} ${A4_HEIGHT_PT}] ` +
        `/Resources << /XObject << /Im0 ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    endObject();

    beginObject(imgId);
    pushText(
      `<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
    );
    pushBytes(jpegBytes);
    pushText('\nendstream');
    endObject();

    const streamStr = `q ${A4_WIDTH_PT} 0 0 ${A4_HEIGHT_PT} 0 0 cm /Im0 Do Q`;
    const streamBytes = encoder.encode(streamStr);
    beginObject(contentId);
    pushText(`<< /Length ${streamBytes.length} >>\nstream\n`);
    pushBytes(streamBytes);
    pushText('\nendstream');
    endObject();
  }

  const totalObjects = 2 + pageCount * 3 + 1;
  const xrefStart = offset;

  pushText(`xref\n0 ${totalObjects}\n`);
  pushText('0000000000 65535 f \n');
  for (let id = 1; id < totalObjects; id++) {
    const padded = String(offsets[id]).padStart(10, '0');
    pushText(`${padded} 00000 n \n`);
  }

  pushText(
    `trailer\n<< /Size ${totalObjects} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`
  );

  return new Blob(chunks, { type: 'application/pdf' });
}

export function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function downloadCanvasAsPng(canvas, filename) {
  canvas.toBlob((blob) => {
    if (blob) {
      triggerBlobDownload(blob, filename);
    }
  }, 'image/png');
}

export function downloadAllCanvasesAsPdf(canvases, filename = 'handwritten-pages.pdf') {
  const blob = buildPdfBlobFromCanvases(canvases);
  triggerBlobDownload(blob, filename);
}
