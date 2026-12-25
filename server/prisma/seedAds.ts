import 'dotenv/config';
import { AdPlacement, AdStatus, UserRole } from '@prisma/client';
import { prisma } from '../src/lib/prisma.js';
import { computeAdPriceQuote, getAdPricingConfig, invalidateAdSpotlightCache } from '../src/services/adService.js';

interface SeedAdItem {
  adCode: string;
  title: string;
  description: string;
  category: string;
  city: string;
  targetAllCities: boolean;
  images: string[];
  ctaLabel: string;
  ctaUrl: string;
  placement: AdPlacement;
  durationDays: number;
  viewsCount: number;
  clicksCount: number;
  savesCount: number;
  langTag: 'Gujarati' | 'Ginglish';
}

const SEED_ADS: SeedAdItem[] = [
  // ── 1. Bhavnagar ────────────────────────────────────────────────────────
  {
    adCode: 'AD-GJ-BHV-01',
    title: 'ભાવનગર એસી સર્વિસ અને ગેસ રિફિલ – ₹399 થી શરૂ',
    description:
      'ગરમીમાં એસી ઠંડુ નથી થતું? ભાવનગરમાં 45 મિનિટમાં ઘરે આવીને ફોમ-જેટ ક્લીનિંગ, ગેસ રિફિલ અને લીકેજ ચેક. 30 દિવસની સર્વિસ વોરંટી સાથે!',
    category: 'Electronics & AC',
    city: 'Bhavnagar',
    targetAllCities: false,
    images: ['/ac-repair-uploaded.png'],
    ctaLabel: 'હમણાં બુક કરો',
    ctaUrl: '/customer/book?service=ac-repair',
    placement: AdPlacement.PLATFORM_AND_MEDIA,
    durationDays: 30,
    viewsCount: 412,
    clicksCount: 68,
    savesCount: 29,
    langTag: 'Gujarati',
  },
  {
    adCode: 'AD-GJ-BHV-02',
    title: 'Bhavnagar Special: Ghar nu Kitchen & Bathroom Deep Clean 20% Off!',
    description:
      'Chikna tiles, chimney grease ane bathroom hard-water stains ekdum saaf! Verified Bhavnagar team eco-friendly chemicals sathe ghare aavse. Aaj j slot book karo.',
    category: 'Home Services',
    city: 'Bhavnagar',
    targetAllCities: false,
    images: ['/kitchen-clean-uploaded.jpg', '/bathroom-clean-uploaded.jpg'],
    ctaLabel: 'Slot Book Karo',
    ctaUrl: '/customer/cleaning-hygiene',
    placement: AdPlacement.MEDIA_ONLY,
    durationDays: 15,
    viewsCount: 285,
    clicksCount: 41,
    savesCount: 19,
    langTag: 'Ginglish',
  },

  // ── 2. Ahmedabad ────────────────────────────────────────────────────────
  {
    adCode: 'AD-GJ-AMD-01',
    title: 'અમદાવાદ શુભ પ્રસંગ કેટરિંગ – લાઈવ ગુજરાતી થાળી અને સ્વીટ્સ',
    description:
      'લગ્ન, વાસ્તુ, જન્મદિવસ કે કોર્પોરેટ ઇવેન્ટ માટે શુદ્ધ ઘીના પકવાન, લાઈવ ઢોકળા-ફાફડા કાઉન્ટર અને હાઇજિનિક સર્વિસ. ફ્રી મેનુ ક્વોટેશન મેળવો!',
    category: 'Food & Catering',
    city: 'Ahmedabad',
    targetAllCities: false,
    images: ['/images/services/food-catering.jpg', '/images/services/event-catering.jpg'],
    ctaLabel: 'ફ્રી ક્વોટ લો',
    ctaUrl: '/customer/food-kitchen',
    placement: AdPlacement.PLATFORM_AND_MEDIA,
    durationDays: 30,
    viewsCount: 634,
    clicksCount: 112,
    savesCount: 54,
    langTag: 'Gujarati',
  },
  {
    adCode: 'AD-GJ-AMD-02',
    title: 'Ahmedabad Car Detailing & Foam Wash – Tamare Ghare Aavi Ne!',
    description:
      'SG Highway, Satellite ke Bopal — traffic ma car gandi thai gayi chhe? Interior vacuum, ceramic polish ane waterless foam wash doorstep par. ₹499 ma full shine!',
    category: 'Automotive',
    city: 'Ahmedabad',
    targetAllCities: false,
    images: ['/car-detailing-uploaded.jpg', '/car-wash-uploaded.png'],
    ctaLabel: 'Car Wash Book Karo',
    ctaUrl: '/customer/vehicle-services',
    placement: AdPlacement.MEDIA_ONLY,
    durationDays: 21,
    viewsCount: 390,
    clicksCount: 57,
    savesCount: 31,
    langTag: 'Ginglish',
  },

  // ── 3. Surat ────────────────────────────────────────────────────────────
  {
    adCode: 'AD-GJ-SRT-01',
    title: 'સુરત બ્રાઈડલ મેકઅપ અને હોમ બ્યુટી સલૂન – ઘરે બેઠા લક્ઝરી ટચ',
    description:
      'વેસુ, અડાજણ અને પીપલોદમાં સર્ટિફાઇડ મેકઅપ આર્ટિસ્ટ હવે તમારા ઘરે! પ્રી-બ્રાઈડલ ફેશિયલ, હેર સ્ટાઈલિંગ અને સાડી ડ્રેપિંગ બ્રાન્ડેડ કિટ્સ સાથે.',
    category: 'Local Business',
    city: 'Surat',
    targetAllCities: false,
    images: ['/makeup-artist-uploaded.jpg', '/beauty-home-uploaded.jpg'],
    ctaLabel: 'અપોઇન્ટમેન્ટ બુક કરો',
    ctaUrl: '/customer/book?service=makeup-artist',
    placement: AdPlacement.MEDIA_ONLY,
    durationDays: 30,
    viewsCount: 518,
    clicksCount: 89,
    savesCount: 47,
    langTag: 'Gujarati',
  },
  {
    adCode: 'AD-GJ-SRT-02',
    title: 'Surat Society & Flat Pest Control – Cockroach & Termite Free Ghar!',
    description:
      'Varasdar ke navu ghar shift karo chho? Herbal gel treatment vagar koi smell thi 100% pest-free guarantee. Surat na badha areas ma same-day visit available!',
    category: 'Home Services',
    city: 'Surat',
    targetAllCities: false,
    images: ['/pest-control-uploaded.jpg'],
    ctaLabel: 'Inspect Book Karo',
    ctaUrl: '/customer/book?service=pest-control',
    placement: AdPlacement.PLATFORM_AND_MEDIA,
    durationDays: 15,
    viewsCount: 445,
    clicksCount: 73,
    savesCount: 28,
    langTag: 'Ginglish',
  },

  // ── 4. Vadodara ─────────────────────────────────────────────────────────
  {
    adCode: 'AD-GJ-BRC-01',
    title: 'વડોદરા હોમ ટ્યુશન અને સ્પોકન ઇંગ્લિશ – 1-ઓન-1 પર્સનલ કોચિંગ',
    description:
      'અલકાપુરી, ગોત્રી અને માંજલપુરમાં બોર્ડ પરીક્ષા, મેથ્સ-સાયન્સ અને ફ્લુઅન્ટ ઇંગ્લિશ માટે અનુભવી શિક્ષકો. પ્રથમ ડેમો સેશન બિલકુલ ફ્રી!',
    category: 'Education & Tuition',
    city: 'Vadodara',
    targetAllCities: false,
    images: ['/home-tuition-uploaded.jpg'],
    ctaLabel: 'ફ્રી ડેમો બુક કરો',
    ctaUrl: '/customer/book?service=home-tuition',
    placement: AdPlacement.PLATFORM_AND_MEDIA,
    durationDays: 30,
    viewsCount: 367,
    clicksCount: 62,
    savesCount: 35,
    langTag: 'Gujarati',
  },
  {
    adCode: 'AD-GJ-BRC-02',
    title: 'Vadodara Birthday & Anniversary Decor – Royal Theme Ghare Set Karo!',
    description:
      'Balloon arch, LED neon backdrop, floral entrance ane live DJ setup — tame bas guests invite karo, baki badhu amari Vadodara event team sambhali leshe!',
    category: 'Events & Weddings',
    city: 'Vadodara',
    targetAllCities: false,
    images: ['/images/services/event-birthday.jpg', '/images/services/event-lighting.jpg'],
    ctaLabel: 'Theme Quote Lo',
    ctaUrl: '/customer/events',
    placement: AdPlacement.MEDIA_ONLY,
    durationDays: 15,
    viewsCount: 312,
    clicksCount: 49,
    savesCount: 26,
    langTag: 'Ginglish',
  },

  // ── 5. Rajkot ───────────────────────────────────────────────────────────
  {
    adCode: 'AD-GJ-RJT-01',
    title: 'રાજકોટ સોફા, કાર્પેટ અને મેટ્રેસ શેમ્પૂ ક્લીનિંગ – 99% ડસ્ટ રિમૂવલ',
    description:
      'કાલાવડ રોડ અને યુનિવર્સિટી રોડ પર ફાસ્ટ ડ્રાય ઇન્જેક્શન-એક્સટ્રેક્શન મશીનથી સોફા એકદમ નવા જેવા! માત્ર 60 મિનિટમાં બેક્ટેરિયા અને ડાઘ દૂર કરો.',
    category: 'Home Services',
    city: 'Rajkot',
    targetAllCities: false,
    images: ['/sofa-cleaning-uploaded.jpg'],
    ctaLabel: 'સોફા ક્લીન કરાવો',
    ctaUrl: '/customer/book?service=sofa-cleaning',
    placement: AdPlacement.MEDIA_ONLY,
    durationDays: 15,
    viewsCount: 294,
    clicksCount: 44,
    savesCount: 22,
    langTag: 'Gujarati',
  },
  {
    adCode: 'AD-GJ-RJT-02',
    title: 'Rajkot Plumber & Electrician Express – 30 Min Ma Ghar Haajar!',
    description:
      'Nal tapke chhe ke MCB trip thay chhe? Rajkot ma verified senior technician fixed rate par aavse. Koi hidden charge nahi, kaam pachhi j payment!',
    category: 'Home Services',
    city: 'Rajkot',
    targetAllCities: false,
    images: ['/electrician-visit-uploaded.png', '/plumbing-fix-uploaded.png'],
    ctaLabel: 'Technician Bolavo',
    ctaUrl: '/customer/home-repairs',
    placement: AdPlacement.PLATFORM_AND_MEDIA,
    durationDays: 30,
    viewsCount: 478,
    clicksCount: 84,
    savesCount: 33,
    langTag: 'Ginglish',
  },

  // ── 6. Gandhinagar ──────────────────────────────────────────────────────
  {
    adCode: 'AD-GJ-GND-01',
    title: 'ગાંધીનગર સોસાયટી સ્માર્ટ CCTV અને ડોરબેલ ઇન્સ્ટોલેશન પેકેજ',
    description:
      'સેક્ટર 1 થી 30 અને સરગાસણમાં ઘર તથા સોસાયટી માટે HD નાઇટ-વિઝન CCTV, Wi-Fi મેશ અને સ્માર્ટ વિડિયો ડોરબેલ ફિટિંગ. મોબાઇલ વ્યૂ સેટઅપ ફ્રી!',
    category: 'Real Estate & Society',
    city: 'Gandhinagar',
    targetAllCities: false,
    images: ['/smart-doorbell-uploaded.jpg', '/wifi-setup-uploaded.jpg'],
    ctaLabel: 'સેટઅપ બુક કરો',
    ctaUrl: '/customer/society',
    placement: AdPlacement.PLATFORM_AND_MEDIA,
    durationDays: 30,
    viewsCount: 336,
    clicksCount: 55,
    savesCount: 24,
    langTag: 'Gujarati',
  },
  {
    adCode: 'AD-GJ-GND-02',
    title: 'Gandhinagar Pure Veg & Jain Ghar-Jevu Tiffin – Monthly Plan Ready!',
    description:
      'Office ke PG ma bahar nu khai ne thaki gaya? Swaminarayan & Jain friendly tiffin, garma-garam rotli, dal-bhaat ane 2 shaak roj time par delivery!',
    category: 'Food & Catering',
    city: 'Gandhinagar',
    targetAllCities: false,
    images: ['/images/services/food-tiffin.jpg', '/images/services/food-home-chef.jpg'],
    ctaLabel: 'Tiffin Trial Lo',
    ctaUrl: '/customer/food-kitchen',
    placement: AdPlacement.MEDIA_ONLY,
    durationDays: 15,
    viewsCount: 264,
    clicksCount: 39,
    savesCount: 18,
    langTag: 'Ginglish',
  },

  // ── 7. Mumbai ───────────────────────────────────────────────────────────
  {
    adCode: 'AD-GJ-BOM-01',
    title: 'મુંબઈ ગુજરાતી ફેમિલી આઉટસ્ટેશન કેબ અને એરપોર્ટ પિકઅપ – 24x7',
    description:
      'મુંબઈ થી સુરત, વડોદરા, અમદાવાદ કે શિરડી-લોનાવાલા માટે ક્લીન ઇનોવા ક્રિસ્ટા અને વેરિફાઇડ ગુજરાતી-ભાષી ડ્રાઇવર. ઝીરો કેન્સલેશન ગેરંટી!',
    category: 'Local Business',
    city: 'Mumbai',
    targetAllCities: false,
    images: ['/images/services/travel-outstation.jpg', '/images/services/travel-airport.jpg'],
    ctaLabel: 'કેબ બુક કરો',
    ctaUrl: '/customer/travel',
    placement: AdPlacement.MEDIA_ONLY,
    durationDays: 30,
    viewsCount: 589,
    clicksCount: 96,
    savesCount: 41,
    langTag: 'Gujarati',
  },
  {
    adCode: 'AD-GJ-BOM-02',
    title: 'Mumbai Gujarati Home Chef & Farsan Party – Ghare Live Rasoi!',
    description:
      'Borivali, Kandivali, Ghatkopar ke South Mumbai — weekend par undhiyu, khaman, jalebi ke authentic thali banava mate trained Gujarati Maharaj book karo!',
    category: 'Food & Catering',
    city: 'Mumbai',
    targetAllCities: false,
    images: ['/cook-for-day-uploaded.jpg', '/images/services/food-home-chef.jpg'],
    ctaLabel: 'Chef Book Karo',
    ctaUrl: '/customer/food-kitchen',
    placement: AdPlacement.PLATFORM_AND_MEDIA,
    durationDays: 21,
    viewsCount: 521,
    clicksCount: 91,
    savesCount: 44,
    langTag: 'Ginglish',
  },

  // ── 8. Pune ─────────────────────────────────────────────────────────────
  {
    adCode: 'AD-GJ-PNQ-01',
    title: 'પુણે સિનિયર સિટીઝન હોમ કેર અને પર્સનલ ફિઝિયોથેરાપી સપોર્ટ',
    description:
      'વડીલોની ઘરે જ કાળજી, બ્લડ પ્રેશર-શુગર મોનિટરિંગ, દવા રિમાઇન્ડર અને ઘૂંટણ-કમરના દુખાવા માટે સર્ટિફાઇડ ફિઝિયોથેરાપિસ્ટ વિઝિટ.',
    category: 'Health & Wellness',
    city: 'Pune',
    targetAllCities: false,
    images: ['/elder-care-uploaded.jpg', '/yoga-instructor-uploaded.jpg'],
    ctaLabel: 'વિઝિટ બુક કરો',
    ctaUrl: '/customer/health',
    placement: AdPlacement.PLATFORM_AND_MEDIA,
    durationDays: 30,
    viewsCount: 348,
    clicksCount: 58,
    savesCount: 27,
    langTag: 'Gujarati',
  },
  {
    adCode: 'AD-GJ-PNQ-02',
    title: 'Pune Weekend Lonavala & Mahabaleshwar SUV – Family Trip Special!',
    description:
      'Pune thi Gujarat ke Lonavala family trip plan chhe? Pushback seats, AC Innova/Ertiga ane polite chauffeur sathe instant rate quote pao — zero hidden toll.',
    category: 'General',
    city: 'Pune',
    targetAllCities: false,
    images: ['/images/services/travel-weekend.jpg', '/images/services/travel-luxury.jpg'],
    ctaLabel: 'Trip Quote Lo',
    ctaUrl: '/customer/travel',
    placement: AdPlacement.MEDIA_ONLY,
    durationDays: 15,
    viewsCount: 276,
    clicksCount: 42,
    savesCount: 16,
    langTag: 'Ginglish',
  },

  // ── 9. All Cities (Pan-Platform & Pan-Media) ────────────────────────────
  {
    adCode: 'AD-GJ-ALL-01',
    title: 'સર્વસર્કલ હોમ પેઇન્ટિંગ અને વોટરપ્રૂફિંગ – ચોમાસા પહેલા સુરક્ષિત ઘર',
    description:
      'તમારા બધા શહેરોમાં ઉપલબ્ધ! એશિયન પેઇન્ટ્સ એક્સપર્ટ ફિનિશ, ડસ્ટ-ફ્રી સેન્ડિંગ અને ફ્રી કલર કન્સલ્ટેશન સાથે 1-વર્ષની વોરંટી.',
    category: 'Home Services',
    city: 'Ahmedabad',
    targetAllCities: true,
    images: ['/painter-pro-uploaded.png'],
    ctaLabel: 'ફ્રી ઇન્સ્પેક્શન',
    ctaUrl: '/customer/book?service=painter-pro',
    placement: AdPlacement.PLATFORM_AND_MEDIA,
    durationDays: 30,
    viewsCount: 742,
    clicksCount: 128,
    savesCount: 63,
    langTag: 'Gujarati',
  },
  {
    adCode: 'AD-GJ-ALL-02',
    title: 'Badha City Ma Live! Custom Celebration Cakes & Wedding Photography',
    description:
      'Birthday cake hoy ke pre-wedding shoot — Gujarat & Maharashtra na badha city ma verified bakers ane 4K photographers ek j click ma book karo!',
    category: 'Events & Weddings',
    city: 'Surat',
    targetAllCities: true,
    images: ['/images/services/food-cake.jpg', '/images/services/event-photography.jpg'],
    ctaLabel: 'Explore Karo',
    ctaUrl: '/customer/browse',
    placement: AdPlacement.MEDIA_ONLY,
    durationDays: 30,
    viewsCount: 615,
    clicksCount: 104,
    savesCount: 52,
    langTag: 'Ginglish',
  },
];

async function main() {
  console.log('Seeding Gujarati & Ginglish advertisements across all cities...');

  const [b2bUser, adminUser] = await Promise.all([
    prisma.user.findFirst({
      where: { role: UserRole.B2B_CLIENT },
      select: { id: true, role: true, email: true },
    }),
    prisma.user.findFirst({
      where: { role: UserRole.ADMIN },
      select: { id: true, role: true, email: true },
    }),
  ]);

  const creator = b2bUser || adminUser;
  if (!creator) {
    throw new Error('No B2B_CLIENT or ADMIN user found. Run main prisma:seed first.');
  }

  const pricingConfig = await getAdPricingConfig();
  const now = new Date();

  let platformCount = 0;
  let mediaOnlyCount = 0;
  let gujaratiCount = 0;
  let ginglishCount = 0;

  for (let i = 0; i < SEED_ADS.length; i++) {
    const item = SEED_ADS[i];
    const quote = computeAdPriceQuote({
      placement: item.placement,
      durationDays: item.durationDays,
      targetAllCities: item.targetAllCities,
      config: pricingConfig,
    });

    const startsAt = new Date(now.getTime() - (SEED_ADS.length - i) * 3600_000);
    const expiresAt = new Date(now.getTime() + item.durationDays * 86_400_000);

    await prisma.advertisement.upsert({
      where: { adCode: item.adCode },
      update: {
        title: item.title,
        description: item.description,
        category: item.category,
        city: item.city,
        targetAllCities: item.targetAllCities,
        images: item.images,
        ctaLabel: item.ctaLabel,
        ctaUrl: item.ctaUrl,
        placement: item.placement,
        durationDays: quote.durationDays,
        pricePerDayInr: quote.pricePerDayInr,
        discountPct: quote.discountPct,
        totalAmountInr: quote.totalAmountInr,
        paymentStatus: 'PAID_DEMO',
        status: AdStatus.APPROVED,
        reviewedById: adminUser?.id ?? null,
        reviewedAt: startsAt,
        startsAt,
        expiresAt,
      },
      create: {
        adCode: item.adCode,
        creatorId: creator.id,
        creatorRole: creator.role,
        title: item.title,
        description: item.description,
        category: item.category,
        city: item.city,
        targetAllCities: item.targetAllCities,
        images: item.images,
        ctaLabel: item.ctaLabel,
        ctaUrl: item.ctaUrl,
        placement: item.placement,
        durationDays: quote.durationDays,
        pricePerDayInr: quote.pricePerDayInr,
        discountPct: quote.discountPct,
        totalAmountInr: quote.totalAmountInr,
        paymentStatus: 'PAID_DEMO',
        status: AdStatus.APPROVED,
        reviewedById: adminUser?.id ?? null,
        reviewedAt: startsAt,
        startsAt,
        expiresAt,
        viewsCount: item.viewsCount,
        clicksCount: item.clicksCount,
        savesCount: item.savesCount,
      },
    });

    if (item.placement === AdPlacement.PLATFORM_AND_MEDIA) platformCount++;
    else mediaOnlyCount++;
    if (item.langTag === 'Gujarati') gujaratiCount++;
    else ginglishCount++;
  }

  invalidateAdSpotlightCache();

  console.log(
    `Seeded ${SEED_ADS.length} ads (${gujaratiCount} Gujarati, ${ginglishCount} Ginglish | ${platformCount} PLATFORM_AND_MEDIA, ${mediaOnlyCount} MEDIA_ONLY) across all 8 cities + All-Cities.`
  );
}

main()
  .catch((err) => {
    console.error('Failed to seed advertisements:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
