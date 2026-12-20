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
