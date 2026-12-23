import { BookingMode, PrismaClient, SubscriptionTier } from '@prisma/client';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const CATEGORY_SLUG_MAP: Record<string, string> = {
  'home-repairs': 'home-repairs',
  'vehicle-services': 'vehicle-services',
  cleaning: 'cleaning-hygiene',
  'cleaning-hygiene': 'cleaning-hygiene',
  'home-it': 'home-it-smart-devices',
  'home-it-smart-devices': 'home-it-smart-devices',
  'care-family': 'care-family',
  'utility-daily': 'utility-daily-help',
  'utility-daily-help': 'utility-daily-help',
  'learning-support': 'learning-support',
  'property-services': 'property-society',
  'property-society': 'property-society',
  'festive-seasonal': 'seasonal-festive',
  'seasonal-festive': 'seasonal-festive',
  'furniture-decor': 'furniture-decor',
  'garden-outdoor': 'garden-outdoor',
  relocation: 'packers-movers',
  'packers-movers': 'packers-movers',
  'health-wellness': 'health-wellness',
  'kids-elderly': 'kids-elderly-care',
  'kids-elderly-care': 'kids-elderly-care',
  'pet-services': 'pet-services',
  'food-kitchen': 'food-kitchen',
  'travel-commute': 'travel-commute',
  'society-management': 'society-management',
  events: 'events-hub',
  'events-hub': 'events-hub',
};

export const SERVICE_SKILL_SLUG_MAP: Record<string, string> = {
  'ac-repair': 'home-repairs--ac-technician',
  'electrician-visit': 'home-repairs--electrician',
  'plumbing-fix': 'home-repairs--plumber',
  'carpenter-visit': 'home-repairs--carpenter',
  'painter-pro': 'home-repairs--painter',
  'geyser-repair': 'home-repairs--electrician',
  'locksmith-pro': 'home-repairs--carpenter',
  'appliance-install': 'home-repairs--electrician',
  'chimney-service': 'home-repairs--ac-technician',
  'water-purifier': 'home-repairs--plumber',
  'electrical-safety': 'home-repairs--electrician',

  'car-wash': 'vehicle-services--car-washing-detailing',
  'bike-repair': 'vehicle-services--bike-mechanic',
  'battery-jumpstart': 'vehicle-services--auto-electrician',
  'dent-paint': 'vehicle-services--car-mechanic',
  'car-detailing': 'vehicle-services--car-washing-detailing',
  'bike-puncture': 'vehicle-services--tyre-puncture-alignment',
  'windshield-repair': 'vehicle-services--car-mechanic',
  'engine-coolant': 'vehicle-services--car-mechanic',

  'deep-clean': 'cleaning-hygiene--home-deep-cleaning',
  'sofa-cleaning': 'cleaning-hygiene--sofa-carpet-cleaning',
  'pest-control': 'cleaning-hygiene--pest-control-specialist',
  'water-tank-clean': 'cleaning-hygiene--water-tank-cleaning',
  'bathroom-deep-clean': 'cleaning-hygiene--kitchen-bathroom-cleaning',
  'kitchen-deep-clean': 'cleaning-hygiene--kitchen-bathroom-cleaning',
  'fridge-cleaning': 'cleaning-hygiene--kitchen-bathroom-cleaning',

  'birthday-decor': 'events-hub--theme-balloon-floral-decorator',
  'catering-service': 'events-hub--party-event-coordinator',
  'dj-setup': 'events-hub--sound-dj-setup-specialist',
  'photographer-pro': 'events-hub--candid-event-photographer',
  'stage-lighting': 'events-hub--sound-dj-setup-specialist',
  'anchor-emcee': 'events-hub--party-event-coordinator',

  'wifi-setup': 'home-it-smart-devices--wifi-router-setup',
  'cctv-setup': 'home-it-smart-devices--cctv-installation',
  'smart-doorbell': 'home-it-smart-devices--smart-tv-home-automation',
  'smart-tv-setup': 'home-it-smart-devices--smart-tv-home-automation',
  'pc-tuneup': 'home-it-smart-devices--laptop-pc-repair',
  'printer-install': 'home-it-smart-devices--printer-network-support',
  'home-theater-sync': 'home-it-smart-devices--smart-tv-home-automation',

  'elder-care': 'care-family--senior-citizen-companion',
  'beauty-home': 'care-family--patient-caretaker',
  'makeup-artist': 'care-family--patient-caretaker',
  'yoga-instructor': 'learning-support--personal-yoga-fitness-coach',
  'cook-for-day': 'utility-daily-help--cook-assistant',

  'driver-demand': 'travel-commute--daily-city-car-driver',
  'packers-helper': 'packers-movers--loading-unloading-porter',
  'errand-boy': 'utility-daily-help--grocery-daily-errands',
  'laundry-pickup': 'utility-daily-help--clothes-laundry-ironing',
  'ironing-help': 'utility-daily-help--clothes-laundry-ironing',

  'home-tuition': 'learning-support--private-home-tutor',
  'seniors-computer': 'learning-support--private-home-tutor',
  'spoken-english': 'learning-support--english-language-coach',
  'coding-tutor': 'learning-support--private-home-tutor',
  'resume-writing': 'learning-support--english-language-coach',

  'tenant-ready': 'property-society--facility-supervisor',
  'rental-inspection': 'property-society--facility-supervisor',
  'pest-pre-purchase': 'cleaning-hygiene--pest-control-specialist',
  'house-appraisal': 'property-society--facility-supervisor',
  'key-management': 'property-society--society-security-guard',

  waterproofing: 'seasonal-festive--monsoon-roof-waterproofing',
  'diwali-prep': 'seasonal-festive--pre-diwali-deep-cleaner',
  'air-purifier-service': 'home-repairs--ac-technician',
  'christmas-tree-decor': 'seasonal-festive--festive-light-cascading-tech',
  'holi-color-clean': 'seasonal-festive--holi-party-cleanup',

  'furniture-assembly': 'furniture-decor--modular-wardrobe-assembly',
  'furniture-polish': 'furniture-decor--custom-furniture-carpenter',
  'interior-design': 'furniture-decor--wallpaper-wall-panel-installer',
  'wallpaper-install': 'furniture-decor--wallpaper-wall-panel-installer',
  'sofa-upholstery': 'furniture-decor--upholstery-cushion-maker',
  'curtain-installation': 'furniture-decor--custom-furniture-carpenter',
  'modular-kitchen-fix': 'furniture-decor--modular-wardrobe-assembly',

  'plant-care': 'garden-outdoor--professional-gardener',
  'lawn-mowing': 'garden-outdoor--lawn-mower-trimmer',
  'welding-gate-fix': 'property-society--gate-intercom-tech',
  'drip-irrigation': 'garden-outdoor--professional-gardener',
  'garden-design': 'garden-outdoor--balcony-planter-designer',
  'outdoor-lighting': 'home-repairs--electrician',

  'full-home-shifting': 'packers-movers--household-shifting-mover',
  'single-item-transport': 'packers-movers--loading-unloading-porter',
  'storage-vault': 'packers-movers--household-shifting-mover',
  'office-shifting': 'packers-movers--household-shifting-mover',
  'packing-supplies': 'packers-movers--fragile-packing-specialist',
  'vehicle-transit': 'packers-movers--transit-truck-driver',

  'doctor-visit': 'health-wellness--certified-home-nurse',
  physiotherapy: 'health-wellness--home-physiotherapist',
  'lab-diagnostics': 'health-wellness--blood-sample-collector',
  'nurse-home-care': 'health-wellness--certified-home-nurse',
  'mental-wellbeing': 'health-wellness--elderly-healthcare-assistant',
  'fitness-trainer': 'learning-support--personal-yoga-fitness-coach',
  'video-consult': 'health-wellness--certified-home-nurse',
  'health-session': 'health-wellness--home-physiotherapist',
  'pharmacy-delivery': 'utility-daily-help--grocery-daily-errands',

  babysitting: 'kids-elderly-care--certified-nanny-babysitter',
  'special-needs-care': 'kids-elderly-care--elderly-bedside-assistant',
  'newborn-nanny': 'kids-elderly-care--infant-caregiver',
  'seniors-activity-companion': 'kids-elderly-care--elderly-bedside-assistant',

  'pet-grooming': 'pet-services--professional-pet-groomer',
  'vet-visit': 'pet-services--vet-assistant-at-home',
  'pet-walking': 'pet-services--certified-dog-walker',
  'pet-sitting': 'pet-services--pet-boarding-sitting-caretaker',
  'aquarium-cleaning': 'pet-services--pet-boarding-sitting-caretaker',

  'home-chef': 'food-kitchen--gourmet-home-chef',
  'tiffin-subscription': 'food-kitchen--north-south-indian-family-cook',
  'custom-cake': 'food-kitchen--custom-cake-baker-decorator',
  'banquet-catering': 'food-kitchen--mughlai-biryani-master',
  'dietician-plan': 'food-kitchen--gourmet-home-chef',

  'airport-transfer': 'travel-commute--airport-commute-driver',
  'outstation-chauffeur': 'travel-commute--verified-outstation-chauffeur',
  'luxury-cab': 'travel-commute--luxury-car-chauffeur',
  'weekend-getaway-driver': 'travel-commute--verified-outstation-chauffeur',

  'rwa-bulk-clean': 'cleaning-hygiene--home-deep-cleaning',
  'society-security': 'society-management--biometric-guard-supervisor',
  'rwa-pest-spray': 'cleaning-hygiene--pest-control-specialist',
  'cctv-gate-sync': 'society-management--rwa-desk-coordinator',
};

// ADVANCE-oriented services where Ultra unlocks FAST mode (configurable demo defaults)
const ULTRA_FAST_UNLOCKED_SLUGS = new Set([
  'deep-clean',
  'sofa-cleaning',
  'bathroom-deep-clean',
  'kitchen-deep-clean',
  'water-tank-clean',
  'pest-control',
  'full-home-shifting',
  'single-item-transport',
  'waterproofing',
  'car-detailing',
  'dent-paint',
]);

// Strictly ADVANCE-only services (even Ultra must schedule in ADVANCE)
const STRICT_ADVANCE_ONLY_SLUGS = new Set([
  'office-shifting',
  'vehicle-transit',
  'storage-vault',
  'house-appraisal',
  'interior-design',
  'banquet-catering',
  'birthday-decor',
  'tiffin-subscription',
  'tenant-ready',
  'rwa-bulk-clean',
  'cctv-gate-sync',
  'custom-cake',
]);

// Roadside/emergency FAST-only services
const FAST_ONLY_SLUGS = new Set(['battery-jumpstart', 'bike-puncture']);

// Emergency-eligible services
const EMERGENCY_ELIGIBLE_SLUGS = new Set([
  'electrician-visit',
  'plumbing-fix',
  'locksmith-pro',
  'ac-repair',
  'battery-jumpstart',
  'bike-puncture',
]);

// Premium/concierge service gated for FREE plan (requires PLUS+)
const PLUS_AND_ABOVE_ONLY_SLUGS = new Set(['luxury-cab']);

const WORKFLOW_ARCHETYPES = {
  ac_repair: {
    key: 'ac_repair',
    title: 'AC & Appliance Inspection Workflow',
    requiresBeforePhoto: true,
    requiresAfterPhoto: true,
    supportsQuotation: true,
    steps: [
      { key: 'inspection', label: 'Unit Inspection & Fault Check' },
      { key: 'fault_details', label: 'Fault & Refrigerant / Electrical Diagnosis' },
      { key: 'parts_work', label: 'Repair / Parts Replacement & Cleaning' },
      { key: 'testing', label: 'Cooling, Airflow & Ampere Testing' },
    ],
    fields: [
      { key: 'acType', label: 'Unit Type', type: 'select', options: ['Split Inverter', 'Window AC', 'Cassette / Tower'], default: 'Split Inverter' },
      { key: 'tonnage', label: 'Capacity', type: 'select', options: ['1.0 Ton', '1.5 Ton', '2.0 Ton+'], default: '1.5 Ton' },
      { key: 'units', label: 'Units', type: 'number', min: 1, max: 5, default: 1 },
      { key: 'primaryIssue', label: 'Primary Issue', type: 'select', options: ['Routine Service', 'Low Cooling', 'Water Leakage', 'Gas Leak', 'Noise / Tripping'], default: 'Routine Service' },
    ],
  },
  cleaning: {
    key: 'cleaning',
    title: 'Cleaning & Hygiene Scope Workflow',
    requiresBeforePhoto: true,
    requiresAfterPhoto: true,
    supportsQuotation: true,
    steps: [
      { key: 'area_check', label: 'Area & Surface Assessment' },
      { key: 'scope_confirm', label: 'Cleaning Scope & Chemical Check' },
      { key: 'checklist', label: 'Room-by-Room Deep Clean Checklist' },
      { key: 'completion', label: 'Final Walkthrough & Sanitization Sign-off' },
    ],
    fields: [
      { key: 'homeConfig', label: 'Area / Home Size', type: 'select', options: ['1 BHK', '2 BHK', '3 BHK', '4 BHK / Villa', 'Commercial'], default: '2 BHK' },
      { key: 'focusZones', label: 'Priority Zones', type: 'text', placeholder: 'Kitchen, Bathrooms, Balcony, Sofa...', default: '' },
    ],
  },
  vehicle_services: {
    key: 'vehicle_services',
    title: 'Vehicle Inspection & Service Workflow',
    requiresBeforePhoto: true,
    requiresAfterPhoto: true,
    supportsQuotation: true,
    steps: [
      { key: 'vehicle_details', label: 'Vehicle Details & Odometer Check' },
      { key: 'inspection', label: 'Mechanical / Body / Battery Inspection' },
      { key: 'service_execution', label: 'Service & Parts Application' },
      { key: 'testing', label: 'Safety & Road/Function Test' },
    ],
    fields: [
      { key: 'vehicleCategory', label: 'Vehicle Type', type: 'select', options: ['Two-Wheeler', 'Hatchback', 'Sedan', 'SUV / 7-Seater'], default: 'Hatchback' },
      { key: 'vehicleNumber', label: 'Vehicle Model / Registration (Optional)', type: 'text', placeholder: 'e.g., Swift / GJ-01-XX-0000', default: '' },
    ],
  },
  relocation: {
    key: 'relocation',
    title: 'Relocation Inventory & Transit Workflow',
    requiresBeforePhoto: true,
    requiresAfterPhoto: true,
    supportsQuotation: true,
    steps: [
      { key: 'inventory', label: 'Inventory Count & Condition Tagging' },
      { key: 'packing', label: 'Protective Packing & Cushioning' },
      { key: 'movement', label: 'Loading & Transit Movement' },
      { key: 'delivery', label: 'Unloading & Delivery Sign-off' },
    ],
    fields: [
      { key: 'floorLift', label: 'Floor & Lift Access', type: 'select', options: ['Ground / Service Lift', 'Stairs (1-2 Floors)', 'Stairs (3+ Floors)'], default: 'Ground / Service Lift' },
      { key: 'packingType', label: 'Packing Grade', type: 'select', options: ['Standard Wrap', '3-Layer Fragile Protection'], default: 'Standard Wrap' },
    ],
  },
  electrical_plumbing: {
    key: 'electrical_plumbing',
    title: 'Technical Repair & Safety Workflow',
    requiresBeforePhoto: false,
    requiresAfterPhoto: true,
    supportsQuotation: true,
    steps: [
      { key: 'safety_isolation', label: 'Safety Isolation & Diagnostics' },
      { key: 'repair_execution', label: 'Repair / Fixture Work' },
      { key: 'testing', label: 'Voltage / Pressure & Leakage Test' },
    ],
    fields: [
      { key: 'fixturePoints', label: 'Number of Points / Fixtures', type: 'select', options: ['1 Point / Fixture', '2-3 Points', '4+ Points / Full Room'], default: '1 Point / Fixture' },
      { key: 'partsSupply', label: 'Spare Parts', type: 'select', options: ['Customer has parts', 'Technician supplies standard ISI parts'], default: 'Customer has parts' },
    ],
  },
  common: {
    key: 'common',
    title: 'Standard Service Execution Workflow',
    requiresBeforePhoto: false,
    requiresAfterPhoto: false,
    supportsQuotation: true,
    steps: [
      { key: 'verify_scope', label: 'Confirm Service Scope on Site' },
      { key: 'execute', label: 'Perform Service Tasks' },
      { key: 'complete', label: 'Final Quality Check & Handover' },
    ],
    fields: [
      { key: 'specialInstructions', label: 'Special Requirements', type: 'text', placeholder: 'Any access notes or preferences', default: '' },
    ],
  },
};

function resolveWorkflowKey(slug: string, catSlug: string): string {
  if (['food-kitchen', 'travel-commute', 'events-hub'].includes(catSlug)) return 'quote_first';
  if (['ac-repair', 'chimney-service', 'air-purifier-service'].includes(slug)) return 'ac_repair';
  if (catSlug === 'cleaning-hygiene' || ['holi-color-clean', 'diwali-prep', 'rwa-bulk-clean'].includes(slug)) return 'cleaning';
  if (catSlug === 'vehicle-services') return 'vehicle_services';
  if (catSlug === 'packers-movers' || slug === 'packers-helper') return 'relocation';
  if (catSlug === 'home-repairs') return 'electrical_plumbing';
  return 'common';
}

export async function seedBookingAndSubscriptionSystem(prisma: PrismaClient) {
  // 1. Seed PlatformConfig defaults (clearly marked as demo defaults)
  const configs = [
    {
      key: 'matching_config',
      description: 'Progressive radius FAST matching configuration (Demo defaults, Admin-configurable)',
      isDemoSetting: true,
      value: {
        stageRadiiKm: [4, 8, 15],
        stageDurationsSec: [45, 45, 60],
        maxDeadlineSec: 150,
        requestExpirySec: 60,
        presenceFreshnessSec: 120,
        schedulerTickMs: 2000,
        isDemoDefault: true,
      },
    },
    {
      key: 'commercial_config',
      description: 'Commission (25% flat), deposit, OTP, cancellation & cash ledger rules (Demo defaults, Admin-configurable)',
      isDemoSetting: true,
      value: {
        defaultCommissionPct: 25,
        advanceDepositPct: 20,
        cancellationFeeGraceMin: 5,
        cancellationFeePct: 10,
        otpExpiryMin: 15,
        otpMaxAttempts: 5,
        cashDueLimitInr: 5000,
        isDemoDefault: true,
      },
    },
    {
      key: 'workflow_archetypes',
      description: 'Configurable service-category execution workflows and checklists',
      isDemoSetting: false,
      value: WORKFLOW_ARCHETYPES,
    },
  ];

  for (const cfg of configs) {
    await prisma.platformConfig.upsert({
      where: { key: cfg.key },
      update: {
        description: cfg.description,
        isDemoSetting: cfg.isDemoSetting,
        ...(cfg.key === 'commercial_config' ? { value: cfg.value } : {}),
      },
      create: cfg,
    });
  }

  // 2. Seed 4 Profitable Indian-Market Subscription Plans: FREE, PLUS, PRO, ULTRA
  const plansData = [
    {
      code: SubscriptionTier.FREE,
      name: 'Free',
      tagline: 'Pay-per-service essentials with standard matching',
      monthlyPriceInr: 0,
      sixMonthPriceInr: 0,
      yearlyPriceInr: 0,
      durationDays: 3650,
      discountPct: 0,
      maxDiscountPerBookingInr: 0,
      monthlyDiscountCapInr: 0,
      minOrderForDiscountInr: 299,
      platformFeePct: 5,
      platformFeeCapInr: 99,
      cashbackPct: 1,
      cashbackCapInr: 50,
      defaultAllowFast: true,
      defaultAllowAdvance: true,
      matchingPriority: 0,
      allowSeniorPreference: false,
      warrantyDays: 7,
      supportTier: 'STANDARD',
      isDemoPlan: true,
      perks: [
        'Access standard catalog services',
        'FAST on-demand for eligible quick services',
        'ADVANCE scheduling for all scheduled services',
        '5% platform fee (capped at ₹99) + 1% ServePoints',
        '7-day basic workmanship warranty',
      ],
    },
    {
      code: SubscriptionTier.PLUS,
      name: 'Plus',
      tagline: 'Smart everyday savings for regular Indian households',
      monthlyPriceInr: 149,
      sixMonthPriceInr: 749,
      yearlyPriceInr: 1299,
      durationDays: 30,
      discountPct: 6,
      maxDiscountPerBookingInr: 150,
      monthlyDiscountCapInr: 600,
      minOrderForDiscountInr: 299,
      platformFeePct: 2,
      platformFeeCapInr: 49,
      cashbackPct: 2,
      cashbackCapInr: 100,
      defaultAllowFast: true,
      defaultAllowAdvance: true,
      matchingPriority: 10,
      allowSeniorPreference: false,
      warrantyDays: 15,
      supportTier: 'PRIORITY_CHAT',
      isDemoPlan: true,
      perks: [
        '6% service discount (up to ₹150/booking, ₹600/mo)',
        'Low 2% platform fee (capped at ₹49)',
        '2% ServePoints cashback (up to ₹100/booking)',
        'Priority matching rank (+10) & premium fleet access',
        '15-day workmanship warranty & priority chat',
      ],
    },
    {
      code: SubscriptionTier.PRO,
      name: 'Pro',
      tagline: 'Zero platform fee, Senior preference & 30-day warranty',
      monthlyPriceInr: 349,
      sixMonthPriceInr: 1749,
      yearlyPriceInr: 2999,
      durationDays: 30,
      discountPct: 10,
      maxDiscountPerBookingInr: 300,
      monthlyDiscountCapInr: 1500,
      minOrderForDiscountInr: 299,
      platformFeePct: 0,
      platformFeeCapInr: 0,
      cashbackPct: 3,
      cashbackCapInr: 150,
      defaultAllowFast: true,
      defaultAllowAdvance: true,
      matchingPriority: 20,
      allowSeniorPreference: true,
      warrantyDays: 30,
      supportTier: 'PRIORITY_CALL',
      isDemoPlan: true,
      perks: [
        '10% service discount (up to ₹300/booking, ₹1,500/mo)',
        '₹0 platform convenience fee on all bookings',
        '3% ServePoints cashback (up to ₹150/booking)',
        'Priority matching rank (+20) & Senior technician only',
        '30-day workmanship warranty & priority call support',
      ],
    },
    {
      code: SubscriptionTier.ULTRA,
      name: 'Ultra',
      tagline: 'Top priority, zero fee, ad-free & FAST unlock on heavy services',
      monthlyPriceInr: 699,
      sixMonthPriceInr: 3499,
      yearlyPriceInr: 5999,
      durationDays: 30,
      discountPct: 12,
      maxDiscountPerBookingInr: 500,
      monthlyDiscountCapInr: 3000,
      minOrderForDiscountInr: 299,
      platformFeePct: 0,
      platformFeeCapInr: 0,
      cashbackPct: 4,
      cashbackCapInr: 250,
      defaultAllowFast: true,
      defaultAllowAdvance: true,
      matchingPriority: 35,
      allowSeniorPreference: true,
      warrantyDays: 45,
      supportTier: 'DEDICATED_CONCIERGE',
      isDemoPlan: true,
      perks: [
        '12% service discount (up to ₹500/booking, ₹3,000/mo)',
        '₹0 platform fee + 4% ServePoints (up to ₹250/booking)',
        'FAST booking unlocked on select ADVANCE services',
        'Top matching priority (+35), Senior only & Ad-free app',
        '45-day workmanship warranty & dedicated concierge',
      ],
    },
  ];

  const savedPlans = new Map<SubscriptionTier, { id: string; code: SubscriptionTier }>();
  for (const plan of plansData) {
    const saved = await prisma.subscriptionPlan.upsert({
      where: { code: plan.code },
      update: {
        name: plan.name,
        tagline: plan.tagline,
        monthlyPriceInr: plan.monthlyPriceInr,
        sixMonthPriceInr: plan.sixMonthPriceInr,
        yearlyPriceInr: plan.yearlyPriceInr,
        durationDays: plan.durationDays,
        discountPct: plan.discountPct,
        maxDiscountPerBookingInr: plan.maxDiscountPerBookingInr,
        monthlyDiscountCapInr: plan.monthlyDiscountCapInr,
        minOrderForDiscountInr: plan.minOrderForDiscountInr,
        platformFeePct: plan.platformFeePct,
        platformFeeCapInr: plan.platformFeeCapInr,
        cashbackPct: plan.cashbackPct,
        cashbackCapInr: plan.cashbackCapInr,
        matchingPriority: plan.matchingPriority,
        allowSeniorPreference: plan.allowSeniorPreference,
        warrantyDays: plan.warrantyDays,
        supportTier: plan.supportTier,
        perks: plan.perks,
        isDemoPlan: true,
        isActive: true,
      },
      create: plan,
    });
    savedPlans.set(plan.code, saved);
  }

  // 3. Load canonical DB categories & skills
  const dbCategories = await prisma.serviceCategory.findMany();
  const dbSkills = await prisma.serviceSkill.findMany();
  const categoryBySlug = new Map(dbCategories.map((c) => [c.slug, c]));
  const skillBySlug = new Map(dbSkills.map((s) => [s.slug, s]));

  // 4. Load existing 110 services from client/src/data/servicesCatalog.json (+ 4 specialized hub slugs)
  const catalogPath = path.resolve(__dirname, '../../client/src/data/servicesCatalog.json');
  const rawCatalog: Array<{
    serviceId: string;
    name: string;
    category: string;
    subCategory: string;
    basePrice: number;
    description: string;
    tags?: string[];
    isActive?: boolean;
  }> = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));

  const extraHubServices = [
    {
      serviceId: 'electrical-safety',
      name: 'Home Electrical Safety Check',
      subCategory: 'home-repairs',
      basePrice: 599,
      description: 'Comprehensive MCB load audit, earthing resistance test, and socket safety inspection.',
      tags: ['electrical-safety', 'home-repairs', 'safety-audit'],
      isActive: true,
    },
    {
      serviceId: 'video-consult',
      name: 'Doctor Video Consultation',
      subCategory: 'health-wellness',
      basePrice: 299,
      description: 'Pre-visit consultation with certified home health specialist.',
      tags: ['video-consult', 'health-wellness'],
      isActive: true,
    },
    {
      serviceId: 'health-session',
      name: 'Physiotherapy & Home Care',
      subCategory: 'health-wellness',
      basePrice: 599,
      description: 'Guided therapeutic mobility and home rehabilitation session.',
      tags: ['health-session', 'health-wellness'],
      isActive: true,
    },
    {
      serviceId: 'pharmacy-delivery',
      name: 'Medicine Express Home Delivery',
      subCategory: 'health-wellness',
      basePrice: 199,
      description: 'Verified prescription pharmacy pickup and doorstep delivery.',
      tags: ['pharmacy-delivery', 'health-wellness'],
      isActive: true,
    },
  ];

  const allServices = [...rawCatalog, ...extraHubServices];

  for (const item of allServices) {
    const dbCatSlug = CATEGORY_SLUG_MAP[item.subCategory] || item.subCategory;
    const cat = categoryBySlug.get(dbCatSlug);
    const dbSkillSlug = SERVICE_SKILL_SLUG_MAP[item.serviceId];
    const skill = dbSkillSlug ? skillBySlug.get(dbSkillSlug) : undefined;

    if (!cat || !skill) {
      throw new Error(`Catalog mapping missing for service=${item.serviceId} (cat=${dbCatSlug}, skill=${dbSkillSlug})`);
    }

    const isQuoteFirstCat = ['food-kitchen', 'travel-commute', 'events-hub'].includes(dbCatSlug);
    const isUltraUnlockedAdvance = !isQuoteFirstCat && ULTRA_FAST_UNLOCKED_SLUGS.has(item.serviceId);
    const isStrictAdvance = isQuoteFirstCat || STRICT_ADVANCE_ONLY_SLUGS.has(item.serviceId);
    const isAdvanceOriented = isUltraUnlockedAdvance || isStrictAdvance;
    const isFastOnly = !isQuoteFirstCat && FAST_ONLY_SLUGS.has(item.serviceId);

    const defaultBookingMode = isAdvanceOriented ? BookingMode.ADVANCE : BookingMode.FAST;
    const allowFast = isAdvanceOriented ? false : true;
    const allowAdvance = isFastOnly ? false : true;
    const workflowKey = resolveWorkflowKey(item.serviceId, dbCatSlug);
    const workflowConfig =
      (WORKFLOW_ARCHETYPES as Record<string, unknown>)[workflowKey] || WORKFLOW_ARCHETYPES.common;

    const savedService = await prisma.serviceCatalogItem.upsert({
      where: { slug: item.serviceId },
      update: {
        name: item.name,
        description: item.description,
        categoryId: cat.id,
        requiredSkillId: skill.id,
        basePrice: item.basePrice,
        standardPrice: item.basePrice,
        premiumPrice: Math.round(item.basePrice * 1.9),
        defaultBookingMode,
        allowFast,
        allowAdvance,
        isAdvanceOriented,
        isEmergencyEligible: EMERGENCY_ELIGIBLE_SLUGS.has(item.serviceId),
        workflowKey,
        workflowConfig,
        tags: item.tags ?? [],
        isActive: item.isActive ?? true,
      },
      create: {
        slug: item.serviceId,
        name: item.name,
        description: item.description,
        categoryId: cat.id,
        requiredSkillId: skill.id,
        basePrice: item.basePrice,
        standardPrice: item.basePrice,
        premiumPrice: Math.round(item.basePrice * 1.9),
        defaultBookingMode,
        allowFast,
        allowAdvance,
        isAdvanceOriented,
        isEmergencyEligible: EMERGENCY_ELIGIBLE_SLUGS.has(item.serviceId),
        estimatedDurationMin: isAdvanceOriented ? 120 : 60,
        workflowKey,
        workflowConfig,
        tags: item.tags ?? [],
        isActive: item.isActive ?? true,
      },
    });

    // Seed explicit PlanServiceEntitlement overrides when a service has special plan behavior
    const freeBlocked = PLUS_AND_ABOVE_ONLY_SLUGS.has(item.serviceId);
    if (isAdvanceOriented || isFastOnly || freeBlocked) {
      for (const tier of [SubscriptionTier.FREE, SubscriptionTier.PLUS, SubscriptionTier.PRO, SubscriptionTier.ULTRA]) {
        const plan = savedPlans.get(tier)!;
        const canAccess = tier === SubscriptionTier.FREE && freeBlocked ? false : true;
        const ultraFast = tier === SubscriptionTier.ULTRA && isUltraUnlockedAdvance;
        const planAllowFast = !canAccess ? false : isFastOnly ? true : isAdvanceOriented ? ultraFast : true;
        const planAllowAdvance = !canAccess ? false : isFastOnly ? false : true;

        await prisma.planServiceEntitlement.upsert({
          where: { planId_serviceId: { planId: plan.id, serviceId: savedService.id } },
          update: {
            canAccessService: canAccess,
            allowFast: planAllowFast,
            allowAdvance: planAllowAdvance,
            ultraFastUnlocked: ultraFast,
          },
          create: {
            planId: plan.id,
            serviceId: savedService.id,
            canAccessService: canAccess,
            allowFast: planAllowFast,
            allowAdvance: planAllowAdvance,
            ultraFastUnlocked: ultraFast,
            notes: ultraFast
              ? 'Ultra plan unlocks FAST matching for this ADVANCE-oriented service'
              : freeBlocked && tier === SubscriptionTier.FREE
              ? 'Available on Plus, Pro & Ultra plans'
              : undefined,
          },
        });
      }
    }
  }

  return { serviceCount: allServices.length, plans: savedPlans };
}
