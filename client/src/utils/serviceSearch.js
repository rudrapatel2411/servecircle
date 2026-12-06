import servicesEn from '../i18n/services_en.json';
import servicesHi from '../i18n/services_hi.json';
import servicesGu from '../i18n/services_gu.json';

const STOP_WORDS = new Set([
  'my', 'the', 'is', 'are', 'in', 'on', 'at', 'to', 'for', 'of', 'a', 'an', 'and', 'or',
  'i', 'need', 'want', 'book', 'get', 'not', 'working', 'hai', 'hain', 'ka', 'ki', 'ke',
  'karna', 'chahiye', 'mere', 'ghar', 'me', 'mein', 'che', 'chhe', 'karvu', 'se', 'please',
  'service', 'services', 'repair', 'fix', 'home', 'help', 'with',
]);

// Precise domain synonym map: query term -> related domain terms (phrase or whole-word matched)
const SYNONYM_MAP = {
  ac: ['ac', 'air conditioner', 'cooling', 'thanda', 'split', 'window', 'compressor'],
  cooling: ['ac', 'air conditioner', 'fridge', 'refrigerator', 'cooling'],
  thanda: ['ac', 'fridge', 'cooling'],
  fridge: ['fridge', 'refrigerator'],
  fan: ['electrician', 'fan', 'wiring', 'switch'],
  pankha: ['electrician', 'fan', 'wiring', 'switch'],
  bijli: ['electrician', 'wiring', 'switch', 'mcb', 'power', 'electrical'],
  light: ['electrician', 'lighting', 'lights', 'lamp', 'bulb'],
  switch: ['electrician', 'switch', 'socket', 'wiring'],
  wire: ['electrician', 'wiring', 'electrical'],
  wiring: ['electrician', 'wiring', 'electrical'],
  power: ['electrician', 'electrical', 'inverter', 'mcb'],
  plumber: ['plumber', 'plumbing', 'pipe', 'leakage', 'tap'],
  nal: ['plumber', 'plumbing', 'tap', 'leakage', 'pipe'],
  tap: ['plumber', 'plumbing', 'tap', 'leakage', 'pipe'],
  pipe: ['plumber', 'plumbing', 'pipe', 'leakage'],
  leak: ['plumber', 'plumbing', 'leakage', 'waterproofing'],
  leaking: ['plumber', 'plumbing', 'leakage', 'waterproofing'],
  leakage: ['plumber', 'plumbing', 'leakage', 'waterproofing'],
  paani: ['plumber', 'water', 'tank', 'purifier', 'ro'],
  pani: ['plumber', 'water', 'tank', 'purifier', 'ro'],
  tanki: ['water tank', 'tank'],
  ro: ['water purifier', 'ro', 'purifier'],
  geyser: ['geyser', 'heater', 'hot water'],
  carpenter: ['carpenter', 'woodwork', 'furniture', 'door', 'cabinet', 'polish'],
  lakdi: ['carpenter', 'wood', 'furniture', 'polish'],
  door: ['carpenter', 'door', 'doorbell', 'locksmith'],
  darwaza: ['carpenter', 'door', 'locksmith'],
  lock: ['locksmith', 'lock', 'key'],
  tala: ['locksmith', 'lock', 'key'],
  chabi: ['locksmith', 'lock', 'key'],
  chavi: ['locksmith', 'lock', 'key'],
  key: ['locksmith', 'key', 'lock'],
  paint: ['painting', 'painter', 'wall', 'denting', 'wallpaper'],
  rang: ['painting', 'painter', 'holi', 'wall'],
  safai: ['cleaning', 'clean', 'deep cleaning', 'sofa', 'carpet', 'bathroom', 'chimney', 'tank'],
  clean: ['cleaning', 'clean', 'deep cleaning'],
  cleaning: ['cleaning', 'clean', 'deep cleaning'],
  jhadu: ['cleaning', 'deep cleaning'],
  pocha: ['cleaning', 'deep cleaning'],
  sofa: ['sofa', 'carpet', 'upholstery'],
  carpet: ['carpet', 'sofa'],
  bathroom: ['bathroom', 'plumber'],
  kitchen: ['kitchen', 'chimney', 'cabinet', 'cook', 'chef'],
  chimney: ['chimney', 'kitchen'],
  pest: ['pest', 'cockroach', 'termite', 'ants', 'mosquito'],
  cockroach: ['pest', 'cockroach'],
  termite: ['pest', 'termite'],
  deemak: ['pest', 'termite'],
  macchar: ['mosquito', 'fogging', 'pest'],
  machhar: ['mosquito', 'fogging', 'pest'],
  mosquito: ['mosquito', 'fogging', 'pest'],
  car: ['car', 'windshield', 'battery', 'driver', 'cab'],
  gadi: ['car', 'bike', 'scooter', 'driver'],
  gaadi: ['car', 'bike', 'scooter', 'driver'],
  bike: ['bike', 'scooter', 'puncture'],
  scooter: ['scooter', 'bike', 'puncture'],
  activa: ['scooter', 'bike', 'puncture'],
  puncture: ['puncture', 'bike', 'scooter'],
  driver: ['driver', 'cab', 'airport', 'outstation'],
  cab: ['cab', 'airport', 'driver'],
  salon: ['salon', 'beauty', 'makeup', 'bridal'],
  beauty: ['beauty', 'salon', 'makeup'],
  makeup: ['makeup', 'bridal', 'beauty'],
  hair: ['salon', 'beauty'],
  baal: ['salon', 'beauty'],
  doctor: ['doctor', 'vet', 'physio'],
  bimaar: ['doctor', 'nurse', 'lab', 'medicine'],
  nurse: ['nurse', 'caregiver'],
  blood: ['blood', 'lab'],
  physio: ['physiotherapy', 'physio'],
  medicine: ['medicine', 'doctor'],
  dawai: ['medicine', 'doctor'],
  yoga: ['yoga', 'fitness'],
  gym: ['fitness', 'trainer'],
  cook: ['cook', 'chef', 'catering', 'tiffin'],
  khana: ['cook', 'chef', 'catering', 'tiffin'],
  chef: ['chef', 'cook', 'catering'],
  tiffin: ['tiffin', 'dabba'],
  dabba: ['tiffin', 'dabba'],
  cake: ['cake', 'birthday'],
  birthday: ['birthday', 'cake', 'party'],
  party: ['party', 'birthday', 'dj', 'catering', 'lighting', 'anchor'],
  wifi: ['wi-fi', 'wifi', 'router'],
  internet: ['wi-fi', 'wifi', 'router'],
  router: ['router', 'wi-fi', 'wifi'],
  tv: ['tv', 'home theater'],
  laptop: ['laptop', 'pc', 'computer'],
  cctv: ['cctv', 'camera'],
  pet: ['pet', 'dog', 'cat', 'vet', 'aquarium'],
  dog: ['dog', 'pet', 'vet'],
  kutta: ['dog', 'pet', 'vet'],
  cat: ['cat', 'pet', 'vet'],
  fish: ['fish', 'aquarium'],
  baby: ['babysitter', 'newborn', 'baby'],
  baccha: ['babysitter', 'newborn', 'baby'],
  elder: ['senior', 'elder', 'caregiver'],
  senior: ['senior', 'elder'],
  shift: ['shifting', 'packers', 'movers', 'storage'],
  packers: ['packers', 'shifting'],
  tutor: ['tutor', 'tuition', 'english', 'coding'],
  tuition: ['tutor', 'tuition'],
  padhai: ['tutor', 'tuition', 'english', 'coding'],
  laundry: ['laundry', 'dry clean', 'ironing'],
  iron: ['ironing', 'press'],
  press: ['ironing', 'press'],
  istri: ['ironing', 'press'],
  garden: ['garden', 'lawn', 'plant', 'balcony'],
  guard: ['security guard', 'security'],
  watchman: ['security guard', 'security'],
};

export function getLocalizedServiceName(svc, t) {
  if (!svc) return '';
  const slug = svc.slug || svc.id;
  if (slug && typeof t === 'function') {
    const translated = t(`services.${slug}.name`, { defaultValue: '' });
    if (translated && translated !== `services.${slug}.name`) return translated;
  }
  return svc.name || '';
}

export function getLocalizedServiceDesc(svc, t) {
  if (!svc) return '';
  const slug = svc.slug || svc.id;
  if (slug && typeof t === 'function') {
    const translated = t(`services.${slug}.description`, { defaultValue: '' });
    if (translated && translated !== `services.${slug}.description`) return translated;
  }
  return svc.description || '';
}

function normalizeText(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(str) {
  const norm = normalizeText(str);
  return norm ? norm.split(' ') : [];
}

function matchPhraseWordBoundary(phrase, fullText) {
  if (!phrase || !fullText) return false;
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|\\s)${escaped}(?:\\s|$)`).test(fullText);
}

function editDistance(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 99;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[a.length][b.length];
}

/**
 * Matches a term against an array of words using whole-word / word-prefix rules
 * so short words like "ac" or "car" never false-match inside "packers" or "carpenter".
 */
function matchTermInWords(term, words, fullText) {
  if (!term) return 0;
  if (term.includes(' ')) {
    return fullText.includes(term) ? 2 : 0;
  }
  for (const w of words) {
    if (w === term) return 2; // exact whole word
    if (term.length >= 3 && w.startsWith(term)) return 1.4; // prefix (e.g. plumb -> plumber/plumbing)
    if (term.length >= 5 && w.includes(term)) return 1.0; // safe long substring
  }
  return 0;
}

function buildServiceIndex(svc, t) {
  const slug = svc.slug || svc.id || '';
  const enEntry = servicesEn[slug] || {};
  const hiEntry = servicesHi[slug] || {};
  const guEntry = servicesGu[slug] || {};

  const primaryName = normalizeText(
    [getLocalizedServiceName(svc, t), svc.name, enEntry.name, hiEntry.name, guEntry.name, slug.replace(/-/g, ' ')].join(' ')
  );
  const categoryName = normalizeText(svc.category?.name || svc.category || '');
  const descText = normalizeText(
    [svc.description, enEntry.description, hiEntry.description, guEntry.description].join(' ')
  );

  return {
    primaryName,
    nameWords: tokenize(primaryName),
    categoryName,
    catWords: tokenize(categoryName),
    descText,
    descWords: tokenize(descText),
  };
}

function scoreTokenAgainstIndex(token, idx) {
  const candidates = SYNONYM_MAP[token] || [token];
  let best = 0;

  for (let i = 0; i < candidates.length; i++) {
    const term = candidates[i];
    const isDirect = term === token;
    const weight = isDirect ? 1 : 0.72;

    const nameHit = matchTermInWords(term, idx.nameWords, idx.primaryName);
    if (nameHit > 0) {
      best = Math.max(best, Math.round(nameHit * 50 * weight));
    }

    const catHit = matchTermInWords(term, idx.catWords, idx.categoryName);
    if (catHit > 0) {
      best = Math.max(best, Math.round(catHit * 18 * weight));
    }

    const descHit = matchTermInWords(term, idx.descWords, idx.descText);
    if (descHit > 0) {
      best = Math.max(best, Math.round(descHit * 10 * weight));
    }
  }

  // Forgiving typo tolerance (edit distance <= 1 for 4-5 chars, <= 2 for 6+ chars) ONLY on nameWords
  if (best === 0 && token.length >= 4) {
    const maxDist = token.length >= 6 ? 2 : 1;
    for (const w of idx.nameWords) {
      if (w.length < 4) continue;
      const dist = editDistance(token, w);
      if (dist <= maxDist) {
        best = Math.max(best, dist === 1 ? 36 : 26);
      }
    }
  }

  return best;
}

/**
 * High-precision, forgiving search across all services (EN/HI/GU + Indian synonyms).
 * Uses word-boundary matching and relative score cutoffs to eliminate unrelated noise.
 */
export function searchServicesSmart(services, rawQuery, t) {
  const cleanQuery = normalizeText(rawQuery);
  if (!cleanQuery) return [];

  const allWords = cleanQuery.split(' ').filter(Boolean);
  const meaningful = allWords.filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
  const tokens = meaningful.length > 0 ? meaningful : allWords;
  if (tokens.length === 0) return [];

  const scoredAll = [];

  for (const svc of services) {
    const idx = buildServiceIndex(svc, t);
    let totalScore = 0;
    let matchedTokenCount = 0;

    // Exact whole-word/phrase boost in service name
    if (matchPhraseWordBoundary(cleanQuery, idx.primaryName)) {
      totalScore += 140;
    }

    for (const token of tokens) {
      const tokenScore = scoreTokenAgainstIndex(token, idx);
      if (tokenScore > 0) {
        matchedTokenCount++;
        totalScore += tokenScore;
      }
    }

    if (totalScore > 0) {
      scoredAll.push({ svc, score: totalScore, matchedTokenCount });
    }
  }

  if (scoredAll.length === 0) return [];

  // Prefer results that match ALL meaningful query tokens when multi-word query has matches
  let pool = scoredAll;
  if (tokens.length >= 2) {
    const fullMatches = scoredAll.filter((x) => x.matchedTokenCount === tokens.length);
    if (fullMatches.length > 0) {
      pool = fullMatches;
    }
  }

  pool.sort((a, b) => b.score - a.score);
  const maxScore = pool[0].score;

  // Relevance cutoff: drop weak noise when strong matches exist
  const minThreshold = maxScore >= 70 ? Math.max(25, Math.round(maxScore * 0.35)) : 15;
  return pool.filter((x) => x.score >= minThreshold).map((x) => x.svc);
}
