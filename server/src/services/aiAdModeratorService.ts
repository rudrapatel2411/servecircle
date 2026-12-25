import { GoogleGenAI, type Part } from '@google/genai';
import { env } from '../config/env.js';

export interface AdAiModerationResult {
  decision: 'APPROVE' | 'REJECT' | 'MANUAL_REVIEW';
  confidence: number;
  reason: string;
  flags: string[];
}

const UNSAFE_AD_PATTERNS = [
  /\b(porn|xxx|nude|escort|betting|gambling|casino|matka|satta|drug|weed|cocaine|weapon|gun|fake\s+govt|aadhaar\s+bypass)\b/i,
  /\b(100%\s+guaranteed\s+double\s+money|lottery\s+winner|click\s+here\s+free\s+iphone|hack\s+account)\b/i,
];

const GIBBERISH_PATTERN = /^(.)\1{5,}$|^(asdf|qwerty|test+|xxxx|zzzz)+$/i;

function parseDataImage(raw: string): { mimeType: string; data: string } | null {
  const m = raw.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i);
  if (!m) return null;
  return {
    mimeType: m[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : m[1].toLowerCase(),
    data: m[2],
  };
}

function runDeterministicAdCheck(params: {
  title: string;
  description: string;
  category: string;
  ctaUrl?: string;
}): AdAiModerationResult {
  const text = `${params.title} ${params.description}`.trim();

  for (const pat of UNSAFE_AD_PATTERNS) {
    if (pat.test(text)) {
      return {
        decision: 'REJECT',
        confidence: 95,
        reason: 'Prohibited, misleading, or unsafe promotional keywords detected by ServeCircle policy filter.',
        flags: ['POLICY_VIOLATION'],
      };
    }
  }

  if (GIBBERISH_PATTERN.test(params.title.trim()) || GIBBERISH_PATTERN.test(params.description.trim())) {
    return {
      decision: 'REJECT',
      confidence: 92,
      reason: 'Advertisement title or description appears to be placeholder/spam text.',
      flags: ['SPAM_TEXT'],
    };
  }

  if (params.ctaUrl) {
    const u = params.ctaUrl.trim();
    if (/^(javascript|data|vbscript):/i.test(u)) {
      return {
        decision: 'REJECT',
        confidence: 99,
        reason: 'Unsafe CTA link protocol.',
        flags: ['UNSAFE_URL'],
      };
    }
    if (!u.startsWith('/') && !/^https?:\/\//i.test(u)) {
      return {
        decision: 'MANUAL_REVIEW',
        confidence: 65,
        reason: 'CTA link format requires quick admin check.',
        flags: ['CHECK_URL'],
      };
    }
  }

  return {
    decision: 'APPROVE',
    confidence: 86,
    reason: 'Clean local business/service promotion passing ServeCircle safety & quality policy.',
    flags: [],
  };
}

let adAiClient: GoogleGenAI | null = null;
function getAiClient(): GoogleGenAI | null {
  if (!env.geminiApiKey) return null;
  if (!adAiClient) adAiClient = new GoogleGenAI({ apiKey: env.geminiApiKey });
  return adAiClient;
}

/**
 * Analyzes submitted advertisements (text + primary photo across EN/HI/GU/Ginglish) using Gemini
 * with a fast deterministic policy fallback so safe ads go live immediately while risky ads are blocked/flagged.
 */
export async function moderateAdvertisementWithAi(params: {
  title: string;
  description: string;
  category: string;
  city: string;
  ctaUrl?: string;
  images: string[];
}): Promise<AdAiModerationResult> {
  const baseline = runDeterministicAdCheck(params);
  if (baseline.decision === 'REJECT') {
    return baseline;
  }

  const client = getAiClient();
  if (!client) {
    return baseline;
  }

  try {
    const parts: Part[] = [
      {
        text: [
          `You are ServeCircle's AI Advertisement Moderator for an Indian local services marketplace.`,
          `Users post ads in English, Hindi, Gujarati, Hinglish, or Ginglish (Romanized Gujarati).`,
          `Inspect the ad copy and attached photo (if present). Respond ONLY with valid JSON:`,
          `{"decision": "APPROVE" | "REJECT" | "MANUAL_REVIEW", "confidence": number (0-100), "reason": "concise 1-sentence reason <= 160 chars", "flags": string[]}`,
          `Rules:`,
          `- APPROVE (confidence >= 80): genuine local business, home service, food, repair, salon, tutoring, community event, store offer.`,
          `- REJECT: adult/NSFW, hate speech, illegal goods, gambling, financial scam, gibberish spam, or offensive photo.`,
          `- MANUAL_REVIEW: ambiguous claims, unclear image, or borderline external link.`,
          `Title: ${params.title}`,
          `Description: ${params.description}`,
          `Category: ${params.category} | City: ${params.city}`,
          `CTA URL: ${params.ctaUrl || 'None'}`,
        ].join('\n'),
      },
    ];

    const firstImg = params.images?.[0] || '';
    const parsedImg = parseDataImage(firstImg);
    if (parsedImg && parsedImg.data.length <= 2_200_000) {
      parts.push({
        inlineData: {
          mimeType: parsedImg.mimeType,
          data: parsedImg.data,
        },
      });
    }

    const response = await Promise.race([
      client.models.generateContent({
        model: env.geminiModel,
        contents: [{ role: 'user', parts }],
        config: { responseMimeType: 'application/json', temperature: 0.1 },
      }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('AD_MOD_TIMEOUT')), 3500)),
    ]);

    const rawText = (response as { text?: string })?.text || '';
    const parsed = JSON.parse(rawText) as Partial<AdAiModerationResult>;
    const confidence = Number(parsed.confidence);
    if (!Number.isFinite(confidence)) return baseline;

    const decision =
      parsed.decision === 'REJECT'
        ? 'REJECT'
        : parsed.decision === 'APPROVE' && confidence >= 80
        ? 'APPROVE'
        : 'MANUAL_REVIEW';

    return {
      decision,
      confidence: Math.min(100, Math.max(0, Math.round(confidence))),
      reason: String(parsed.reason || baseline.reason).slice(0, 220),
      flags: Array.isArray(parsed.flags) ? parsed.flags.map((f) => String(f)).slice(0, 5) : [],
    };
  } catch {
    return baseline;
  }
}
