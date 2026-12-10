import {
  ApprovalDecision,
  ApplicationStatus,
  AssessmentOutcome,
  DailyAttendanceStatus,
  PrismaClient,
  SkillApprovalStatus,
  TrainingEnrollmentStatus,
  TrainingTestResult,
  TrainingTestType,
  UserRole,
  WorkerLevel,
} from '@prisma/client';
import bcrypt from 'bcryptjs';

interface SkillTrainingRule {
  isTrainingAvailable: boolean;
  trainingDays: number;
  minAttendancePct: number;
  trainingUnavailableReason?: string | null;
}

const SKILL_TRAINING_RULES: Record<string, SkillTrainingRule> = {
  // Home Repairs
  'home-repairs--electrician': { isTrainingAvailable: true, trainingDays: 40, minAttendancePct: 80 },
  'home-repairs--ac-technician': { isTrainingAvailable: true, trainingDays: 45, minAttendancePct: 80 },
  'home-repairs--plumber': { isTrainingAvailable: true, trainingDays: 35, minAttendancePct: 80 },
  'home-repairs--carpenter': { isTrainingAvailable: true, trainingDays: 35, minAttendancePct: 80 },
  'home-repairs--painter': { isTrainingAvailable: true, trainingDays: 25, minAttendancePct: 80 },
  'home-repairs--mason-construction': {
    isTrainingAvailable: false,
    trainingDays: 0,
    minAttendancePct: 80,
    trainingUnavailableReason: 'Heavy on-site civil construction work cannot be safely taught inside an indoor training hub.',
  },

  // Vehicle Services
  'vehicle-services--car-washing-detailing': { isTrainingAvailable: true, trainingDays: 15, minAttendancePct: 80 },
  'vehicle-services--tyre-puncture-alignment': { isTrainingAvailable: true, trainingDays: 20, minAttendancePct: 80 },
  'vehicle-services--bike-mechanic': { isTrainingAvailable: true, trainingDays: 35, minAttendancePct: 80 },
  'vehicle-services--car-mechanic': {
    isTrainingAvailable: false,
    trainingDays: 0,
    minAttendancePct: 80,
    trainingUnavailableReason: 'High-risk engine & lift diagnostics require prior certified automotive workshop experience.',
  },
  'vehicle-services--auto-electrician': {
    isTrainingAvailable: false,
    trainingDays: 0,
    minAttendancePct: 80,
    trainingUnavailableReason: 'High-voltage vehicle ECU/wiring work is excluded from beginner centre training.',
  },

  // Cleaning & Hygiene
  'cleaning-hygiene--home-deep-cleaning': { isTrainingAvailable: true, trainingDays: 15, minAttendancePct: 80 },
  'cleaning-hygiene--sofa-carpet-cleaning': { isTrainingAvailable: true, trainingDays: 18, minAttendancePct: 80 },
  'cleaning-hygiene--kitchen-bathroom-cleaning': { isTrainingAvailable: true, trainingDays: 15, minAttendancePct: 80 },
  'cleaning-hygiene--water-tank-cleaning': { isTrainingAvailable: true, trainingDays: 20, minAttendancePct: 85 },
  'cleaning-hygiene--pest-control-specialist': {
    isTrainingAvailable: false,
    trainingDays: 0,
    minAttendancePct: 80,
    trainingUnavailableReason: 'Requires statutory pesticide/chemical handling license and hazardous safety clearance.',
  },

  // Home IT & Smart Devices
  'home-it-smart-devices--cctv-installation': { isTrainingAvailable: true, trainingDays: 25, minAttendancePct: 80 },
  'home-it-smart-devices--wifi-router-setup': { isTrainingAvailable: true, trainingDays: 20, minAttendancePct: 80 },
  'home-it-smart-devices--laptop-pc-repair': { isTrainingAvailable: true, trainingDays: 35, minAttendancePct: 80 },
  'home-it-smart-devices--smart-tv-home-automation': { isTrainingAvailable: true, trainingDays: 25, minAttendancePct: 80 },
  'home-it-smart-devices--printer-network-support': { isTrainingAvailable: true, trainingDays: 20, minAttendancePct: 80 },

  // Utility & Daily Help
  'utility-daily-help--full-time-house-maid': { isTrainingAvailable: true, trainingDays: 15, minAttendancePct: 80 },
  'utility-daily-help--clothes-laundry-ironing': { isTrainingAvailable: true, trainingDays: 15, minAttendancePct: 80 },
  'utility-daily-help--grocery-daily-errands': { isTrainingAvailable: true, trainingDays: 10, minAttendancePct: 80 },
  'utility-daily-help--cook-assistant': {
    isTrainingAvailable: false,
    trainingDays: 0,
    minAttendancePct: 80,
    trainingUnavailableReason: 'Kitchen & culinary work involves food safety and fire hazards not covered in Rookie centre batches.',
  },

  // Property & Society
  'property-society--society-security-guard': { isTrainingAvailable: true, trainingDays: 20, minAttendancePct: 85 },
  'property-society--facility-supervisor': { isTrainingAvailable: true, trainingDays: 25, minAttendancePct: 80 },
  'property-society--water-pump-operator': { isTrainingAvailable: true, trainingDays: 20, minAttendancePct: 80 },
  'property-society--gate-intercom-tech': { isTrainingAvailable: true, trainingDays: 25, minAttendancePct: 80 },
  'property-society--boundary-painter': { isTrainingAvailable: true, trainingDays: 20, minAttendancePct: 80 },

  // Seasonal & Festive
  'seasonal-festive--festive-light-cascading-tech': { isTrainingAvailable: true, trainingDays: 20, minAttendancePct: 80 },
  'seasonal-festive--pre-diwali-deep-cleaner': { isTrainingAvailable: true, trainingDays: 15, minAttendancePct: 80 },
  'seasonal-festive--holi-party-cleanup': { isTrainingAvailable: true, trainingDays: 15, minAttendancePct: 80 },
  'seasonal-festive--monsoon-roof-waterproofing': { isTrainingAvailable: true, trainingDays: 25, minAttendancePct: 80 },

  // Furniture & Decor
  'furniture-decor--custom-furniture-carpenter': { isTrainingAvailable: true, trainingDays: 40, minAttendancePct: 80 },
  'furniture-decor--modular-wardrobe-assembly': { isTrainingAvailable: true, trainingDays: 30, minAttendancePct: 80 },
  'furniture-decor--upholstery-cushion-maker': { isTrainingAvailable: true, trainingDays: 30, minAttendancePct: 80 },
  'furniture-decor--wallpaper-wall-panel-installer': { isTrainingAvailable: true, trainingDays: 25, minAttendancePct: 80 },

  // Garden & Outdoor
  'garden-outdoor--professional-gardener': { isTrainingAvailable: true, trainingDays: 20, minAttendancePct: 80 },
  'garden-outdoor--lawn-mower-trimmer': { isTrainingAvailable: true, trainingDays: 18, minAttendancePct: 80 },
  'garden-outdoor--balcony-planter-designer': { isTrainingAvailable: true, trainingDays: 20, minAttendancePct: 80 },
  'garden-outdoor--organic-pest-fertilizer-expert': { isTrainingAvailable: true, trainingDays: 20, minAttendancePct: 80 },

  // Packers & Movers
  'packers-movers--household-shifting-mover': { isTrainingAvailable: true, trainingDays: 20, minAttendancePct: 80 },
  'packers-movers--fragile-packing-specialist': { isTrainingAvailable: true, trainingDays: 20, minAttendancePct: 80 },
  'packers-movers--loading-unloading-porter': { isTrainingAvailable: true, trainingDays: 15, minAttendancePct: 80 },
  'packers-movers--transit-truck-driver': {
    isTrainingAvailable: false,
    trainingDays: 0,
    minAttendancePct: 80,
    trainingUnavailableReason: 'Heavy commercial driving requires an existing RTO commercial license and road experience.',
  },

  // Society Management
  'society-management--biometric-guard-supervisor': { isTrainingAvailable: true, trainingDays: 20, minAttendancePct: 85 },
  'society-management--society-electrician-plumber': { isTrainingAvailable: true, trainingDays: 40, minAttendancePct: 80 },
  'society-management--rwa-desk-coordinator': { isTrainingAvailable: true, trainingDays: 15, minAttendancePct: 80 },
  'society-management--lift-maintenance-tech': {
    isTrainingAvailable: false,
    trainingDays: 0,
    minAttendancePct: 80,
    trainingUnavailableReason: 'Elevator/lift servicing carries high safety risk and requires statutory OEM certification.',
  },

  // Events Hub
  'events-hub--theme-balloon-floral-decorator': { isTrainingAvailable: true, trainingDays: 20, minAttendancePct: 80 },
  'events-hub--sound-dj-setup-specialist': { isTrainingAvailable: true, trainingDays: 25, minAttendancePct: 80 },
  'events-hub--party-event-coordinator': { isTrainingAvailable: true, trainingDays: 20, minAttendancePct: 80 },
  'events-hub--candid-event-photographer': {
    isTrainingAvailable: false,
    trainingDays: 0,
    minAttendancePct: 80,
    trainingUnavailableReason: 'Photography requires own DSLR gear and prior creative portfolio; not offered in Rookie batch.',
  },

  // Pet Services
  'pet-services--professional-pet-groomer': { isTrainingAvailable: true, trainingDays: 25, minAttendancePct: 80 },
  'pet-services--certified-dog-walker': { isTrainingAvailable: true, trainingDays: 15, minAttendancePct: 80 },
  'pet-services--pet-boarding-sitting-caretaker': { isTrainingAvailable: true, trainingDays: 15, minAttendancePct: 80 },
  'pet-services--vet-assistant-at-home': {
    isTrainingAvailable: false,
    trainingDays: 0,
    minAttendancePct: 80,
    trainingUnavailableReason: 'Veterinary medical procedures require accredited clinical qualifications.',
  },
};

const CATEGORY_UNAVAILABLE_REASONS: Record<string, string> = {
  'travel-commute': 'Driving services require a valid RTO license and prior road driving experience; not taught at centre.',
  'food-kitchen': 'Cooking & culinary services involve FSSAI food safety and fire risks; not available for Rookie training.',
  'health-wellness': 'Clinical & healthcare services require accredited medical diplomas/licenses.',
  'care-family': 'Patient and post-operative caregiving carries medical liability and requires prior healthcare certification.',
  'kids-elderly-care': 'Child & infant care requires verified prior caregiving background and cannot be taught in short centre batches.',
  'learning-support': 'Tutoring, music, and fitness coaching require existing subject degrees or domain certifications.',
};

interface SeedVideoDef {
  skillSlug: string | null;
  title: string;
  description: string;
  channelName: string;
  youtubeVideoId: string;
  durationLabel: string;
  sortOrder: number;
}

const VERIFIED_YOUTUBE_VIDEOS: SeedVideoDef[] = [
  // Core Mandatory Safety & Etiquette (skillSlug: null -> shown to ALL Rookie trainees)
  {
    skillSlug: null,
    title: 'Safety Induction Training Video (PPE & Site Safety in Hindi)',
    description: 'Mandatory workplace safety rules, PPE usage, electrical/height precautions before entering any customer home.',
    channelName: 'SAFETY MGMT STUDY',
    youtubeVideoId: 'yt2kD1jSVqk',
    durationLabel: '12:40',
    sortOrder: 1,
  },
  {
    skillSlug: null,
    title: 'Workplace & Customer Etiquette Guide in Hindi',
    description: 'Professional communication, punctuality, hygiene, and polite customer interaction on doorstep visits.',
    channelName: 'Josh Talks Aasha',
    youtubeVideoId: 'HynAZMwRd2A',
    durationLabel: '14:15',
    sortOrder: 2,
  },

  // AC Technician
  {
    skillSlug: 'home-repairs--ac-technician',
    title: 'AC Repairing Course Complete | Theory + Practical in Hindi',
    description: 'Window & Split AC indoor/outdoor unit fundamentals, fault finding, and servicing workflow.',
    channelName: 'SMTC DHANBAD',
    youtubeVideoId: 'BgksVM9pIXs',
    durationLabel: '28:10',
    sortOrder: 3,
  },
  {
    skillSlug: 'home-repairs--ac-technician',
    title: 'AC Mechanic Practical Training — Split & Inverter Servicing',
    description: 'Hands-on demonstration of jet pump cleaning, gas pressure checks, and safe AC troubleshooting.',
    channelName: 'Rajkumar Kushwaha',
    youtubeVideoId: 'ZrmFVYh45LI',
    durationLabel: '19:45',
    sortOrder: 4,
  },

  // Electrician
  {
    skillSlug: 'home-repairs--electrician',
    title: 'Electric House Wiring Full Course (Basic & Advance Practical)',
    description: 'MCB box connections, switchboard wiring, phase/neutral testing, and domestic earthing safety.',
    channelName: 'electric science trick',
    youtubeVideoId: 'Do5m06ewhS8',
    durationLabel: '32:00',
    sortOrder: 3,
  },

  // Plumber
  {
    skillSlug: 'home-repairs--plumber',
    title: 'ITI Plumber Practical Training | Pipe Fitting Step by Step',
    description: 'CPVC/PVC pipe cutting, solvent joining, elbow/tee alignment, and pressure testing.',
    channelName: 'Sunil Sir ITI',
    youtubeVideoId: 'W1vo8oLuJD0',
    durationLabel: '18:20',
    sortOrder: 3,
  },
  {
    skillSlug: 'home-repairs--plumber',
    title: 'Easy Way to Repair Pipeline Leakage in Plumbing',
    description: 'Diagnosing concealed wall leaks, tap spindle replacements, and joint sealing techniques.',
    channelName: 'Plumber azad',
    youtubeVideoId: '-W6NZa6RYDI',
    durationLabel: '11:35',
    sortOrder: 4,
  },

  // Carpenter & Furniture
  {
    skillSlug: 'home-repairs--carpenter',
    title: 'How To Get Started In Woodworking (Beginner Joinery & Tools)',
    description: 'Measuring, squaring, hinge alignment, and safe handling of hand & power carpentry tools.',
    channelName: 'WoodSkills',
    youtubeVideoId: 'DrP1Pz-o_F8',
    durationLabel: '16:50',
    sortOrder: 3,
  },
  {
    skillSlug: 'furniture-decor--custom-furniture-carpenter',
    title: 'Woodworking & Furniture Assembly Basics',
    description: 'Core joinery, panel alignment, and hardware installation standards.',
    channelName: 'WoodSkills',
    youtubeVideoId: 'DrP1Pz-o_F8',
    durationLabel: '16:50',
    sortOrder: 3,
  },
  {
    skillSlug: 'furniture-decor--modular-wardrobe-assembly',
    title: 'Modular Furniture & Hardware Alignment Basics',
    description: 'Squaring frames, drawer channels, and clean wall protection during assembly.',
    channelName: 'WoodSkills',
    youtubeVideoId: 'DrP1Pz-o_F8',
    durationLabel: '16:50',
    sortOrder: 3,
  },

  // Painter
  {
    skillSlug: 'home-repairs--painter',
    title: 'House Painting Full Process | Wall Putty, Primer & Paint in Hindi',
    description: 'Surface scraping, putty mixing, sanding, primer coat, and smooth interior wall finishing.',
    channelName: 'Mytalent Painting work',
    youtubeVideoId: 'ES7SoycTS7o',
    durationLabel: '21:15',
    sortOrder: 3,
  },
  {
    skillSlug: 'home-repairs--painter',
    title: 'How to Use Roller and Brush Without Marks',
    description: 'Proper roller loading, edge cutting with brush, and avoiding streaks on walls.',
    channelName: 'Dakshu Techno Tips',
    youtubeVideoId: 'VnCgNQv8IxA',
    durationLabel: '10:25',
    sortOrder: 4,
  },

  // Cleaning & Hygiene
  {
    skillSlug: 'cleaning-hygiene--sofa-carpet-cleaning',
    title: 'Sofa Set & Upholstery Deep Cleaning Training',
    description: 'Fabric identification, shampoo dilution, injection-extraction vacuuming, and drying care.',
    channelName: 'Radheshyam Bhavsar',
    youtubeVideoId: 'Bidy3Y2Vy-c',
    durationLabel: '15:30',
    sortOrder: 3,
  },
  {
    skillSlug: 'cleaning-hygiene--home-deep-cleaning',
    title: 'Professional Sofa & Surface Deep Cleaning Workflow',
    description: 'Chemical dilution, stain pretreatment, and residue-free extraction steps.',
    channelName: 'Radheshyam Bhavsar',
    youtubeVideoId: 'Bidy3Y2Vy-c',
    durationLabel: '15:30',
    sortOrder: 3,
  },

  // Home IT & Smart Devices
  {
    skillSlug: 'home-it-smart-devices--cctv-installation',
    title: 'CCTV Camera Installation Step by Step (DVR Setup in Hindi)',
    description: '3+1 coaxial wiring, BNC/DC crimping, HDD mounting, and DVR mobile view setup.',
    channelName: 'Tech GPT',
    youtubeVideoId: 'J0oza_tmJ7c',
    durationLabel: '24:00',
    sortOrder: 3,
  },
  {
    skillSlug: 'home-it-smart-devices--cctv-installation',
    title: 'Complete NVR IP CCTV Camera Installation Guide',
    description: 'Cat6 RJ45 termination, PoE switch wiring, and IP camera network configuration.',
    channelName: 'electric work center',
    youtubeVideoId: 'qOFZtiXm6Lk',
    durationLabel: '22:10',
    sortOrder: 4,
  },
  {
    skillSlug: 'home-it-smart-devices--laptop-pc-repair',
    title: 'Computer Hardware & Laptop Repairing Practical Course (Hindi)',
    description: 'Safe laptop disassembly, RAM/SSD upgrades, thermal paste servicing, and diagnostics.',
    channelName: 'Icnt Academy',
    youtubeVideoId: 'ZJKk5iNFjIU',
    durationLabel: '35:00',
    sortOrder: 3,
  },
  {
    skillSlug: 'home-it-smart-devices--laptop-pc-repair',
    title: 'Hardware Repairing Class 1 — Beginner to Advanced (Hindi)',
    description: 'Component testing, power rail checks, and OS/driver troubleshooting.',
    channelName: 'LAPCOM BAZAAR',
    youtubeVideoId: 'HXATaKRWQ98',
    durationLabel: '29:40',
    sortOrder: 4,
  },

  // Vehicle Services
  {
    skillSlug: 'vehicle-services--bike-mechanic',
    title: 'Motorcycle Repairing Course in Hindi (Bike Mechanic Training)',
    description: 'Periodic bike servicing, carburetor/FI basics, brake shoe & chain tension adjustment.',
    channelName: 'Baba Automobile',
    youtubeVideoId: 'ACSaqHOVPNY',
    durationLabel: '19:10',
    sortOrder: 3,
  },
  {
    skillSlug: 'vehicle-services--car-washing-detailing',
    title: 'Car Washing, Detailing & Workshop Course Overview',
    description: 'Foam wash dilution, swirl-free microfiber drying, and interior vacuum detailing.',
    channelName: 'Baba Automobile',
    youtubeVideoId: 'wxILMAIJ0Qo',
    durationLabel: '14:50',
    sortOrder: 3,
  },

  // Garden & Outdoor
  {
    skillSlug: 'garden-outdoor--professional-gardener',
    title: 'Sahi Pruning, Double Growth — 8 Live Demos (Hindi)',
    description: 'Hard pruning, soft pruning, tool sterilization, and seasonal plant care demonstrations.',
    channelName: 'GetMyHarvest',
    youtubeVideoId: 'Gkl6FDqZ6Nw',
    durationLabel: '17:20',
    sortOrder: 3,
  },
  {
    skillSlug: 'garden-outdoor--lawn-mower-trimmer',
    title: 'Top 4 Pruning & Trimming Tricks for Healthy Plants',
    description: 'Clean nodal cuts, hedge shaping, and post-trimming nutrition.',
    channelName: 'Fun Gardening',
    youtubeVideoId: 'jTy0CWkQ5WI',
    durationLabel: '11:05',
    sortOrder: 4,
  },

  // Packers & Movers
  {
    skillSlug: 'packers-movers--fragile-packing-specialist',
    title: 'How To Pack Fragile Items In Boxes & Cartons Like a PRO',
    description: 'Shock-absorbing bottom cushioning, bubble wrap layering, and H-taping reinforcement.',
    channelName: 'marathonmovers',
    youtubeVideoId: 'CTOlwB168IA',
    durationLabel: '09:45',
    sortOrder: 3,
  },
  {
    skillSlug: 'packers-movers--household-shifting-mover',
    title: 'Packing Fragile & Odd-Shaped Items — Professional Mover Training',
    description: 'Safe wrapping for glassware, mirrors, electronics, and void-free carton loading.',
    channelName: 'Top Team Moving',
    youtubeVideoId: 'ntXKHinv1aw',
    durationLabel: '12:15',
    sortOrder: 4,
  },

  // Pet Services
  {
    skillSlug: 'pet-services--professional-pet-groomer',
    title: 'Dog Grooming Steps — How to Groom a Dog Start to Finish',
    description: 'Calm animal handling, coat brushing, safe clipper guards, and hygiene trimming.',
    channelName: 'Go Groomer',
    youtubeVideoId: 'V-Xp2RaG_2c',
    durationLabel: '20:30',
    sortOrder: 3,
  },
  {
    skillSlug: 'pet-services--professional-pet-groomer',
    title: 'Proper Way to Bathe & Dry a Dog Safely',
    description: 'Ear protection, shampoo dilution, lukewarm rinse, and stress-free towel/dryer handling.',
    channelName: 'Go Groomer',
    youtubeVideoId: 'C7UyYQp4OJ8',
    durationLabel: '14:00',
    sortOrder: 4,
  },
];

function startOfUtcDay(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function addDaysUtc(d: Date, days: number): Date {
  const next = new Date(d.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

export async function seedRookieTrainingSystem(prisma: PrismaClient, adminUserId: string) {
  // 1. Ensure partial unique index: max 1 active/pending training enrollment per Rookie
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS uniq_active_rookie_training
    ON rookie_training_enrollments ("workerProfileId")
    WHERE status IN ('REQUESTED', 'APPROVED_SCHEDULED', 'IN_TRAINING');
  `);

  // 2. Configure training eligibility, duration, and min attendance for all 82 skills
  const allSkills = await prisma.serviceSkill.findMany({
    include: { category: true },
  });

  for (const skill of allSkills) {
    const explicit = SKILL_TRAINING_RULES[skill.slug];
    const catReason = CATEGORY_UNAVAILABLE_REASONS[skill.category.slug];

    let rule: SkillTrainingRule;
    if (explicit) {
      rule = explicit;
    } else if (catReason) {
      rule = {
        isTrainingAvailable: false,
        trainingDays: 0,
        minAttendancePct: 80,
        trainingUnavailableReason: catReason,
      };
    } else {
      rule = {
        isTrainingAvailable: true,
        trainingDays: 25,
        minAttendancePct: 80,
        trainingUnavailableReason: null,
      };
    }

    await prisma.serviceSkill.update({
      where: { id: skill.id },
      data: {
        isTrainingAvailable: rule.isTrainingAvailable,
        trainingDays: rule.trainingDays,
        minAttendancePct: rule.minAttendancePct,
        trainingUnavailableReason: rule.trainingUnavailableReason ?? null,
      },
    });
  }

  // 3. Seed verified YouTube Training Videos (idempotent by youtubeVideoId + skillId)
  const skillBySlug = new Map(allSkills.map((s) => [s.slug, s]));
  for (const v of VERIFIED_YOUTUBE_VIDEOS) {
    const skill = v.skillSlug ? skillBySlug.get(v.skillSlug) : null;
    if (v.skillSlug && !skill) continue;

    const existing = await prisma.trainingVideo.findFirst({
      where: {
        youtubeVideoId: v.youtubeVideoId,
        skillId: skill ? skill.id : null,
      },
    });

    const data = {
      skillId: skill ? skill.id : null,
      title: v.title,
      description: v.description,
      channelName: v.channelName,
      youtubeUrl: `https://www.youtube.com/watch?v=${v.youtubeVideoId}`,
      youtubeVideoId: v.youtubeVideoId,
      thumbnailUrl: `https://i.ytimg.com/vi/${v.youtubeVideoId}/hqdefault.jpg`,
      durationLabel: v.durationLabel,
      sortOrder: v.sortOrder,
      isRequired: true,
      isActive: true,
    };

    if (existing) {
      await prisma.trainingVideo.update({ where: { id: existing.id }, data });
    } else {
      await prisma.trainingVideo.create({ data });
    }
  }

  // 4. Seed 3 Rookie Demo Accounts for instant testing
  const ahmedabadHub = await prisma.assessmentCentre.findFirst({
    where: { city: 'Ahmedabad' },
  });
  const acSkill = skillBySlug.get('home-repairs--ac-technician');
  const plumberSkill = skillBySlug.get('home-repairs--plumber');
  const workerPasswordHash = await bcrypt.hash('worker123', 10);

  if (ahmedabadHub && acSkill && plumberSkill) {
    // Rookie 1: Active IN_TRAINING (Day 15 of 45, attendance calendar + 2 weekly tests + video views)
    const r1User = await prisma.user.upsert({
      where: { email: 'rookie.ac@gmail.com' },
      update: { fullName: 'Rohan Parmar', role: UserRole.WORKER },
      create: {
        fullName: 'Rohan Parmar',
        email: 'rookie.ac@gmail.com',
        phone: '9825900101',
        passwordHash: workerPasswordHash,
        role: UserRole.WORKER,
        city: 'Ahmedabad',
        address: 'Bopal Cross Road, Ahmedabad',
      },
    });

    const r1Profile = await prisma.workerProfile.upsert({
      where: { userId: r1User.id },
      update: { isApprovedWorker: true, qrActive: true },
      create: {
        userId: r1User.id,
        workerCode: 'SC-W-3001',
        bio: 'Rookie trainee enrolled in AC Technician centre batch.',
        city: 'Ahmedabad',
        address: 'Bopal Cross Road, Ahmedabad',
        experienceBand: 'fresher',
        yearsOfExperience: 0,
        profileCompleted: true,
        isApprovedWorker: true,
        qrToken: 'QR-SC-W-3001',
        qrActive: true,
      },
    });

    const r1App = await prisma.workerSkillApplication.upsert({
      where: { workerProfileId_skillId: { workerProfileId: r1Profile.id, skillId: acSkill.id } },
      update: { status: ApplicationStatus.APPROVED },
      create: {
        applicationCode: 'APP-RK-3001',
        workerProfileId: r1Profile.id,
        skillId: acSkill.id,
        experienceYears: 0,
        experienceNotes: 'Completed basic ITI orientation; joining Rookie AC training batch.',
        status: ApplicationStatus.APPROVED,
        reviewedById: adminUserId,
        reviewedAt: new Date(),
      },
    });

    await prisma.workerApprovedSkill.upsert({
      where: { workerProfileId_skillId: { workerProfileId: r1Profile.id, skillId: acSkill.id } },
      update: { currentLevel: WorkerLevel.ROOKIE, approvalStatus: SkillApprovalStatus.ACTIVE, trainingCompleted: false },
      create: {
        workerProfileId: r1Profile.id,
        skillId: acSkill.id,
        applicationId: r1App.id,
        currentLevel: WorkerLevel.ROOKIE,
        approvalStatus: SkillApprovalStatus.ACTIVE,
        supervisedJobsRequired: 0,
        trainingCompleted: false,
        approvedById: adminUserId,
      },
    });

    const existingR1Enroll = await prisma.rookieTrainingEnrollment.findFirst({
      where: { workerProfileId: r1Profile.id },
    });

    if (!existingR1Enroll) {
      const today = startOfUtcDay(new Date());
      const startDate = addDaysUtc(today, -14);
      const expectedEndDate = addDaysUtc(startDate, 44);

      const enrollment = await prisma.rookieTrainingEnrollment.create({
        data: {
          enrollmentCode: 'TRN-3001',
          workerProfileId: r1Profile.id,
          skillId: acSkill.id,
          centreId: ahmedabadHub.id,
          status: TrainingEnrollmentStatus.IN_TRAINING,
          requestNotes: 'Interested in learning split & inverter AC servicing at Ahmedabad Hub.',
          dailyStartTime: '10:00',
          dailyEndTime: '13:00',
          weeklyOffDay: 0,
          startDate,
          baseDays: 45,
          extraDaysAdded: 0,
          expectedEndDate,
          minAttendancePct: 80,
          presentDaysCount: 11,
          absentDaysCount: 1,
          lateDaysCount: 1,
          consecutiveAbsences: 0,
          approvedById: adminUserId,
          approvedAt: startDate,
        },
      });

      // Seed 14 days of realistic daily attendance up to yesterday
      for (let offset = 0; offset < 14; offset++) {
        const d = addDaysUtc(startDate, offset);
        const dow = d.getUTCDay();
        let status: DailyAttendanceStatus = DailyAttendanceStatus.PRESENT;
        let remarks: string | null = null;
        if (dow === 0) {
          status = DailyAttendanceStatus.CENTRE_HOLIDAY;
          remarks = 'Sunday Weekly Off';
        } else if (offset === 5) {
          status = DailyAttendanceStatus.LATE;
          remarks = 'Arrived 15 mins late due to rain';
        } else if (offset === 9) {
          status = DailyAttendanceStatus.ABSENT;
          remarks = 'Uninformed absence';
        }
        await prisma.trainingAttendance.create({
          data: {
            enrollmentId: enrollment.id,
            attendanceDate: d,
            status,
            markedById: adminUserId,
            remarks,
          },
        });
      }

      // Seed weekly tests + final test milestones
      const testMilestones = [
        {
          testType: TrainingTestType.WEEKLY_TEST,
          weekNumber: 1,
          scheduledDate: addDaysUtc(startDate, 6),
          conductedAt: addDaysUtc(startDate, 6),
          practicalMarks: 34,
          theoryMarks: 22,
          disciplineMarks: 18,
          totalMarks: 74,
          result: TrainingTestResult.PASS,
          adminNotes: 'Good multimeter & safety tool handling in Week 1.',
          gradedById: adminUserId,
        },
        {
          testType: TrainingTestType.WEEKLY_TEST,
          weekNumber: 2,
          scheduledDate: addDaysUtc(startDate, 13),
          conductedAt: addDaysUtc(startDate, 13),
          practicalMarks: 38,
          theoryMarks: 24,
          disciplineMarks: 19,
          totalMarks: 81,
          result: TrainingTestResult.PASS,
          adminNotes: 'Strong split AC jet wash & drain cleaning demo.',
          gradedById: adminUserId,
        },
        {
          testType: TrainingTestType.WEEKLY_TEST,
          weekNumber: 3,
          scheduledDate: addDaysUtc(startDate, 20),
          result: TrainingTestResult.PENDING,
        },
        {
          testType: TrainingTestType.WEEKLY_TEST,
          weekNumber: 4,
          scheduledDate: addDaysUtc(startDate, 27),
          result: TrainingTestResult.PENDING,
        },
        {
          testType: TrainingTestType.WEEKLY_TEST,
          weekNumber: 5,
          scheduledDate: addDaysUtc(startDate, 34),
          result: TrainingTestResult.PENDING,
        },
        {
          testType: TrainingTestType.WEEKLY_TEST,
          weekNumber: 6,
          scheduledDate: addDaysUtc(startDate, 41),
          result: TrainingTestResult.PENDING,
        },
        {
          testType: TrainingTestType.FINAL_TEST,
          weekNumber: null,
          scheduledDate: expectedEndDate,
          result: TrainingTestResult.PENDING,
        },
      ];

      for (const t of testMilestones) {
        await prisma.trainingTestRecord.create({
          data: {
            enrollmentId: enrollment.id,
            testType: t.testType,
            weekNumber: t.weekNumber,
            scheduledDate: t.scheduledDate,
            conductedAt: t.conductedAt ?? null,
            practicalMarks: t.practicalMarks ?? null,
            theoryMarks: t.theoryMarks ?? null,
            disciplineMarks: t.disciplineMarks ?? null,
            totalMarks: t.totalMarks ?? null,
            result: t.result,
            adminNotes: t.adminNotes ?? null,
            gradedById: t.gradedById ?? null,
          },
        });
      }

      // Mark Core Safety video as viewed
      const safetyVid = await prisma.trainingVideo.findFirst({
        where: { youtubeVideoId: 'yt2kD1jSVqk' },
      });
      if (safetyVid) {
        await prisma.rookieVideoView.create({
          data: {
            enrollmentId: enrollment.id,
            videoId: safetyVid.id,
            openedCount: 1,
            firstOpenedAt: startDate,
            lastOpenedAt: startDate,
            isCompleted: true,
            completedAt: startDate,
          },
        });
      }
    }

    // Rookie 2: Pending REQUESTED for Plumber (for Admin Approval Queue demo)
    const r2User = await prisma.user.upsert({
      where: { email: 'rookie.plumber@gmail.com' },
      update: { fullName: 'Mahesh Chauhan', role: UserRole.WORKER },
      create: {
        fullName: 'Mahesh Chauhan',
        email: 'rookie.plumber@gmail.com',
        phone: '9825900102',
        passwordHash: workerPasswordHash,
        role: UserRole.WORKER,
        city: 'Ahmedabad',
        address: 'Naroda GIDC Road, Ahmedabad',
      },
    });

    const r2Profile = await prisma.workerProfile.upsert({
      where: { userId: r2User.id },
      update: { isApprovedWorker: true, qrActive: true },
      create: {
        userId: r2User.id,
        workerCode: 'SC-W-3002',
        bio: 'Fresher requesting 35-day Plumbing centre training.',
        city: 'Ahmedabad',
        address: 'Naroda GIDC Road, Ahmedabad',
        experienceBand: 'fresher',
        yearsOfExperience: 0,
        profileCompleted: true,
        isApprovedWorker: true,
        qrToken: 'QR-SC-W-3002',
        qrActive: true,
      },
    });

    const r2App = await prisma.workerSkillApplication.upsert({
      where: { workerProfileId_skillId: { workerProfileId: r2Profile.id, skillId: plumberSkill.id } },
      update: { status: ApplicationStatus.APPROVED },
      create: {
        applicationCode: 'APP-RK-3002',
        workerProfileId: r2Profile.id,
        skillId: plumberSkill.id,
        experienceYears: 0,
        experienceNotes: 'Requesting Rookie Plumbing training at Ahmedabad Hub.',
        status: ApplicationStatus.APPROVED,
        reviewedById: adminUserId,
        reviewedAt: new Date(),
      },
    });

    await prisma.workerApprovedSkill.upsert({
      where: { workerProfileId_skillId: { workerProfileId: r2Profile.id, skillId: plumberSkill.id } },
      update: { currentLevel: WorkerLevel.ROOKIE, approvalStatus: SkillApprovalStatus.ACTIVE, trainingCompleted: false },
      create: {
        workerProfileId: r2Profile.id,
        skillId: plumberSkill.id,
        applicationId: r2App.id,
        currentLevel: WorkerLevel.ROOKIE,
        approvalStatus: SkillApprovalStatus.ACTIVE,
        supervisedJobsRequired: 0,
        trainingCompleted: false,
        approvedById: adminUserId,
      },
    });

    const existingR2Enroll = await prisma.rookieTrainingEnrollment.findFirst({
      where: { workerProfileId: r2Profile.id },
    });
    if (!existingR2Enroll) {
      await prisma.rookieTrainingEnrollment.create({
        data: {
          enrollmentCode: 'TRN-3002',
          workerProfileId: r2Profile.id,
          skillId: plumberSkill.id,
          status: TrainingEnrollmentStatus.REQUESTED,
          requestNotes: 'Prefer morning batch (10 AM - 1 PM) at Ahmedabad Hub.',
          baseDays: 35,
          minAttendancePct: 80,
        },
      });
    }

    // Rookie 3: Fresh Rookie with NO enrollment yet (to test service selection + No Training Available)
    const r3User = await prisma.user.upsert({
      where: { email: 'rookie.fresh@gmail.com' },
      update: { fullName: 'Deepak Solanki', role: UserRole.WORKER },
      create: {
        fullName: 'Deepak Solanki',
        email: 'rookie.fresh@gmail.com',
        phone: '9825900103',
        passwordHash: workerPasswordHash,
        role: UserRole.WORKER,
        city: 'Ahmedabad',
        address: 'Maninagar East, Ahmedabad',
      },
    });

    await prisma.workerProfile.upsert({
      where: { userId: r3User.id },
      update: { isApprovedWorker: false, qrActive: true },
      create: {
        userId: r3User.id,
        workerCode: 'SC-W-3003',
        bio: 'New Rookie looking to select an eligible centre-training skill.',
        city: 'Ahmedabad',
        address: 'Maninagar East, Ahmedabad',
        experienceBand: 'fresher',
        yearsOfExperience: 0,
        profileCompleted: true,
        isApprovedWorker: false,
        qrToken: 'QR-SC-W-3003',
        qrActive: true,
      },
    });
  }

  console.log('Seeded Rookie Training Academy: 82 skill rules, verified YouTube videos, and 3 Rookie demo accounts.');
}
