import crypto from 'crypto';
import { env } from '../config/env.js';
import { AppError } from './errors.js';

const PREFIX = 'SCID1:';

function getKey(): Buffer {
  const secret = process.env.ID_CARD_SECRET || env.jwtSecret || 'servecircle-id-card-secret';
  return crypto.createHash('sha256').update(secret).digest();
}

export interface EncryptedWorkerQrData {
  wid: string;
  code: string;
  qrt: string;
  iat: number;
}

export function encryptWorkerIdQr(data: Omit<EncryptedWorkerQrData, 'iat'>): string {
  const payload: EncryptedWorkerQrData = {
    ...data,
    iat: Date.now(),
  };
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptWorkerIdQr(rawQr: string): EncryptedWorkerQrData {
  const trimmed = (rawQr || '').trim();
  if (!trimmed.startsWith(PREFIX)) {
    throw new AppError(
      400,
      'Invalid QR code. Only official encrypted ServeCircle Worker ID cards can be scanned here.',
      'INVALID_SERVECIRCLE_QR'
    );
  }
  const body = trimmed.slice(PREFIX.length);
  const parts = body.split('.');
  if (parts.length !== 3) {
    throw new AppError(400, 'Corrupted ServeCircle QR payload.', 'INVALID_SERVECIRCLE_QR');
  }
  try {
    const iv = Buffer.from(parts[0], 'base64url');
    const tag = Buffer.from(parts[1], 'base64url');
    const ciphertext = Buffer.from(parts[2], 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', getKey(), iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(decrypted) as EncryptedWorkerQrData;
    if (!parsed?.wid || !parsed?.code || !parsed?.qrt) {
      throw new Error('Missing fields');
    }
    return parsed;
  } catch {
    throw new AppError(
      400,
      'This QR code could not be verified by ServeCircle.',
      'INVALID_SERVECIRCLE_QR'
    );
  }
}
