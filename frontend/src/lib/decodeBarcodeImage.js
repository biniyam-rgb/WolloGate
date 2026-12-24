const HINT_TRY_HARDER = 3;

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Unable to read the selected image file.'));
    img.src = src;
  });
}

function renderToCanvas(img, { padding = 32, maxDim = 1600, rotateDeg = 0 } = {}) {
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  if (!natW || !natH) {
    throw new Error('The selected image appears to be empty.');
  }

  const scale = Math.min(1, maxDim / Math.max(natW, natH));
  const drawW = Math.max(1, Math.round(natW * scale));
  const drawH = Math.max(1, Math.round(natH * scale));
  const isRotated = rotateDeg === 90 || rotateDeg === 270;

  const canvas = document.createElement('canvas');
  canvas.width = (isRotated ? drawH : drawW) + padding * 2;
  canvas.height = (isRotated ? drawW : drawH) + padding * 2;

  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  if (rotateDeg) {
    ctx.rotate((rotateDeg * Math.PI) / 180);
  }
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();

  return canvas;
}

export async function decodeBarcodeImageFile(file) {
  if (!file) {
    throw new Error('Please choose a barcode image file.');
  }

  if (file.type && !file.type.startsWith('image/')) {
    throw new Error('Please select an image file (PNG, JPG, WebP, GIF, or BMP).');
  }

  const { BrowserMultiFormatReader } = await import('@zxing/browser');
  const hints = new Map([[HINT_TRY_HARDER, true]]);
  const reader = new BrowserMultiFormatReader(hints);

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(objectUrl);

    const attempts = [
      () => reader.decodeFromImageElement(img),
      () => reader.decodeFromCanvas(renderToCanvas(img, { padding: 48, maxDim: 1800, rotateDeg: 0 })),
      () => reader.decodeFromCanvas(renderToCanvas(img, { padding: 48, maxDim: 1200, rotateDeg: 90 })),
    ];

    for (const attempt of attempts) {
      try {
        const result = await attempt();
        const text = result?.getText()?.trim();
        if (text) {
          return text;
        }
      } catch {
        // Try the next decoding pass (padded quiet zone / rotated).
      }
    }

    throw new Error(
      'No readable barcode found in this image. Try a clearer image of the barcode (Code 128, Code 39, EAN, or QR).',
    );
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
