const MIME = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', pdf: 'image/jpeg' };
const MAX_PIXELS = 32_000_000;
const SIDES = [0, 2560, 1920, 1280];

// Calidad entre 0,5 y 0,95 (0,92 si no llega una válida) y lado máximo permitido.
function outputOptions(quality, maxSide) {
  const q = Number(quality);
  return {
    quality: Number.isFinite(q) ? Math.min(0.95, Math.max(0.5, q)) : 0.92,
    maxSide: SIDES.includes(Number(maxSide)) ? Number(maxSide) : 0,
  };
}

function jpegPdf(jpeg, width, height) {
  const pageScale = Math.min(1, 842 / Math.max(width, height));
  const pageWidth = Number((width * pageScale).toFixed(3));
  const pageHeight = Number((height * pageScale).toFixed(3));
  const draw = `q ${pageWidth} 0 0 ${pageHeight} 0 0 cm /Im0 Do Q\n`;
  const encoder = new TextEncoder();
  const parts = [];
  const offsets = [0];
  let length = 0;
  function append(data) {
    const bytes = typeof data === 'string' ? encoder.encode(data) : data;
    parts.push(bytes);
    length += bytes.byteLength;
  }
  function object(...data) {
    offsets.push(length);
    append(`${offsets.length - 1} 0 obj\n`);
    data.forEach(append);
    append('\nendobj\n');
  }
  append('%PDF-1.4\n');
  object('<< /Type /Catalog /Pages 2 0 R >>');
  object('<< /Type /Pages /Count 1 /Kids [3 0 R] >>');
  object(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
  object(`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.byteLength} >>\nstream\n`, jpeg, '\nendstream');
  object(`<< /Length ${draw.length} >>\nstream\n${draw}endstream`);
  const xref = length;
  append(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  for (const offset of offsets.slice(1)) append(`${String(offset).padStart(10, '0')} 00000 n \n`);
  append(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

self.onmessage = async ({ data: { bytes, mime, format, quality, maxSide } }) => {
  let bitmap;
  try {
    bitmap = await createImageBitmap(new Blob([bytes], { type: mime }));
    if (bitmap.width * bitmap.height > MAX_PIXELS || Math.max(bitmap.width, bitmap.height) > 16384) {
      self.postMessage({ ok: false, error: 'pixels' });
      return;
    }
    const options = outputOptions(quality, maxSide);
    const longest = Math.max(bitmap.width, bitmap.height);
    const scale = options.maxSide && longest > options.maxSide ? options.maxSide / longest : 1;
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = new OffscreenCanvas(width, height);
    const opaque = format === 'jpg' || format === 'pdf';
    const context = canvas.getContext('2d', { alpha: !opaque });
    if (opaque) {
      context.fillStyle = '#fff';
      context.fillRect(0, 0, width, height);
    }
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, width, height);
    const image = await canvas.convertToBlob({ type: MIME[format], quality: options.quality });
    if (image.type !== MIME[format]) throw new Error('Unsupported image encoder');
    let result = await image.arrayBuffer();
    if (format === 'pdf') result = await jpegPdf(new Uint8Array(result), width, height).arrayBuffer();
    self.postMessage({ ok: true, bytes: result }, [result]);
  } catch {
    self.postMessage({ ok: false, error: 'decode' });
  } finally {
    bitmap?.close();
  }
};
