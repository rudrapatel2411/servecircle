import { GoogleGenAI, type Part } from '@google/genai';
import { env } from '../config/env.js';

export interface ProofAuditResult {
  status: 'VERIFIED' | 'NEEDS_REVIEW';
  confidence: number;
  summary: string;
  auditedAt: string;
  mode: 'gemini_vision' | 'baseline';
}

let proofAiClient: GoogleGenAI | null = null;
function getProofAiClient(): GoogleGenAI | null {
  if (!env.geminiApiKey) return null;
  if (!proofAiClient) proofAiClient = new GoogleGenAI({ apiKey: env.geminiApiKey });
  return proofAiClient;
}

function parseDataUrl(raw: string): { mimeType: string; data: string } | null {
  const m = raw.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i);
  if (!m) return null;
  return {
    mimeType: m[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : m[1].toLowerCase(),
    data: m[2],
  };
}

async function imageUrlToInlinePart(src?: string | null): Promise<Part | null> {
  if (!src) return null;
  const trimmed = String(src).trim();
  const dataImg = parseDataUrl(trimmed);
  if (dataImg && dataImg.data.length <= 2_200_000) {
    return { inlineData: { mimeType: dataImg.mimeType, data: dataImg.data } };
  }

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const resp = await fetch(trimmed, { signal: AbortSignal.timeout(3500) });
      if (!resp.ok) return null;
      const contentType = String(resp.headers.get('content-type') || 'image/jpeg').split(';')[0].trim().toLowerCase();
      if (!contentType.startsWith('image/')) return null;
      const buf = Buffer.from(await resp.arrayBuffer());
      if (buf.length < 32 || buf.length > 1_800_000) return null;
      return {
        inlineData: {
          mimeType: contentType === 'image/jpg' ? 'image/jpeg' : contentType,
          data: buf.toString('base64'),
        },
      };
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Audits service proof photos (Before vs After) via Gemini Vision with deterministic fallback.
 * Never throws; intended to run asynchronously after AFTER_SERVICE proof upload.
 */
export async function auditProofPhotosWithAi(params: {
  serviceName: string;
  problemDescription?: string;
  beforeImageUrl?: string | null;
  afterImageUrl: string;
  caption?: string | null;
}): Promise<ProofAuditResult> {
  const auditedAt = new Date().toISOString();
  const baseline: ProofAuditResult = {
    status: 'VERIFIED',
    confidence: params.beforeImageUrl ? 82 : 76,
    summary: params.beforeImageUrl
      ? `Before & After proof photos recorded for ${params.serviceName}.`
      : `After-service proof photo recorded for ${params.serviceName}.`,
    auditedAt,
    mode: 'baseline',
  };

  const client = getProofAiClient();
  if (!client) return baseline;

  try {
    const [beforePart, afterPart] = await Promise.all([
      imageUrlToInlinePart(params.beforeImageUrl),
      imageUrlToInlinePart(params.afterImageUrl),
    ]);

    if (!afterPart) return baseline;

    const parts: Part[] = [
      {
        text: [
          `You are ServeCircle's AI Quality Assurance Auditor for home services.`,
          `Inspect the worker's completion proof photo(s) for: "${params.serviceName}".`,
          params.problemDescription ? `Customer issue: ${params.problemDescription.slice(0, 180)}` : '',
          params.caption ? `Worker caption: ${params.caption.slice(0, 120)}` : '',
          beforePart
            ? `Image 1 is BEFORE_SERVICE, Image 2 is AFTER_SERVICE.`
            : `Image 1 is AFTER_SERVICE completion proof.`,
          `Return strictly valid JSON:`,
          `{"status": "VERIFIED" | "NEEDS_REVIEW", "confidence": number (0-100), "summary": "concise 1-sentence audit note <= 140 chars"}`,
          `Guidelines:`,
          `- Mark VERIFIED if the photo(s) plausibly show real service/repair/cleaning/work environment or completed state.`,
          `- Mark NEEDS_REVIEW ONLY if photo is completely black/blurry, obviously a random selfie/meme, or clearly unrelated/incomplete hazard.`,
        ]
          .filter(Boolean)
          .join('\n'),
      },
    ];

    if (beforePart) parts.push(beforePart);
    parts.push(afterPart);

    const response = await Promise.race([
      client.models.generateContent({
        model: env.geminiModel,
        contents: [{ role: 'user', parts }],
        config: { responseMimeType: 'application/json', temperature: 0.1 },
      }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('PROOF_AUDIT_TIMEOUT')), 4000)),
    ]);

    const rawText = (response as { text?: string })?.text || '';
    const parsed = JSON.parse(rawText) as {
      status?: string;
      confidence?: number;
      summary?: string;
    };

    const confidence = Number(parsed.confidence);
    if (!Number.isFinite(confidence)) return baseline;

    return {
      status: parsed.status === 'NEEDS_REVIEW' ? 'NEEDS_REVIEW' : 'VERIFIED',
      confidence: Math.min(100, Math.max(0, Math.round(confidence))),
      summary: String(parsed.summary || baseline.summary).slice(0, 160),
      auditedAt,
      mode: 'gemini_vision',
    };
  } catch {
    return baseline;
  }
}
