/**
 * Work-related parts & extra-work quotation presets mapped by service keywords and category slugs.
 */

const SERVICE_KEYWORD_PRESETS = [
  {
    keywords: ['ac', 'air-conditioner', 'cooling', 'chimney'],
    items: [
      { label: 'Refrigerant Gas Top-up (R32/R410A)', category: 'PART', amount: 1200, reason: 'Low refrigerant gas pressure detected' },
      { label: 'Outdoor Capacitor Replacement', category: 'PART', amount: 450, reason: 'Weak/burnt compressor capacitor' },
      { label: 'Copper Flare Nut & Pipe Joint', category: 'PART', amount: 350, reason: 'Pipe flare leak repair' },
      { label: 'Drain Pipe & Foam Insulation', category: 'PART', amount: 300, reason: 'Water leakage from blocked/damaged drain pipe' },
      { label: 'PCB Sensor / Thermistor Replacement', category: 'PART', amount: 650, reason: 'Faulty temperature sensor' },
      { label: 'High-Pressure Jet Coil Wash', category: 'LABOUR', amount: 350, reason: 'Heavy dust buildup on condenser coil' },
    ],
  },
  {
    keywords: ['electric', 'wiring', 'mcb', 'geyser', 'appliance', 'tv', 'cctv', 'wifi', 'router', 'pc', 'laptop'],
    items: [
      { label: '32A MCB / RCCB Breaker', category: 'PART', amount: 380, reason: 'Burnt or tripping MCB switch' },
      { label: 'Modular 6A/16A Switch & Socket', category: 'PART', amount: 220, reason: 'Damaged socket/switch replacement' },
      { label: '2.5 sqmm Copper Wire (per 5m)', category: 'PART', amount: 280, reason: 'Burnt internal wiring replacement' },
      { label: 'Heavy-Duty Power Plug / Connector', category: 'PART', amount: 180, reason: 'Melted power plug replacement' },
      { label: 'Fan / Motor Capacitor (2.5–4 µF)', category: 'PART', amount: 140, reason: 'Weak capacitor causing slow speed' },
      { label: 'Concealed Conduit / Wall Routing Labour', category: 'LABOUR', amount: 300, reason: 'Additional concealed wiring work' },
    ],
  },
  {
    keywords: ['plumb', 'tap', 'pipe', 'leak', 'water-purifier', 'tank', 'drain', 'bathroom'],
    items: [
      { label: 'Ceramic Quarter-Turn Tap Cartridge', category: 'PART', amount: 260, reason: 'Leaking tap spindle/cartridge' },
      { label: 'PTFE Tape, Washers & Sealant Kit', category: 'PART', amount: 120, reason: 'Joint sealing and leak arrest' },
      { label: 'CPVC Elbow / Tee / Union Fitting', category: 'PART', amount: 240, reason: 'Cracked CPVC pipe joint replacement' },
      { label: 'Flexible Braided Angle Hose (18")', category: 'PART', amount: 290, reason: 'Burst/corroded inlet pipe' },
      { label: 'Flush Valve / Float Assembly', category: 'PART', amount: 520, reason: 'Continuous cistern leakage' },
      { label: 'RO Sediment + Carbon Filter Set', category: 'PART', amount: 850, reason: 'Choked purifier filters' },
    ],
  },
  {
    keywords: ['carpenter', 'lock', 'door', 'furniture', 'wardrobe', 'cabinet'],
    items: [
      { label: 'Hydraulic Soft-Close Hinge (Pair)', category: 'PART', amount: 340, reason: 'Broken cabinet door hinges' },
      { label: 'Telescopic Drawer Channel (18")', category: 'PART', amount: 420, reason: 'Jammed drawer slider replacement' },
      { label: 'Mortise Door Lock Cylinder', category: 'PART', amount: 650, reason: 'Faulty door lock mechanism' },
      { label: 'Fasteners, Anchors & Wood Adhesive', category: 'PART', amount: 150, reason: 'Extra structural reinforcement' },
      { label: 'Laminate Edge Banding & Polish', category: 'LABOUR', amount: 350, reason: 'Additional edge finishing work' },
    ],
  },
  {
    keywords: ['paint', 'waterproof', 'wall', 'mason'],
    items: [
      { label: 'Wall Putty & Crack Filler (2 kg)', category: 'PART', amount: 240, reason: 'Deep wall crack & damp patch prep' },
      { label: 'Damp-Proof Primer Coat (1L)', category: 'PART', amount: 420, reason: 'Moisture seepage priming required' },
      { label: 'Masking Tape, Rollers & Drop Sheet', category: 'PART', amount: 180, reason: 'Extra surface masking consumables' },
      { label: 'Second Finishing Coat Labour', category: 'LABOUR', amount: 450, reason: 'Additional coat for uniform finish' },
    ],
  },
  {
    keywords: ['car', 'bike', 'tyre', 'puncture', 'battery', 'vehicle', 'windshield'],
    items: [
      { label: 'Engine Oil Top-up (1L Synthetic)', category: 'PART', amount: 550, reason: 'Low engine oil level found' },
      { label: 'Tubeless Puncture Mushroom Plug', category: 'PART', amount: 180, reason: 'Multiple puncture repair' },
      { label: 'Brake Pads / Shoe Replacement', category: 'PART', amount: 680, reason: 'Worn brake pads safety replacement' },
      { label: 'Spark Plug / Fuse Kit', category: 'PART', amount: 240, reason: 'Ignition/electrical fault part' },
      { label: '3M Interior & Wax Polish Add-on', category: 'OTHER', amount: 350, reason: 'Deep stain/gloss treatment' },
    ],
  },
  {
    keywords: ['clean', 'sofa', 'carpet', 'pest', 'kitchen', 'fridge'],
    items: [
      { label: 'Heavy Grease & Stain Chemical Kit', category: 'PART', amount: 280, reason: 'Hardened grease/stain removal' },
      { label: 'Anti-Fungal & Sanitizer Fogging', category: 'OTHER', amount: 390, reason: 'Deep sanitization treatment' },
      { label: 'Herbal Gel / Termite Barrier Injection', category: 'PART', amount: 450, reason: 'Extra infestation hotspot treatment' },
      { label: 'Extra Balcony / Loft Area Cleaning', category: 'LABOUR', amount: 400, reason: 'Additional unscheduled area requested' },
    ],
  },
];

const CATEGORY_PRESETS = {
  'home-repairs': [
    { label: 'Standard Spare Part / Fitting', category: 'PART', amount: 300, reason: 'Damaged component replacement' },
    { label: 'Sealant, Fasteners & Consumables', category: 'PART', amount: 150, reason: 'Mounting/sealing consumables' },
    { label: 'Extended Diagnostic & Repair Labour', category: 'LABOUR', amount: 350, reason: 'Additional repair time required' },
  ],
  'vehicle-services': [
    { label: 'Consumables & Oil/Coolant Top-up', category: 'PART', amount: 400, reason: 'Fluid/consumable replacement' },
    { label: 'Cable / Bulb / Fuse Replacement', category: 'PART', amount: 220, reason: 'Faulty minor component' },
    { label: 'Extended Mechanical Labour', category: 'LABOUR', amount: 300, reason: 'Additional mechanical adjustment' },
  ],
  'cleaning-hygiene': [
    { label: 'Industrial Stain & Scale Remover', category: 'PART', amount: 250, reason: 'Heavy limescale/stain treatment' },
    { label: 'Steam Sanitization Add-on', category: 'OTHER', amount: 350, reason: 'Deep steam hygiene treatment' },
    { label: 'Extra Room / Balcony Cleaning', category: 'LABOUR', amount: 400, reason: 'Additional area covered' },
  ],
  'home-it-smart-devices': [
    { label: 'CAT6 Patch Cable / BNC Connector', category: 'PART', amount: 260, reason: 'Damaged network/camera cable' },
    { label: '12V Power Adapter / Surge Strip', category: 'PART', amount: 450, reason: 'Faulty power adapter' },
    { label: 'Wall Mounting & Cable Concealing', category: 'LABOUR', amount: 300, reason: 'Additional mounting hardware & work' },
  ],
  'furniture-decor': [
    { label: 'Hardware, Hinges & Anchors Kit', category: 'PART', amount: 280, reason: 'Missing/broken fitting hardware' },
    { label: 'Extra Assembly / Alignment Labour', category: 'LABOUR', amount: 350, reason: 'Additional modular unit assembly' },
  ],
  'garden-outdoor': [
    { label: 'Organic Manure & Potting Mix (5kg)', category: 'PART', amount: 260, reason: 'Soil enrichment required' },
    { label: 'Neem Oil & Pest Treatment Spray', category: 'PART', amount: 220, reason: 'Plant pest/fungal control' },
    { label: 'Extra Pruning & Debris Disposal', category: 'LABOUR', amount: 350, reason: 'Heavy green waste clearance' },
  ],
  'packers-movers': [
    { label: 'Bubble Wrap & Stretch Film Roll', category: 'PART', amount: 350, reason: 'Extra fragile item cushioning' },
    { label: 'Corrugated Heavy-Duty Cartons (x3)', category: 'PART', amount: 420, reason: 'Additional packing boxes required' },
    { label: 'Staircase Carry / Appliance Unmount', category: 'LABOUR', amount: 500, reason: 'Extra floor/heavy handling' },
  ],
  'events-hub': [
    { label: 'Extra Balloon / Floral Backdrop Pack', category: 'PART', amount: 650, reason: 'Extended stage/wall decor' },
    { label: 'LED Par Light / Mic Battery Pack', category: 'PART', amount: 350, reason: 'Additional AV/lighting requirement' },
    { label: 'Extended Event Hour Support', category: 'LABOUR', amount: 500, reason: 'Extra event duration' },
  ],
};

const DEFAULT_FALLBACK_PRESETS = [
  { label: 'Required Replacement Part / Material', category: 'PART', amount: 300, reason: 'Additional part/material required on site' },
  { label: 'Consumables & Safety Kit', category: 'PART', amount: 150, reason: 'Extra consumables required' },
  { label: 'Additional Scope Labour', category: 'LABOUR', amount: 350, reason: 'Additional work beyond base checklist' },
];

export function getQuotationPresetsForJob(job) {
  const haystack = [
    job?.service?.slug,
    job?.service?.name,
    job?.requiredSkill?.name,
    job?.category?.slug,
    job?.category?.name,
    job?.problemDescription,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  const matched = [];
  const seen = new Set();

  for (const group of SERVICE_KEYWORD_PRESETS) {
    if (group.keywords.some((kw) => haystack.includes(kw))) {
      for (const item of group.items) {
        if (!seen.has(item.label)) {
          seen.add(item.label);
          matched.push(item);
        }
      }
    }
  }

  const catSlug = String(job?.category?.slug || '').toLowerCase();
  const catItems = CATEGORY_PRESETS[catSlug] || [];
  for (const item of catItems) {
    if (!seen.has(item.label)) {
      seen.add(item.label);
      matched.push(item);
    }
  }

  if (matched.length === 0) {
    return DEFAULT_FALLBACK_PRESETS;
  }

  return matched.slice(0, 8);
}
