/**
 * Canonical B2B catalog & commercial pricing engine shared across
 * B2BClientServices, B2BBooking, and B2BClientContracts.
 * Mirrors server/src/services/b2bCatalog.ts for instant client previews;
 * the backend computes the authoritative figures on order creation.
 */

export const B2B_CATEGORIES = [
  { id: 'cleaning', title: 'Cleaning & Hygiene', description: 'Staircase, water tanks, basement parking & deep cleaning.', mappedCategory: 'cleaning', color: '#3b82f6' },
  { id: 'pest', title: 'Pest & Vector Control', description: 'Basement fogging, termite barriers & drain treatment.', mappedCategory: 'cleaning', color: '#ef4444' },
  { id: 'maintenance', title: 'Repairs & Maintenance', description: 'Plumbing mainlines, electrical transformers & pumps.', mappedCategory: 'home-repairs', color: '#f59e0b' },
  { id: 'ac', title: 'AC & Chiller Plants', description: 'Clubhouse central plants, cassette units & duct clean.', mappedCategory: 'home-repairs', color: '#06b6d4' },
  { id: 'security', title: 'Security & Automation', description: 'CCTV networks, boom barrier RFID & guard shifts.', mappedCategory: 'society-management', color: '#6366f1' },
  { id: 'garden', title: 'Garden & Landscaping', description: 'Lawn care, tree pruning, arborist & sprinkler systems.', mappedCategory: 'garden-outdoor', color: '#10b981' },
  { id: 'common', title: 'Common Area Facilities', description: 'Pool chlorination, solar wash, play area safety audit.', mappedCategory: 'society-management', color: '#8b5cf6' },
  { id: 'waste', title: 'Waste & E-Waste', description: 'Garbage chute descaling, compost pit & bulk hauling.', mappedCategory: 'cleaning', color: '#14b8a6' },
];

export const B2B_SERVICES = [
  // Cleaning & Hygiene
  { id: 'c1', categoryId: 'cleaning', name: 'Lobby & Staircase High-Pressure Wash', baseRateInr: 4500, includedWorkers: 4, perExtraWorkerInr: 750, rateUnit: 'VISIT', durationLabel: '3-4 hrs', defaultCrewLabel: '4 Workers' },
  { id: 'c2', categoryId: 'cleaning', name: 'Basement Parking Machine Scrubbing', baseRateInr: 6500, includedWorkers: 4, perExtraWorkerInr: 900, rateUnit: 'VISIT', durationLabel: '4 hrs', defaultCrewLabel: '4 Workers' },
  { id: 'c3', categoryId: 'cleaning', name: 'Overhead & Underground Water Tank Disinfection', baseRateInr: 8000, includedWorkers: 5, perExtraWorkerInr: 1000, rateUnit: 'VISIT', durationLabel: '1 day', defaultCrewLabel: '5 Workers' },
  { id: 'c4', categoryId: 'cleaning', name: 'Monthly Campus Hygiene AMC (All Towers)', baseRateInr: 18000, includedWorkers: 4, perExtraWorkerInr: 3500, rateUnit: 'MONTHLY', durationLabel: 'Monthly AMC', defaultCrewLabel: '4 Dedicated Crew' },
  { id: 'c5', categoryId: 'cleaning', name: 'Clubhouse & Multipurpose Hall Deep Clean', baseRateInr: 5500, includedWorkers: 4, perExtraWorkerInr: 850, rateUnit: 'VISIT', durationLabel: '5 hrs', defaultCrewLabel: '4 Workers' },
  { id: 'c6', categoryId: 'cleaning', name: 'Society Glass Facade & Window Wash', baseRateInr: 7000, includedWorkers: 3, perExtraWorkerInr: 1400, rateUnit: 'VISIT', durationLabel: '6 hrs', defaultCrewLabel: '3 Workers' },

  // Pest & Vector Control
  { id: 'p1', categoryId: 'pest', name: 'Basement & Drain Fogging (Mosquito Larvicide)', baseRateInr: 1800, includedWorkers: 2, perExtraWorkerInr: 550, rateUnit: 'VISIT', durationLabel: '2 hrs', defaultCrewLabel: '2 Workers' },
  { id: 'p2', categoryId: 'pest', name: 'Cockroach & Rodent Control (Pillars & Shafts)', baseRateInr: 2500, includedWorkers: 3, perExtraWorkerInr: 600, rateUnit: 'VISIT', durationLabel: '3 hrs', defaultCrewLabel: '3 Workers' },
  { id: 'p3', categoryId: 'pest', name: 'Subterranean Termite Barrier Injections', baseRateInr: 5500, includedWorkers: 3, perExtraWorkerInr: 1100, rateUnit: 'VISIT', durationLabel: '4 hrs', defaultCrewLabel: '3 Workers' },
  { id: 'p4', categoryId: 'pest', name: 'Garden Bed Pest & Ant Shield Treatment', baseRateInr: 1500, includedWorkers: 2, perExtraWorkerInr: 450, rateUnit: 'VISIT', durationLabel: '1 hr', defaultCrewLabel: '2 Workers' },
  { id: 'p5', categoryId: 'pest', name: 'Quarterly Full-Campus Disinfestation AMC', baseRateInr: 12000, includedWorkers: 3, perExtraWorkerInr: 2200, rateUnit: 'ANNUAL', durationLabel: 'Annual AMC', defaultCrewLabel: '3 Specialist Crew' },

  // Repairs & Maintenance
  { id: 'm1', categoryId: 'maintenance', name: 'Plumbing Common Risers & Borewell Pump Check', baseRateInr: 1200, includedWorkers: 2, perExtraWorkerInr: 450, rateUnit: 'VISIT', durationLabel: '2 hrs', defaultCrewLabel: '2 Technicians' },
  { id: 'm2', categoryId: 'maintenance', name: 'Main Electrical Panel & Transformer Audit', baseRateInr: 1800, includedWorkers: 2, perExtraWorkerInr: 650, rateUnit: 'VISIT', durationLabel: '2 hrs', defaultCrewLabel: '2 Technicians' },
  { id: 'm3', categoryId: 'maintenance', name: 'Diesel Generator (DG Set) Load Test & Service', baseRateInr: 2800, includedWorkers: 2, perExtraWorkerInr: 900, rateUnit: 'VISIT', durationLabel: '3 hrs', defaultCrewLabel: '2 Technicians' },
  { id: 'm4', categoryId: 'maintenance', name: 'Fire Hydrant & Sprinkler Pump Pressure Test', baseRateInr: 3500, includedWorkers: 3, perExtraWorkerInr: 850, rateUnit: 'VISIT', durationLabel: '3 hrs', defaultCrewLabel: '3 Technicians' },
  { id: 'm5', categoryId: 'maintenance', name: 'Lift Mechanical & Safety Governor Audit', baseRateInr: 4500, includedWorkers: 2, perExtraWorkerInr: 1400, rateUnit: 'VISIT', durationLabel: '4 hrs', defaultCrewLabel: '2 Engineers' },

  // AC & Chiller Plants
  { id: 'a1', categoryId: 'ac', name: 'Clubhouse Central AC Plant Servicing', baseRateInr: 4500, includedWorkers: 2, perExtraWorkerInr: 1200, rateUnit: 'VISIT', durationLabel: '4 hrs', defaultCrewLabel: '2 HVAC Pros' },
  { id: 'a2', categoryId: 'ac', name: 'Cassette & Split AC Preventive Maintenance', baseRateInr: 1200, includedWorkers: 2, perExtraWorkerInr: 450, rateUnit: 'VISIT', durationLabel: '1.5 hrs', defaultCrewLabel: '2 Technicians' },
  { id: 'a3', categoryId: 'ac', name: 'Air Duct Fogging & Odor Sanitization', baseRateInr: 3500, includedWorkers: 2, perExtraWorkerInr: 1000, rateUnit: 'VISIT', durationLabel: '3 hrs', defaultCrewLabel: '2 Technicians' },
  { id: 'a4', categoryId: 'ac', name: 'Gym & Clubhouse Chiller Annual AMC', baseRateInr: 45000, includedWorkers: 3, perExtraWorkerInr: 6500, rateUnit: 'ANNUAL', durationLabel: 'Annual AMC', defaultCrewLabel: '3 HVAC Team' },

  // Security & Automation
  { id: 's1', categoryId: 'security', name: 'CCTV Surveillance 32-Ch Wire & DVR Tuneup', baseRateInr: 2200, includedWorkers: 2, perExtraWorkerInr: 750, rateUnit: 'VISIT', durationLabel: '3 hrs', defaultCrewLabel: '2 Techs' },
  { id: 's2', categoryId: 'security', name: 'Automatic Boom Barrier & RFID Sensor Repair', baseRateInr: 1800, includedWorkers: 2, perExtraWorkerInr: 650, rateUnit: 'VISIT', durationLabel: '2 hrs', defaultCrewLabel: '2 Techs' },
  { id: 's3', categoryId: 'security', name: 'Society Intercom & EPABX Line Diagnosis', baseRateInr: 1200, includedWorkers: 2, perExtraWorkerInr: 450, rateUnit: 'VISIT', durationLabel: '2 hrs', defaultCrewLabel: '2 Techs' },
  { id: 's4', categoryId: 'security', name: 'Trained Security Guard Deployment (Day/Night)', baseRateInr: 18500, includedWorkers: 1, perExtraWorkerInr: 18500, rateUnit: 'MONTHLY', durationLabel: 'Monthly/Guard', defaultCrewLabel: '1 Security Guard' },

  // Garden & Landscaping
  { id: 'g1', categoryId: 'garden', name: 'Lawn Mowing & Turf De-Weeding (Central Garden)', baseRateInr: 2500, includedWorkers: 3, perExtraWorkerInr: 550, rateUnit: 'VISIT', durationLabel: '3 hrs', defaultCrewLabel: '3 Malis' },
  { id: 'g2', categoryId: 'garden', name: 'Boundary Tree Trimming & Hazard Branch Cut', baseRateInr: 3500, includedWorkers: 3, perExtraWorkerInr: 750, rateUnit: 'VISIT', durationLabel: '4 hrs', defaultCrewLabel: '3 Workers' },
  { id: 'g3', categoryId: 'garden', name: 'Drip Irrigation & Automated Sprinkler Setup', baseRateInr: 4000, includedWorkers: 2, perExtraWorkerInr: 1100, rateUnit: 'VISIT', durationLabel: '5 hrs', defaultCrewLabel: '2 Techs' },
  { id: 'g4', categoryId: 'garden', name: 'Seasonal Flowering Bed Plantation & Manure', baseRateInr: 4500, includedWorkers: 4, perExtraWorkerInr: 700, rateUnit: 'VISIT', durationLabel: 'Full Day', defaultCrewLabel: '4 Malis' },

  // Common Area Facilities
  { id: 'ca1', categoryId: 'common', name: 'Swimming Pool Vacuuming & Chemical Balancing', baseRateInr: 3500, includedWorkers: 2, perExtraWorkerInr: 950, rateUnit: 'VISIT', durationLabel: '3 hrs', defaultCrewLabel: '2 Workers' },
  { id: 'ca2', categoryId: 'common', name: 'Rooftop Solar Panel Dust Wash & Output Check', baseRateInr: 2500, includedWorkers: 2, perExtraWorkerInr: 750, rateUnit: 'VISIT', durationLabel: '2.5 hrs', defaultCrewLabel: '2 Workers' },
  { id: 'ca3', categoryId: 'common', name: 'Children Play Area Swing & Turf Safety Audit', baseRateInr: 1500, includedWorkers: 2, perExtraWorkerInr: 500, rateUnit: 'VISIT', durationLabel: '2 hrs', defaultCrewLabel: '2 Techs' },
  { id: 'ca4', categoryId: 'common', name: 'Rainwater Harvesting Pit Desilting & Filter Wash', baseRateInr: 5500, includedWorkers: 3, perExtraWorkerInr: 1100, rateUnit: 'VISIT', durationLabel: '4 hrs', defaultCrewLabel: '3 Workers' },

  // Waste & E-Waste
  { id: 'w1', categoryId: 'waste', name: 'Garbage Chute Steam Scrub & Enzyme Deodorizer', baseRateInr: 4500, includedWorkers: 3, perExtraWorkerInr: 900, rateUnit: 'VISIT', durationLabel: '3 hrs', defaultCrewLabel: '3 Cleaners' },
  { id: 'w2', categoryId: 'waste', name: 'Organic Waste Composter Bacterial Culture Refresh', baseRateInr: 2800, includedWorkers: 2, perExtraWorkerInr: 750, rateUnit: 'VISIT', durationLabel: '2 hrs', defaultCrewLabel: '2 Workers' },
  { id: 'w3', categoryId: 'waste', name: 'Bulk Society E-Waste & Scrap Disposal Haul', baseRateInr: 1500, includedWorkers: 2, perExtraWorkerInr: 500, rateUnit: 'VISIT', durationLabel: '2 hrs', defaultCrewLabel: '2 Lifters + Van' },
];

export function formatRateUnitSuffix(rateUnit) {
  if (rateUnit === 'MONTHLY') return '/month';
  if (rateUnit === 'ANNUAL') return '/year';
  return '/visit';
}

export function findB2BCatalogService(serviceId, serviceName) {
  if (serviceId) {
    const byId = B2B_SERVICES.find((s) => s.id === serviceId);
    if (byId) return byId;
  }
  if (serviceName) {
    const norm = String(serviceName).trim().toLowerCase();
    const byName = B2B_SERVICES.find((s) => s.name.trim().toLowerCase() === norm);
    if (byName) return byName;
  }
  return null;
}

export function calculateB2BPriceQuote({
  serviceId = null,
  serviceName = null,
  workersRequired = 2,
  engagementType = 'ONE_TIME',
  urgency = 'ROUTINE',
  timeSlot = 'Morning (09:00 AM - 01:00 PM)',
  hasActiveAmc = false,
  customBaseRateInr = 0,
}) {
  const matched = findB2BCatalogService(serviceId, serviceName);
  const workers = Math.max(1, Math.min(50, Math.round(Number(workersRequired) || 2)));

  const includedWorkers = matched ? matched.includedWorkers : 2;
  const basePackageInr = matched
    ? matched.baseRateInr
    : Math.max(1200, Math.round(Number(customBaseRateInr) || workers * 950));
  const perExtraWorkerInr = matched
    ? matched.perExtraWorkerInr
    : Math.max(500, Math.round(basePackageInr / Math.max(1, includedWorkers)));
  const rateUnit = matched ? matched.rateUnit : 'VISIT';

  let crewAdjustedBase = basePackageInr;
  let extraWorkersCount = 0;
  let extraCrewInr = 0;

  if (workers > includedWorkers) {
    extraWorkersCount = workers - includedWorkers;
    extraCrewInr = extraWorkersCount * perExtraWorkerInr;
    crewAdjustedBase = basePackageInr + extraCrewInr;
  } else if (workers < includedWorkers) {
    const factor = Math.max(0.75, workers / includedWorkers);
    crewAdjustedBase = Math.round(basePackageInr * factor);
  }

  let engagementMultiplier = 1;
  let engagementNote = 'Standard single execution rate';
  let tenureDiscountInr = 0;

  if (rateUnit === 'VISIT') {
    if (engagementType === 'MONTHLY_AMC') {
      const fullMonthly = crewAdjustedBase * 4;
      engagementMultiplier = 3.4;
      tenureDiscountInr = Math.round(fullMonthly - crewAdjustedBase * engagementMultiplier);
      engagementNote = 'Monthly AMC (4 visits/mo · 15% bundle savings)';
    } else if (engagementType === 'QUARTERLY_AMC') {
      const fullQuarterly = crewAdjustedBase * 12;
      engagementMultiplier = 9.6;
      tenureDiscountInr = Math.round(fullQuarterly - crewAdjustedBase * engagementMultiplier);
      engagementNote = 'Quarterly AMC (12 visits · 20% bundle savings)';
    }
  } else if (rateUnit === 'MONTHLY') {
    if (engagementType === 'QUARTERLY_AMC') {
      const full3Mo = crewAdjustedBase * 3;
      engagementMultiplier = 2.7;
      tenureDiscountInr = Math.round(full3Mo - crewAdjustedBase * engagementMultiplier);
      engagementNote = 'Quarterly Retainer (3 months · 10% off)';
    } else {
      engagementNote = 'Standard Monthly Retainer Rate';
    }
  } else {
    engagementNote = 'Annual Contract Package Rate';
  }

  const tenureBaseInr = Math.round(crewAdjustedBase * engagementMultiplier);

  const urgencySurchargePct =
    urgency === 'EMERGENCY' ? 25 : urgency === 'HIGH_PRIORITY' ? 15 : 0;
  const urgencySurchargeInr = Math.round((tenureBaseInr * urgencySurchargePct) / 100);

  const slotLower = String(timeSlot || '').toLowerCase();
  const isNight = slotLower.includes('night');
  const isFullDay =
    slotLower.includes('full day') &&
    rateUnit === 'VISIT' &&
    !/1 day|full day|monthly|annual/i.test(matched?.durationLabel || '');
  const shiftSurchargePct = isNight ? 15 : isFullDay ? 20 : 0;
  const shiftSurchargeInr = Math.round((tenureBaseInr * shiftSurchargePct) / 100);

  const preDiscountSubtotal = tenureBaseInr + urgencySurchargeInr + shiftSurchargeInr;
  const amcMemberDiscountPct = hasActiveAmc ? 5 : 0;
  const amcMemberDiscountInr = Math.round((preDiscountSubtotal * amcMemberDiscountPct) / 100);

  const taxableSubtotalInr = Math.max(500, preDiscountSubtotal - amcMemberDiscountInr);
  const gstPct = 18;
  const gstAmountInr = Math.round((taxableSubtotalInr * gstPct) / 100);
  const totalAmountInr = taxableSubtotalInr + gstAmountInr;

  return {
    serviceId: matched?.id ?? null,
    serviceName: matched?.name || String(serviceName || 'Custom Facility Work Order'),
    rateUnit,
    includedWorkers,
    workersRequested: workers,
    basePackageInr,
    extraWorkersCount,
    perExtraWorkerInr,
    extraCrewInr,
    singleExecutionCostInr: crewAdjustedBase,
    engagementType,
    engagementMultiplier,
    engagementNote,
    tenureDiscountInr,
    urgencySurchargePct,
    urgencySurchargeInr,
    shiftSurchargePct,
    shiftSurchargeInr,
    amcMemberDiscountPct,
    amcMemberDiscountInr,
    taxableSubtotalInr,
    gstPct,
    gstAmountInr,
    totalAmountInr,
  };
}

export function calculateB2BContractQuote({
  categoryName = '',
  workersAllocated = 4,
  frequency = 'Monthly (3 visits/week)',
  engagementType = 'MONTHLY_AMC',
  customMonthlyValueInr = 0,
}) {
  const workers = Math.max(1, Math.min(50, Math.round(Number(workersAllocated) || 4)));
  const categoryRatePerWorker =
    /security|guard/i.test(categoryName)
      ? 18500
      : /ac|chiller|hvac/i.test(categoryName)
        ? 8500
        : /pest/i.test(categoryName)
          ? 4200
          : /garden|landscap/i.test(categoryName)
            ? 4800
            : /electrical|plumbing|maintenance/i.test(categoryName)
              ? 6800
              : 5500;

  const freqFactor =
    /daily|6 days/i.test(frequency)
      ? 1.25
      : /monthly|bi-weekly|2 visits/i.test(frequency)
        ? 0.72
        : 1.0;

  const recommendedMonthlyExclGst = Math.round(workers * categoryRatePerWorker * freqFactor);
  const effectiveMonthlyExclGst =
    customMonthlyValueInr > 0
      ? Math.max(3500, Math.round(customMonthlyValueInr))
      : recommendedMonthlyExclGst;

  const termDiscountPct = engagementType === 'ANNUAL_AMC' ? 12 : engagementType === 'QUARTERLY_AMC' ? 6 : 0;
  const termDiscountInr = Math.round((effectiveMonthlyExclGst * termDiscountPct) / 100);
  const netMonthlyInr = effectiveMonthlyExclGst - termDiscountInr;
  const gstInr = Math.round(netMonthlyInr * 0.18);
  const totalMonthlyWithGstInr = netMonthlyInr + gstInr;

  return {
    recommendedMonthlyExclGst,
    effectiveMonthlyExclGst,
    termDiscountPct,
    termDiscountInr,
    netMonthlyInr,
    gstInr,
    totalMonthlyWithGstInr,
  };
}
