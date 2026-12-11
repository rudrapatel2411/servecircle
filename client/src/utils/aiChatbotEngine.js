const STORAGE_PREFIX = 'servecircle_ai_chats_v1_';

export function getChatStorageKey(userId) {
  return `${STORAGE_PREFIX}${userId || 'guest'}`;
}

export function createNewConversation(panel = 'customer') {
  const now = Date.now();
  return {
    id: `chat_${now}_${Math.random().toString(36).slice(2, 7)}`,
    title: 'New Conversation',
    createdAt: now,
    updatedAt: now,
    panel,
    messages: [],
  };
}

export function loadConversations(userId, panel = 'customer') {
  try {
    const raw = localStorage.getItem(getChatStorageKey(userId));
    if (!raw) return [createNewConversation(panel)];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return [createNewConversation(panel)];
    }
    return parsed;
  } catch {
    return [createNewConversation(panel)];
  }
}

export function saveConversations(userId, conversations) {
  try {
    const trimmed = conversations.slice(0, 30);
    localStorage.setItem(getChatStorageKey(userId), JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
}

export function buildConversationTitle(text) {
  const cleaned = String(text || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'New Conversation';
  return cleaned.length > 36 ? `${cleaned.slice(0, 36)}...` : cleaned;
}

export function formatRelativeTime(timestamp) {
  if (!timestamp) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  const d = new Date(timestamp);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export const QUICK_PROMPTS = [
  { label: 'Book a home service', prompt: 'How do I book an AC repair or electrician quickly?' },
  { label: 'Emergency SOS help', prompt: 'I need urgent emergency service right now' },
  { label: 'Plans & FAST mode', prompt: 'Which subscription plan unlocks FAST booking?' },
  { label: 'Wallet & coupons', prompt: 'How do ServePoints, wallet and coupon codes work?' },
];

export function generateAiReply(userText, { panel = 'customer', userName = 'there' } = {}) {
  const q = String(userText || '').toLowerCase();

  if (/\b(hi|hello|hey|namaste|kem cho|hii|helo)\b/.test(q)) {
    return {
      text: `Hi ${userName}! I'm ServeCircle AI. You can type or use the mic to ask me about booking services, Emergency SOS, live tracking, warranty, wallet/coupons, or subscription plans.`,
      actions: [
        { label: 'Browse Services', path: '/customer/browse' },
        { label: 'My Bookings', path: '/customer/bookings' },
      ],
    };
  }

  if (/(emerg|sos|urgent|short circuit|gas leak|water leak|lockout|112|turant)/.test(q)) {
    return {
      text: 'For urgent situations, use **Emergency SOS**. It bypasses regular queues and dispatches your request straight to ServeCircle Admin Ops for immediate technician assignment.',
      actions: [
        { label: 'Open Emergency SOS', path: '/customer/emergency' },
      ],
    };
  }

  if (/(book|ac|plumb|electri|clean|repair|carpenter|appliance|salon|pest|service|chaiye|chahiye|karvana|karna)/.test(q)) {
    return {
      text: 'You can browse all 110+ verified services by category or search in Hindi, Gujarati, Hinglish, or English. Choose **FAST** mode for instant nearby matching or **ADVANCE** mode to schedule a slot.',
      actions: [
        { label: 'Browse Services', path: '/customer/browse' },
        { label: 'Book Now', path: '/customer/book' },
      ],
    };
  }

  if (/(plan|subscri|ultra|pro|plus|free|fast mode|membership)/.test(q)) {
    return {
      text: 'ServeCircle offers **FREE, PLUS, PRO, and ULTRA** plans. Higher tiers unlock **FAST** instant dispatch on eligible services, extended service warranty (up to 15 days), and priority support.',
      actions: [
        { label: 'View Plans', path: '/customer/subscriptions' },
      ],
    };
  }

  if (/(wallet|point|servepoint|coupon|promo|discount|pay|upi|cash|visiting fee|199)/.test(q)) {
    return {
      text: 'You can pay via **Wallet, UPI, Card, or Cash**. Completing an in-app payment earns **5% ServePoints cashback**, and you can apply private promo/coupon codes right inside the Live Tracking settlement screen.',
      actions: [
        { label: 'Open Wallet', path: '/customer/wallet' },
        { label: 'Track Bookings', path: '/customer/bookings' },
      ],
    };
  }

  if (/(track|otp|status|where|kaha|worker|arrived|location|live)/.test(q)) {
    return {
      text: 'Open **My Bookings** to view live GPS worker tracking, ETA, and your 4-digit Start OTP (revealed once the technician marks **Arrived** at your doorstep).',
      actions: [
        { label: 'View My Bookings', path: '/customer/bookings' },
      ],
    };
  }

  if (/(warranty|damage|claim|rework|guarantee|verify|qr|id card)/.test(q)) {
    return {
      text: 'Every eligible completed booking includes **Service Warranty** (free rework) and **Damage Cover up to ₹10,000**. You can also scan a technician’s ServeCircle QR ID Card to verify their identity.',
      actions: [
        { label: 'Warranty & Cover', path: '/customer/warranty' },
        { label: 'Trust & Safety', path: '/customer/trust-safety' },
      ],
    };
  }

  if (panel === 'worker') {
    return {
      text: 'As a ServeCircle partner, keep your Duty switch **Online** with GPS enabled to receive live jobs, track route navigation, and manage your schedule & earnings.',
      actions: [
        { label: 'Live Jobs', path: '/worker/jobs' },
        { label: 'Earnings', path: '/worker/earnings' },
      ],
    };
  }

  return {
    text: `I got your message: "${String(userText).trim()}". I can help you book a home service, check Emergency SOS, track a live booking, explore subscription plans, or check your wallet & warranty.`,
    actions: [
      { label: 'Browse Services', path: '/customer/browse' },
      { label: 'My Bookings', path: '/customer/bookings' },
    ],
  };
}
