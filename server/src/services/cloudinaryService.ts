import crypto from 'node:crypto';
import { env } from '../config/env.js';

let warnedNotConfigured = false;

export function isCloudinaryConfigured(): boolean {
  const hasSigned = Boolean(env.cloudinaryCloudName && env.cloudinaryApiKey && env.cloudinaryApiSecret);
  const hasUnsigned = Boolean(env.cloudinaryCloudName && env.cloudinaryUploadPreset);
  return hasSigned || hasUnsigned;
}

export function isDataImageUrl(value: string | null | undefined): boolean {
  return typeof value === 'string' && /^data:image\/(jpeg|jpg|png|webp|gif);base64,/i.test(value.trim());
}

export function isCloudinaryUrl(value: string | null | undefined): boolean {
  return typeof value === 'string' && /^https?:\/\/res\.cloudinary\.com\//i.test(value.trim());
}

function buildSignature(params: Record<string, string>, apiSecret: string): string {
  const sorted = Object.keys(params)
    .filter((k) => params[k] !== '' && params[k] !== undefined)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join('&');
  return crypto.createHash('sha1').update(`${sorted}${apiSecret}`).digest('hex');
}

export interface CloudinaryUploadResult {
  url: string;
  publicId: string | null;
  uploadedToCloudinary: boolean;
}

/**
 * Uploads a base64 data URL image to Cloudinary using signed or unsigned upload.
 * - If already an https:// URL (including Cloudinary), returns it as-is.
 * - If Cloudinary env vars are missing, logs a single warning and returns the original value
 *   so existing flows remain connected until credentials are supplied.
 */
export async function uploadImageToCloudinary(
  imageInput: string,
  subfolder: string,
  publicIdHint?: string
): Promise<CloudinaryUploadResult> {
  const cleaned = imageInput.trim().replace(/^data:image\/([^;]+);base64,[\r\n\s]+/i, 'data:image/$1;base64,');
  const normalized = cleaned.startsWith('data:image/')
    ? cleaned.replace(/[\r\n\s]+/g, '')
    : cleaned;

  if (!isDataImageUrl(normalized)) {
    return {
      url: normalized,
      publicId: null,
      uploadedToCloudinary: isCloudinaryUrl(normalized),
    };
  }

  if (!isCloudinaryConfigured()) {
    if (!warnedNotConfigured) {
      warnedNotConfigured = true;
      console.warn(
        '[Cloudinary] Not fully configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET (or CLOUDINARY_UPLOAD_PRESET) in server/.env to store images in Cloudinary instead of PostgreSQL.'
      );
    }
    return {
      url: normalized,
      publicId: null,
      uploadedToCloudinary: false,
    };
  }

  const folder = [env.cloudinaryFolder, subfolder].filter(Boolean).join('/');
  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(env.cloudinaryCloudName)}/image/upload`;
  const form = new FormData();
  form.append('file', normalized);
  form.append('folder', folder);

  if (publicIdHint) {
    const safeId = publicIdHint.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
    form.append('public_id', safeId);
  }

  const hasSigned = Boolean(env.cloudinaryApiKey && env.cloudinaryApiSecret);
  if (hasSigned) {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const paramsToSign: Record<string, string> = { folder, timestamp };
    if (publicIdHint) {
      paramsToSign.public_id = publicIdHint.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
    }
    const signature = buildSignature(paramsToSign, env.cloudinaryApiSecret);
    form.append('api_key', env.cloudinaryApiKey);
    form.append('timestamp', timestamp);
    form.append('signature', signature);
  } else {
    form.append('upload_preset', env.cloudinaryUploadPreset);
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    body: form,
  });

  const payload = (await response.json().catch(() => ({}))) as {
    secure_url?: string;
    public_id?: string;
    error?: { message?: string };
  };

  if (!response.ok || !payload.secure_url) {
    throw new Error(payload.error?.message || `Cloudinary upload failed (${response.status})`);
  }

  return {
    url: payload.secure_url,
    publicId: payload.public_id ?? null,
    uploadedToCloudinary: true,
  };
}

export function isDataDocumentUrl(value: string | null | undefined): boolean {
  return (
    typeof value === 'string' &&
    /^data:(image\/(jpeg|jpg|png|webp)|application\/pdf);base64,/i.test(value.trim())
  );
}

export interface DocumentUploadResult {
  url: string;
  publicId: string | null;
  mimeType: string;
  fileSizeBytes: number;
  uploadedToCloudinary: boolean;
}

const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024; // 5 MB decoded

/**
 * Uploads an image (JPG/PNG/WebP) or PDF document data URL to Cloudinary.
 * - Images go to `/image/upload`.
 * - PDFs go to `/raw/upload` with a `.pdf` suffix in `public_id` for clean browser preview/download.
 * - Falls back to the validated data URL only if Cloudinary credentials are absent.
 */
export async function uploadDocumentToCloudinary(
  fileInput: string,
  subfolder: string,
  publicIdHint?: string
): Promise<DocumentUploadResult> {
  const cleaned = fileInput
    .trim()
    .replace(/^data:([^;]+);base64,[\r\n\s]+/i, 'data:$1;base64,');
  const normalized = cleaned.startsWith('data:')
    ? cleaned.replace(/[\r\n\s]+/g, '')
    : cleaned;

  const match = normalized.match(/^data:(image\/(?:jpeg|jpg|png|webp)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) {
    throw new Error('Only JPG, PNG, WebP images and PDF files are supported.');
  }

  const rawMime = match[1].toLowerCase();
  const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  const base64Body = match[2];
  const fileSizeBytes = Math.floor((base64Body.length * 3) / 4);
  if (fileSizeBytes <= 0) {
    throw new Error('Uploaded file appears to be empty.');
  }
  if (fileSizeBytes > MAX_DOCUMENT_BYTES) {
    throw new Error('File exceeds the 5 MB upload limit. Please compress or choose a smaller file.');
  }

  if (!isCloudinaryConfigured()) {
    if (!warnedNotConfigured) {
      warnedNotConfigured = true;
      console.warn(
        '[Cloudinary] Not fully configured. Falling back to database data URL storage for uploaded document.'
      );
    }
    return {
      url: normalized,
      publicId: null,
      mimeType,
      fileSizeBytes,
      uploadedToCloudinary: false,
    };
  }

  const isPdf = mimeType === 'application/pdf';
  const resourceType = isPdf ? 'raw' : 'image';
  const folder = [env.cloudinaryFolder, subfolder].filter(Boolean).join('/');
  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(env.cloudinaryCloudName)}/${resourceType}/upload`;
  const form = new FormData();
  form.append('file', normalized);
  form.append('folder', folder);

  let safeId = publicIdHint
    ? publicIdHint.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80)
    : '';
  if (safeId && isPdf && !safeId.toLowerCase().endsWith('.pdf')) {
    safeId = `${safeId}.pdf`;
  }
  if (safeId) {
    form.append('public_id', safeId);
  }

  const hasSigned = Boolean(env.cloudinaryApiKey && env.cloudinaryApiSecret);
  if (hasSigned) {
    const timestamp = String(Math.floor(Date.now() / 1000));
    const paramsToSign: Record<string, string> = { folder, timestamp };
    if (safeId) {
      paramsToSign.public_id = safeId;
    }
    const signature = buildSignature(paramsToSign, env.cloudinaryApiSecret);
    form.append('api_key', env.cloudinaryApiKey);
    form.append('timestamp', timestamp);
    form.append('signature', signature);
  } else {
    form.append('upload_preset', env.cloudinaryUploadPreset);
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    body: form,
  });

  const payload = (await response.json().catch(() => ({}))) as {
    secure_url?: string;
    public_id?: string;
    error?: { message?: string };
  };

  if (!response.ok || !payload.secure_url) {
    throw new Error(payload.error?.message || `Cloudinary document upload failed (${response.status})`);
  }

  return {
    url: payload.secure_url,
    publicId: payload.public_id ?? null,
    mimeType,
    fileSizeBytes,
    uploadedToCloudinary: true,
  };
}

/**
 * Builds a signed Cloudinary `/raw/download` URL from a stored `res.cloudinary.com/.../raw/upload/...` URL.
 * Works even when public PDF delivery is blocked (401) on Cloudinary free-tier accounts.
 */
export function buildSignedCloudinaryRawDownloadUrl(rawSecureUrl: string): string | null {
  if (!env.cloudinaryCloudName || !env.cloudinaryApiKey || !env.cloudinaryApiSecret) {
    return null;
  }
  const match = rawSecureUrl.match(/\/raw\/upload\/(?:v\d+\/)?(.+?)(?:\?.*)?$/i);
  if (!match) return null;
  const publicId = decodeURIComponent(match[1]);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = buildSignature({ public_id: publicId, timestamp, type: 'upload' }, env.cloudinaryApiSecret);
  const qs = new URLSearchParams({
    api_key: env.cloudinaryApiKey,
    public_id: publicId,
    timestamp,
    type: 'upload',
    signature,
  });
  return `https://api.cloudinary.com/v1_1/${encodeURIComponent(env.cloudinaryCloudName)}/raw/download?${qs.toString()}`;
}
