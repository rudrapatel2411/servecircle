/**
 * Adaptive client-side image compressor.
 * Compresses photos of any file size (including 10-50 MB phone/DSLR captures)
 * using progressive quality stepping + smart downscaling so images stay sharp
 * while always fitting comfortably inside API & database limits.
 */

export const IMAGE_PRESETS = {
  proof: {
    maxDim: 1280,
    minDim: 640,
    initialQuality: 0.82,
    minQuality: 0.5,
    targetBytes: 320 * 1024, // ~320 KB decoded (~427 KB base64)
    maxBytes: 850 * 1024,    // ~850 KB decoded (~1.13 MB base64)
    preserveSmallPng: false,
  },
  avatar: {
    maxDim: 512,
    minDim: 256,
    initialQuality: 0.84,
    minQuality: 0.55,
    targetBytes: 110 * 1024, // ~110 KB decoded
    maxBytes: 280 * 1024,
    preserveSmallPng: false,
  },
  ai: {
    maxDim: 1280,
    minDim: 640,
    initialQuality: 0.82,
    minQuality: 0.45,
    targetBytes: 420 * 1024, // ~420 KB decoded
    maxBytes: 1.4 * 1024 * 1024,
    preserveSmallPng: true,
  },
};

function approxDataUrlBytes(dataUrl) {
  const b64 = dataUrl.split(',')[1] || '';
  return Math.floor((b64.length * 3) / 4);
}

function drawOnWhiteCanvas(source, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Image compression is unavailable in this browser.');
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function encodeCanvasAdaptively(source, naturalW, naturalH, opts, preferPng = false) {
  const {
    maxDim,
    minDim,
    initialQuality,
    minQuality,
    targetBytes,
    maxBytes,
  } = opts;

  let scale = Math.min(1, maxDim / Math.max(naturalW, naturalH));
  let width = Math.max(1, Math.round(naturalW * scale));
  let height = Math.max(1, Math.round(naturalH * scale));
  let canvas = drawOnWhiteCanvas(source, width, height);

  if (preferPng) {
    const pngUrl = canvas.toDataURL('image/png');
    if (approxDataUrlBytes(pngUrl) <= targetBytes) {
      return { dataUrl: pngUrl, mimeType: 'image/png', width, height };
    }
  }

  let quality = initialQuality;
  let dataUrl = canvas.toDataURL('image/jpeg', quality);
  let bytes = approxDataUrlBytes(dataUrl);

  // Pass 1: gently lower JPEG quality while preserving crisp resolution
  while (bytes > targetBytes && quality > minQuality) {
    quality = Math.max(minQuality, Number((quality - 0.08).toFixed(2)));
    dataUrl = canvas.toDataURL('image/jpeg', quality);
    bytes = approxDataUrlBytes(dataUrl);
  }

  // Pass 2: if still above target, progressively shrink dimensions down to minDim
  while (bytes > targetBytes && Math.max(width, height) > minDim) {
    width = Math.max(1, Math.round(width * 0.8));
    height = Math.max(1, Math.round(height * 0.8));
    if (Math.max(width, height) < minDim) {
      const clampRatio = minDim / Math.max(width, height);
      width = Math.max(1, Math.round(width * clampRatio));
      height = Math.max(1, Math.round(height * clampRatio));
    }
    canvas = drawOnWhiteCanvas(source, width, height);
    quality = Math.min(0.76, initialQuality);
    dataUrl = canvas.toDataURL('image/jpeg', quality);
    bytes = approxDataUrlBytes(dataUrl);

    while (bytes > targetBytes && quality > minQuality) {
      quality = Math.max(minQuality, Number((quality - 0.08).toFixed(2)));
      dataUrl = canvas.toDataURL('image/jpeg', quality);
      bytes = approxDataUrlBytes(dataUrl);
    }
    if (Math.max(width, height) <= minDim) break;
  }

  // Pass 3: hard safety guarantee for unusually complex/noisy images
  if (bytes > maxBytes) {
    let emergencyScale = 0.75;
    while (bytes > maxBytes && Math.max(width, height) > 320) {
      width = Math.max(1, Math.round(width * emergencyScale));
      height = Math.max(1, Math.round(height * emergencyScale));
      canvas = drawOnWhiteCanvas(source, width, height);
      dataUrl = canvas.toDataURL('image/jpeg', 0.48);
      bytes = approxDataUrlBytes(dataUrl);
      emergencyScale = 0.75;
    }
  }

  return { dataUrl, mimeType: 'image/jpeg', width, height };
}

async function decodeImageFile(file) {
  // Fast low-memory decode that respects EXIF orientation in modern browsers
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close?.(),
      };
    } catch {
      try {
        const bitmap = await createImageBitmap(file);
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          cleanup: () => bitmap.close?.(),
        };
      } catch {
        // fall through to <img> decoding
      }
    }
  }

  const objectUrl = typeof URL !== 'undefined' && URL.createObjectURL ? URL.createObjectURL(file) : null;
  if (objectUrl) {
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Could not decode image via object URL'));
        el.src = objectUrl;
      });
      return {
        source: img,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        cleanup: () => URL.revokeObjectURL(objectUrl),
      };
    } catch {
      URL.revokeObjectURL(objectUrl);
    }
  }

  // Final fallback: FileReader data URL
  const rawUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read the selected photo.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () =>
      reject(new Error('Could not open this image format. Please choose a JPG, PNG, or WebP photo.'));
    el.src = rawUrl;
  });

  return {
    source: img,
    width: img.naturalWidth || img.width,
    height: img.naturalHeight || img.height,
    cleanup: () => {},
  };
}

function resolveOptions(presetOrOptions) {
  if (typeof presetOrOptions === 'string') {
    return { ...(IMAGE_PRESETS[presetOrOptions] || IMAGE_PRESETS.proof) };
  }
  if (typeof presetOrOptions === 'number') {
    return { ...IMAGE_PRESETS.proof, maxDim: presetOrOptions };
  }
  const base =
    typeof presetOrOptions?.preset === 'string' && IMAGE_PRESETS[presetOrOptions.preset]
      ? IMAGE_PRESETS[presetOrOptions.preset]
      : IMAGE_PRESETS.proof;
  return { ...base, ...(presetOrOptions || {}) };
}

/**
 * Compresses any uploaded image File into a crisp, compact data URL without rejecting large raw photos.
 */
export async function compressImageFile(file, presetOrOptions = 'proof') {
  if (!file) throw new Error('No image selected.');
  const mime = String(file.type || '').toLowerCase();
  const ext = String(file.name || '').toLowerCase();
  const looksLikeImage =
    mime.startsWith('image/') ||
    /\.(jpe?g|png|webp|gif|bmp|heic|heif|avif)$/i.test(ext);

  if (!looksLikeImage) {
    throw new Error('Please select a valid photo (JPG, PNG, WebP, etc.).');
  }

  const opts = resolveOptions(presetOrOptions);
  const decoded = await decodeImageFile(file);
  try {
    const preferPng = Boolean(opts.preserveSmallPng && mime === 'image/png' && file.size < 350_000);
    const { dataUrl, mimeType, width, height } = encodeCanvasAdaptively(
      decoded.source,
      decoded.width,
      decoded.height,
      opts,
      preferPng
    );
    const compressedBytes = approxDataUrlBytes(dataUrl);
    const originalBytes = file.size || compressedBytes;
    const savedPct =
      originalBytes > compressedBytes
        ? Math.round(((originalBytes - compressedBytes) / originalBytes) * 100)
        : 0;

    return {
      dataUrl,
      base64Data: dataUrl.split(',')[1] || '',
      mimeType,
      width,
      height,
      originalBytes,
      compressedBytes,
      sizeKb: Math.max(1, Math.round(compressedBytes / 1024)),
      savedPct,
    };
  } finally {
    decoded.cleanup();
  }
}

/**
 * Compresses a live <video> frame using the same adaptive presets as uploaded files.
 */
export function compressVideoFrame(videoEl, presetOrOptions = 'proof') {
  const opts = resolveOptions(presetOrOptions);
  const vw = videoEl.videoWidth || 1280;
  const vh = videoEl.videoHeight || 720;
  return encodeCanvasAdaptively(videoEl, vw, vh, opts, false);
}

/** Convenience wrapper returning only the compressed data URL string. */
export async function compressImageToDataUrl(file, presetOrOptions = 'proof') {
  const result = await compressImageFile(file, presetOrOptions);
  return result.dataUrl;
}
