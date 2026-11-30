/**
 * Work-related parts & extra-work quotation presets mapped strictly by exact
 * catalog service slug (and category slug fallback), avoiding false substring matches
 * (e.g. "coach" never matches "ac").
 */

const PRESET_GROUPS = {
  // Home Repairs
  'ac-repair': [
    { label: 'Refrigerant Gas Top-up (R32/R410A)', category: 'PART', amount: 1200, reason: 'Low refrigerant gas pressure detected' },
    { label: 'Outdoor Capacitor Replacement', category: 'PART', amount: 450, reason: 'Weak/burnt compressor capacitor' },
    { label: 'Copper Flare Nut & Pipe Joint', category: 'PART', amount: 350, reason: 'Pipe flare leak repair' },
    { label: 'Drain Pipe & Foam Insulation', category: 'PART', amount: 300, reason: 'Water leakage from blocked/damaged drain pipe' },
    { label: 'PCB Sensor / Thermistor Replacement', category: 'PART', amount: 650, reason: 'Faulty temperature sensor' },
    { label: 'High-Pressure Jet Coil Wash', category: 'LABOUR', amount: 350, reason: 'Heavy dust buildup on condenser coil' },
  ],
  electrical: [
    { label: '32A MCB / RCCB Breaker', category: 'PART', amount: 380, reason: 'Burnt or tripping MCB switch' },
    { label: 'Modular 6A/16A Switch & Socket', category: 'PART', amount: 220, reason: 'Damaged socket/switch replacement' },
    { label: '2.5 sqmm Copper Wire (per 5m)', category: 'PART', amount: 280, reason: 'Burnt internal wiring replacement' },
    { label: 'Heavy-Duty Power Plug / Connector', category: 'PART', amount: 180, reason: 'Melted power plug replacement' },
    { label: 'Fan / Motor Capacitor (2.5–4 µF)', category: 'PART', amount: 140, reason: 'Weak capacitor causing slow speed' },
    { label: 'Concealed Conduit / Wall Routing Labour', category: 'LABOUR', amount: 300, reason: 'Additional concealed wiring work' },
  ],
  'plumbing-fix': [
    { label: 'Ceramic Quarter-Turn Tap Cartridge', category: 'PART', amount: 260, reason: 'Leaking tap spindle/cartridge' },
    { label: 'PTFE Tape, Washers & Sealant Kit', category: 'PART', amount: 120, reason: 'Joint sealing and leak arrest' },
    { label: 'CPVC Elbow / Tee / Union Fitting', category: 'PART', amount: 240, reason: 'Cracked CPVC pipe joint replacement' },
    { label: 'Flexible Braided Angle Hose (18")', category: 'PART', amount: 290, reason: 'Burst/corroded inlet pipe' },
    { label: 'Flush Valve / Float Assembly', category: 'PART', amount: 520, reason: 'Continuous cistern leakage' },
  ],
  'carpenter-visit': [
    { label: 'Hydraulic Soft-Close Hinge (Pair)', category: 'PART', amount: 340, reason: 'Broken cabinet door hinges' },
    { label: 'Telescopic Drawer Channel (18")', category: 'PART', amount: 420, reason: 'Jammed drawer slider replacement' },
    { label: 'Mortise Handle / Latch Alignment', category: 'PART', amount: 380, reason: 'Faulty door latch hardware' },
    { label: 'Fasteners, Anchors & Wood Adhesive', category: 'PART', amount: 150, reason: 'Extra structural reinforcement' },
    { label: 'Plywood Edge Banding & Planing', category: 'LABOUR', amount: 350, reason: 'Additional wood fitting finish' },
  ],
  'painter-pro': [
    { label: 'Wall Putty & Crack Filler (2 kg)', category: 'PART', amount: 240, reason: 'Deep wall crack & damp patch prep' },
    { label: 'Damp-Proof Primer Coat (1L)', category: 'PART', amount: 420, reason: 'Moisture seepage priming required' },
    { label: 'Masking Tape, Rollers & Drop Sheet', category: 'PART', amount: 180, reason: 'Extra surface masking consumables' },
    { label: 'Second Finishing Coat Labour', category: 'LABOUR', amount: 450, reason: 'Additional coat for uniform finish' },
  ],
  'geyser-repair': [
    { label: 'Heating Element Coil (2000W)', category: 'PART', amount: 680, reason: 'Burnt water heating element' },
    { label: 'Thermal Thermostat & Cut-out Sensor', category: 'PART', amount: 360, reason: 'Faulty auto cut-off thermostat' },
    { label: 'Magnesium Anti-Scale Anode Rod', category: 'PART', amount: 420, reason: 'Corroded tank anode protection rod' },
    { label: 'Safety Pressure Release Valve', category: 'PART', amount: 240, reason: 'Leaking pressure safety valve' },
    { label: 'Braided Hot-Water Inlet/Outlet Pipe', category: 'PART', amount: 290, reason: 'Corroded geyser connection pipe' },
  ],
  'locksmith-pro': [
    { label: 'Mortise Lock Cylinder Core', category: 'PART', amount: 650, reason: 'Jammed or damaged cylinder lock' },
    { label: 'Night Latch / Deadbolt Mechanism', category: 'PART', amount: 850, reason: 'Main door latch replacement' },
    { label: 'Duplicate Laser / Brass Key Cutting', category: 'PART', amount: 250, reason: 'Extra spare key cutting required' },
    { label: 'Door Strike Plate & Hinge Realignment', category: 'LABOUR', amount: 300, reason: 'Door frame lock alignment' },
  ],
  'appliance-install': [
    { label: 'Washing Machine Inlet / Drain Hose Kit', category: 'PART', amount: 360, reason: 'Extended/leak-proof water hose' },
    { label: 'Anti-Vibration Rubber Mounting Pads', category: 'PART', amount: 280, reason: 'Spin stability & noise dampening' },
    { label: '16A Heavy-Duty Socket & Top Plug', category: 'PART', amount: 260, reason: 'Proper power point upgrade' },
    { label: 'Water Pressure Tap Adapter & Valve', category: 'PART', amount: 220, reason: 'Incompatible inlet tap connector' },
    { label: 'Wall Bracket & Levelling Anchor Kit', category: 'PART', amount: 320, reason: 'Extra mounting fasteners required' },
  ],
  'chimney-service': [
    { label: 'Carbon Charcoal Filter Cartridge', category: 'PART', amount: 650, reason: 'Saturated odour filter replacement' },
    { label: 'Heavy Baffle Filter Oil Degreaser Kit', category: 'PART', amount: 280, reason: 'Hardened kitchen oil buildup' },
    { label: 'Flexible Aluminium Exhaust Duct Pipe (6ft)', category: 'PART', amount: 480, reason: 'Torn or short exhaust ducting' },
    { label: 'Chimney Suction Capacitor / Switch PCB', category: 'PART', amount: 550, reason: 'Faulty touch panel / blower capacitor' },
    { label: 'Oil Collector Cup Replacement', category: 'PART', amount: 220, reason: 'Cracked or missing oil tray' },
  ],
  'water-purifier': [
    { label: 'RO Sediment + Pre-Carbon Filter Set', category: 'PART', amount: 750, reason: 'Choked pre-filtration cartridges' },
    { label: 'RO Membrane Cartridge (80 GPD)', category: 'PART', amount: 1450, reason: 'High TDS / blocked RO membrane' },
    { label: 'Post-Carbon / Mineralizer Cartridge', category: 'PART', amount: 550, reason: 'Expired taste & mineral filter' },
    { label: 'TDS Probe & Flow Restrictor (FR450)', category: 'PART', amount: 260, reason: 'Improper reject water ratio' },
    { label: 'Food-Grade RO Tubing & Elbow Fittings', category: 'PART', amount: 180, reason: 'Brittle/leaking RO pipe joints' },
  ],

  // Vehicle Services
  'car-wash': [
    { label: 'Foam Snow-Wash & pH Neutral Shampoo', category: 'PART', amount: 220, reason: 'Heavy mud/road grime pre-wash' },
    { label: 'Underbody Mud & Salt Pressure Rinse', category: 'LABOUR', amount: 300, reason: 'Deep under-chassis wash' },
    { label: 'Dashboard Trim & Interior Vacuum Care', category: 'OTHER', amount: 250, reason: 'Interior dust & gloss dressing' },
    { label: 'Tyre Dressing & Alloy Brake-Dust Clean', category: 'PART', amount: 180, reason: 'Hardened alloy brake dust' },
  ],
  'bike-repair': [
    { label: 'Engine Oil Change (1L Semi-Synthetic)', category: 'PART', amount: 550, reason: 'Burnt/low engine oil' },
    { label: 'Spark Plug & Air Filter Replacement', category: 'PART', amount: 340, reason: 'Misfiring / choked air intake' },
    { label: 'Chain Sprocket Clean & Lube Kit', category: 'PART', amount: 240, reason: 'Dry/noisy drive chain' },
    { label: 'Clutch / Front Brake Cable Replacement', category: 'PART', amount: 280, reason: 'Frayed control cable' },
    { label: 'Brake Shoe / Pad Set Replacement', category: 'PART', amount: 480, reason: 'Worn braking friction pads' },
  ],
  'battery-jumpstart': [
    { label: 'Battery Terminal Clamps & Anti-Rust Spray', category: 'PART', amount: 260, reason: 'Sulfated/loose battery terminals' },
    { label: 'Distilled Battery Top-up & Gravity Test', category: 'PART', amount: 150, reason: 'Low electrolyte level in cells' },
    { label: 'Heavy-Duty Fuse / Relay Replacement', category: 'PART', amount: 220, reason: 'Blown starter circuit fuse' },
    { label: 'Replacement 12V Terminal Lug & Cable Fix', category: 'LABOUR', amount: 300, reason: 'Damaged battery lead crimping' },
  ],
  'dent-paint': [
    { label: 'Body Filler Putty & Primer Coat', category: 'PART', amount: 480, reason: 'Deep dent panel levelling' },
    { label: 'OEM Color Match Paint & UV Clear Coat', category: 'PART', amount: 750, reason: 'Seamless multi-layer finish' },
    { label: 'Rubbing Compound & Machine Buffing', category: 'LABOUR', amount: 350, reason: 'Surrounding panel blend polish' },
    { label: 'Bumper Clip & Trim Fastener Set', category: 'PART', amount: 220, reason: 'Broken panel mounting clips' },
  ],
  'car-detailing': [
    { label: '9H Ceramic Booster Sealant Coat', category: 'PART', amount: 750, reason: 'Extra hydrophobic gloss layer' },
    { label: 'Clay Bar Decontamination & Swirl Polish', category: 'LABOUR', amount: 550, reason: 'Tree sap & swirl mark removal' },
    { label: 'Leather Seat Conditioning Balm', category: 'PART', amount: 380, reason: 'Dry seat leather nourishment' },
    { label: 'Headlight Oxidation Restoration Kit', category: 'OTHER', amount: 450, reason: 'Cloudy headlamp lens clarity' },
  ],
  'bike-puncture': [
    { label: 'Tubeless Puncture Mushroom Plug', category: 'PART', amount: 180, reason: 'Additional puncture/sidewall seal' },
    { label: 'Heavy-Duty Inner Tube (Front/Rear)', category: 'PART', amount: 420, reason: 'Torn tube beyond patch repair' },
    { label: 'Brass Tyre Valve Core & Stem Cap', category: 'PART', amount: 120, reason: 'Leaking valve pin stem' },
    { label: 'Rim Bead Sealant & Air Calibration', category: 'LABOUR', amount: 150, reason: 'Slow rim-edge air leak' },
  ],
  'windshield-repair': [
    { label: 'UV Resin Crack Injection Kit', category: 'PART', amount: 480, reason: 'Secondary stone chip or crack arm' },
    { label: 'Frameless Wiper Blade Pair', category: 'PART', amount: 520, reason: 'Hardened wiper rubber scratching glass' },
    { label: 'Hydrophobic Rain-Repellent Coating', category: 'OTHER', amount: 350, reason: 'Water beading clarity treatment' },
    { label: 'Windshield Polish & Pit Seal Cure', category: 'LABOUR', amount: 250, reason: 'Extra optical finishing polish' },
  ],
  'engine-coolant': [
    { label: 'Radiator Coolant Concentrate (1L)', category: 'PART', amount: 420, reason: 'Complete cooling circuit refill' },
    { label: 'Engine Oil Top-up (1L Synthetic)', category: 'PART', amount: 580, reason: 'Low engine oil level detected' },
    { label: 'Radiator Hose Clamp & Thermostat Seal', category: 'PART', amount: 260, reason: 'Weeping coolant hose joint' },
    { label: 'Spin-On Oil Filter Replacement', category: 'PART', amount: 320, reason: 'Clogged oil filter cartridge' },
  ],

  // Cleaning & Hygiene
  'deep-clean': [
    { label: 'Heavy Grease & Limescale Chemical Kit', category: 'PART', amount: 280, reason: 'Stubborn floor/tile buildup' },
    { label: 'Anti-Fungal & Sanitizer Fogging', category: 'OTHER', amount: 390, reason: 'Full home sanitization add-on' },
    { label: 'Window Channel & Mesh Track Detail Clean', category: 'LABOUR', amount: 300, reason: 'Extra window sliding track work' },
    { label: 'Extra Room / Loft / Balcony Clean', category: 'LABOUR', amount: 450, reason: 'Additional unscheduled area' },
  ],
  'sofa-cleaning': [
    { label: 'Enzyme Fabric Stain Remover Treatment', category: 'PART', amount: 280, reason: 'Coffee/ink/food stain extraction' },
    { label: 'Dust-Mite & Fabric Sanitizer Spray', category: 'OTHER', amount: 320, reason: 'Allergen & odour neutralization' },
    { label: 'Carpet Deep Injection Shampoo', category: 'PART', amount: 350, reason: 'Heavy rug soil extraction' },
    { label: 'Extra Cushion / Dining Chair Set Clean', category: 'LABOUR', amount: 300, reason: 'Additional seating pieces' },
  ],
  'pest-control': [
    { label: 'Herbal Cockroach Gel Bait Syringe', category: 'PART', amount: 320, reason: 'Heavy kitchen hinge infestation' },
    { label: 'Termite Drill & Chemical Barrier Injection', category: 'PART', amount: 650, reason: 'Localized wood/skirting termite treatment' },
    { label: 'Rodent Tamper-Proof Bait & Glue Stations (x4)', category: 'PART', amount: 380, reason: 'Utility & loft rodent control' },
    { label: 'Balcony Mosquito Larvicide Spray', category: 'OTHER', amount: 290, reason: 'Outdoor stagnant water hotspots' },
  ],
  'water-tank-clean': [
    { label: 'Food-Grade Tank Disinfectant Treatment', category: 'PART', amount: 260, reason: 'Algae & bacterial disinfection' },
    { label: 'Sediment & Sludge Dewatering Pump Work', category: 'LABOUR', amount: 350, reason: 'Heavy silt layer at tank bottom' },
    { label: 'Float Ball Valve & Overflow Mesh Screen', category: 'PART', amount: 340, reason: 'Worn shutoff valve / torn insect mesh' },
    { label: 'Tank Lid Rubber Gasket Seal', category: 'PART', amount: 180, reason: 'Loose/damaged overhead cover seal' },
  ],
  'bathroom-deep-clean': [
    { label: 'Hard-Water Limescale Descaler Treatment', category: 'PART', amount: 260, reason: 'Calcified tap & floor scaling' },
    { label: 'Tile Grout & Silicone Joint Refresh', category: 'PART', amount: 340, reason: 'Blackened corner sealant replacement' },
    { label: 'Exhaust Fan & Showerhead Descaling', category: 'LABOUR', amount: 250, reason: 'Grease & mineral nozzle cleaning' },
    { label: 'Glass Partition Water-Spot Polish', category: 'OTHER', amount: 280, reason: 'Hazy shower glass restoration' },
  ],
  'kitchen-deep-clean': [
    { label: 'Heavy Carbon & Oil-Soot Degreaser', category: 'PART', amount: 280, reason: 'Baked-on stove & wall grease' },
    { label: 'Chimney Baffle Filter Hot-Soak Scrub', category: 'LABOUR', amount: 320, reason: 'Clogged mesh/baffle filters' },
    { label: 'Sink Drain Enzymatic De-clogger', category: 'PART', amount: 220, reason: 'Slow sink grease trap flow' },
    { label: 'Overhead Loft & Storage Degreasing', category: 'LABOUR', amount: 380, reason: 'Additional upper cabinet cleaning' },
  ],
  'fridge-cleaning': [
    { label: 'Food-Safe Antibacterial Deodorizer Spray', category: 'PART', amount: 180, reason: 'Odour & spill sanitization' },
    { label: 'Magnetic Door Gasket Clean & Conditioning', category: 'LABOUR', amount: 220, reason: 'Mould in rubber door beading' },
    { label: 'Rear Drain Tray & Condenser Coil Dusting', category: 'LABOUR', amount: 260, reason: 'Overflow tray & coil cleaning' },
    { label: 'Activated Charcoal Odour Absorber Pack', category: 'PART', amount: 190, reason: 'Long-lasting fridge freshness' },
  ],

  // Events & Celebrations
  'birthday-decor': [
    { label: 'Extra Metallic / Helium Balloon Arch Pack', category: 'PART', amount: 650, reason: 'Larger entrance or backdrop balloon arch' },
    { label: 'Custom Name LED / Foil Banner Set', category: 'PART', amount: 450, reason: 'Personalized birthday name signage' },
    { label: 'Backdrop Curtain & Floral Garland Draping', category: 'PART', amount: 550, reason: 'Extended stage fabric backdrop' },
    { label: 'Extra Event Decor Setup Extension (+1 Hr)', category: 'LABOUR', amount: 400, reason: 'Additional venue customization time' },
  ],
  'catering-service': [
    { label: 'Additional Guest Plate Allocation (+5 Plates)', category: 'PART', amount: 1250, reason: 'Extra walk-in guests added' },
    { label: 'Chafing Fuel & Eco-Disposable Cutlery Pack', category: 'PART', amount: 380, reason: 'Extended serving ware & warmer fuel' },
    { label: 'Live Chaat / Dessert Counter Setup', category: 'OTHER', amount: 950, reason: 'Additional live food station' },
    { label: 'Extra Serving Steward Support', category: 'LABOUR', amount: 600, reason: 'Additional buffet table service' },
  ],
  'dj-setup': [
    { label: 'Extra Powered Subwoofer / Monitor Speaker', category: 'PART', amount: 900, reason: 'Larger crowd acoustic coverage' },
    { label: 'Wireless UHF Handheld Mic Pair', category: 'PART', amount: 450, reason: 'Extra cordless mics for speeches' },
    { label: 'DMX Audio Splitter & Long XLR Cable Run', category: 'PART', amount: 300, reason: 'Extended mixer distance connection' },
    { label: 'Extended DJ Performance Slot (+1 Hr)', category: 'LABOUR', amount: 800, reason: 'Event runtime extension' },
  ],
  'photographer-pro': [
    { label: 'Extra Edited High-Res Photo Batch (+50 Pics)', category: 'OTHER', amount: 750, reason: 'Additional retouched photo deliverables' },
    { label: 'Candid Gimbal Highlight Reel Cut', category: 'LABOUR', amount: 950, reason: 'Short vertical video reel edit' },
    { label: 'Instant Polaroid Print Pack (20 Sheets)', category: 'PART', amount: 550, reason: 'On-spot guest photo keepsakes' },
    { label: 'Extended Photography Coverage (+1 Hr)', category: 'LABOUR', amount: 700, reason: 'Late ceremony / cake cutting stay' },
  ],
  'stage-lighting': [
    { label: 'Extra LED Par Can Wash Lights (Set of 4)', category: 'PART', amount: 750, reason: 'Wider stage color wash coverage' },
    { label: 'Smoke / Haze Machine & Fluid Refill', category: 'PART', amount: 550, reason: 'Atmospheric laser beam visibility' },
    { label: 'Warm Fairy & String Curtain Lights', category: 'PART', amount: 450, reason: 'Ambience perimeter wall lighting' },
    { label: 'Heavy-Duty Power Distribution Box & Truss Fix', category: 'LABOUR', amount: 400, reason: 'Additional stage rig power routing' },
  ],
  'anchor-emcee': [
    { label: 'Custom Bilingual Script & Quiz Prop Cards', category: 'PART', amount: 350, reason: 'Tailored family & corporate trivia' },
    { label: 'Interactive Party Game Kit & Small Prizes', category: 'PART', amount: 550, reason: 'Extra engagement props for guests' },
    { label: 'Wireless Lapel Mic & Alkaline Battery Pack', category: 'PART', amount: 250, reason: 'Dedicated hands-free audio backup' },
    { label: 'Extended Event Hosting Slot (+1 Hr)', category: 'LABOUR', amount: 650, reason: 'Program runtime extension' },
  ],

  // Home IT & Tech Support
  'wifi-setup': [
    { label: 'CAT6 Shielded Patch Cable (10m) & RJ45 Plugs', category: 'PART', amount: 320, reason: 'Wired backhaul between routers' },
    { label: 'Mesh Node Wall-Mount Stand & Bracket', category: 'PART', amount: 280, reason: 'Elevated corner router placement' },
    { label: '12V Router Mini-UPS Backup Cable Kit', category: 'PART', amount: 450, reason: 'Uninterrupted Wi-Fi during power cuts' },
    { label: 'Wall Cable Concealing & Trunking', category: 'LABOUR', amount: 300, reason: 'Neat concealed Ethernet routing' },
  ],
  'cctv-setup': [
    { label: 'BNC & DC Power Connector Set (x4)', category: 'PART', amount: 240, reason: 'Loose/oxidized camera video connectors' },
    { label: '12V 5A Regulated SMPS Camera Power Supply', category: 'PART', amount: 520, reason: 'Flickering or dead camera adapter' },
    { label: 'Weatherproof PVC Camera Junction Box', category: 'PART', amount: 220, reason: 'Outdoor rain protection housing' },
    { label: '3+1 CCTV Cable Run Extension (per 15m)', category: 'PART', amount: 420, reason: 'Longer camera distance routing' },
    { label: 'High-Endurance 64GB Surveillance microSD', category: 'PART', amount: 650, reason: 'Continuous loop recording storage' },
  ],
  'smart-doorbell': [
    { label: 'Indoor Wireless Plug-In Chime Receiver', category: 'PART', amount: 580, reason: 'Extra chime ring inside bedroom' },
    { label: 'Angled Door Frame Wedge Bracket (15°)', category: 'PART', amount: 240, reason: 'Wide corridor viewing angle fix' },
    { label: '12V Doorbell Power Adapter Transformer', category: 'PART', amount: 380, reason: 'Continuous hardwired doorbell power' },
    { label: 'Silicone Weatherproof Rain Shield Cover', category: 'PART', amount: 220, reason: 'Direct rain splash protection' },
  ],
  'smart-tv-setup': [
    { label: 'Heavy-Duty Tilting TV Wall Mount Bracket', category: 'PART', amount: 680, reason: 'VESA wall mount for 32"–65" TV' },
    { label: '4K Ultra-HD HDMI 2.1 Braided Cable (2m)', category: 'PART', amount: 350, reason: 'eARC soundbar / console video cable' },
    { label: 'Concealed Wall Cable Raceway Channel', category: 'PART', amount: 280, reason: 'Hide hanging power/HDMI cords' },
    { label: 'Surge-Protected Multi-Socket Extension Strip', category: 'PART', amount: 450, reason: 'Safe power for TV + set-top box' },
  ],
  'pc-tuneup': [
    { label: 'CPU Thermal Paste & Cooling Fan Dust Clean', category: 'LABOUR', amount: 350, reason: 'Laptop overheating / thermal throttling' },
    { label: '2.5" SATA / NVMe SSD Mounting Caddy Kit', category: 'PART', amount: 320, reason: 'Secondary storage drive upgrade hardware' },
    { label: 'USB-to-SATA External Data Backup Transfer', category: 'LABOUR', amount: 400, reason: 'Pre-OS backup of user files' },
    { label: 'Antivirus & Recovery USB Media Setup', category: 'PART', amount: 450, reason: 'Malware protection & bootable rescue drive' },
  ],
  'printer-install': [
    { label: 'Shielded High-Speed USB 2.0 Printer Cable', category: 'PART', amount: 220, reason: 'Direct wired fallback connection' },
    { label: 'Ink Tank Refill Bottle / Maintenance Sponge', category: 'PART', amount: 450, reason: 'Low ink tank or printhead flush' },
    { label: 'Test Photo & Alignment A4 Paper Pack', category: 'PART', amount: 180, reason: 'Nozzle & color calibration check' },
    { label: 'Extra Device Wi-Fi Print Sync (+2 Devices)', category: 'LABOUR', amount: 250, reason: 'Connect additional family laptops/phones' },
  ],
  'home-theater-sync': [
    { label: 'Optical TOSLINK / HDMI eARC Audio Cable', category: 'PART', amount: 380, reason: 'Lossless digital audio link' },
    { label: '16-Gauge Oxygen-Free Speaker Wire (10m)', category: 'PART', amount: 420, reason: 'Rear satellite speaker extension' },
    { label: 'Satellite Wall Mounting Brackets (Pair)', category: 'PART', amount: 360, reason: 'Ear-level surround speaker mounting' },
    { label: 'Room Acoustic Delay & Bass Calibration', category: 'LABOUR', amount: 400, reason: 'Fine-tuned speaker distance & EQ' },
  ],

  // Care & Family
  'elder-care': [
    { label: 'Digital BP Cuff & SpO2 Oximeter Monitoring', category: 'OTHER', amount: 250, reason: 'Vitals check & daily log chart' },
    { label: 'Adult Hygiene & Sanitization Care Pack', category: 'PART', amount: 320, reason: 'Disposable wipes & bed hygiene consumables' },
    { label: '7-Day Morning/Night Pill Organizer Box', category: 'PART', amount: 180, reason: 'Structured medicine dose sorting' },
    { label: 'Extended Care Attendant Shift (+2 Hours)', category: 'LABOUR', amount: 450, reason: 'Additional home supervision hours' },
  ],
  'beauty-home': [
    { label: 'Keratin & Argan Hair Spa Ampoule Pack', category: 'PART', amount: 450, reason: 'Deep frizz repair hair treatment' },
    { label: 'Disposable Wax Strips & Hygiene Apron Kit', category: 'PART', amount: 180, reason: 'Extra single-use salon consumables' },
    { label: 'Vitamin-C / Gold Facial Sheet Mask Add-on', category: 'PART', amount: 350, reason: 'Brightening post-cleanup mask' },
    { label: 'Gel Polish & Foot Peel Spa Add-on', category: 'OTHER', amount: 400, reason: 'Additional manicure/pedicure care' },
  ],
  'makeup-artist': [
    { label: 'Waterproof HD Setting Spray & Glow Primer', category: 'PART', amount: 450, reason: 'Long-wear humid weather lock' },
    { label: '3D Faux-Mink Lashes & Sensitive Glue Pair', category: 'PART', amount: 320, reason: 'Custom eye lash styling' },
    { label: 'Hair Extensions & Fresh Floral Bun Pins', category: 'PART', amount: 480, reason: 'Voluminous bridal/party hairdo' },
    { label: 'Extra Family Member Quick Touch-up', category: 'LABOUR', amount: 650, reason: 'Additional guest light styling' },
  ],
  'yoga-instructor': [
    { label: 'Anti-Skid TPE Yoga Mat & Cotton Strap', category: 'PART', amount: 550, reason: 'Dedicated home practice mat & prop' },
    { label: 'Meditation Bolster / Pranayama Cushion', category: 'PART', amount: 380, reason: 'Posture & spine alignment support' },
    { label: 'Custom 30-Day Flexibility & Breath Routine PDF', category: 'OTHER', amount: 250, reason: 'Written daily self-practice chart' },
    { label: 'Extended Mobility & Stretching (+30 Min)', category: 'LABOUR', amount: 300, reason: 'Extra guided session time' },
  ],
  'cook-for-day': [
    { label: 'Extra Party Dish / Sweet Dessert Prep', category: 'LABOUR', amount: 350, reason: 'Additional menu item preparation' },
    { label: 'Weekly Base Masala & Chopping Prep Batch', category: 'LABOUR', amount: 300, reason: 'Advance fridge meal-prep batch' },
    { label: 'Extra Guest Portion Cooking (+4 Servings)', category: 'OTHER', amount: 280, reason: 'Larger family meal quantity' },
    { label: 'Extended Kitchen Cleanup & Shift (+1 Hr)', category: 'LABOUR', amount: 250, reason: 'Additional kitchen runtime' },
  ],

  // Utility & Daily Services
  'driver-demand': [
    { label: 'Highway Toll & Fastag Reimbursement', category: 'OTHER', amount: 250, reason: 'Actual expressway toll passage' },
    { label: 'Extra Driving Hour Beyond Base Booking', category: 'LABOUR', amount: 220, reason: 'Traffic or schedule extension' },
    { label: 'Late-Night Return Conveyance Allowance', category: 'OTHER', amount: 180, reason: 'Post-10 PM safe return transit' },
    { label: 'Valet Parking Ticket Reimbursement', category: 'OTHER', amount: 120, reason: 'Paid mall/airport parking slip' },
  ],
  'packers-helper': [
    { label: 'Bubble Wrap & Stretch Film Roll', category: 'PART', amount: 350, reason: 'Fragile furniture & glass wrapping' },
    { label: 'Heavy-Duty Packing Tape & Marker Kit', category: 'PART', amount: 180, reason: 'Additional carton sealing tape' },
    { label: 'Corrugated 5-Ply Cartons (Set of 3)', category: 'PART', amount: 420, reason: 'Extra packing boxes needed on site' },
    { label: 'No-Lift Staircase Carry Support', category: 'LABOUR', amount: 450, reason: 'Upper floor manual heavy carry' },
  ],
  'errand-boy': [
    { label: 'Multi-Stop Detour Route Add-on', category: 'LABOUR', amount: 150, reason: 'Extra pickup/drop address stop' },
    { label: 'Waterproof Sealed Document Folder', category: 'PART', amount: 90, reason: 'Rain/tamper protection for papers' },
    { label: 'Queue / Counter Waiting Extension (+30m)', category: 'LABOUR', amount: 140, reason: 'Long counter processing wait' },
    { label: 'Paid Parking / Gate Entry Receipt', category: 'OTHER', amount: 80, reason: 'Actual premises entry/parking charge' },
  ],
  'laundry-pickup': [
    { label: 'Delicate Silk / Wool Stain Pre-Treatment', category: 'PART', amount: 220, reason: 'Collar/oil spot chemical treatment' },
    { label: 'Suit Garment Cover & Steam Press Finish', category: 'PART', amount: 260, reason: 'Protective blazer/saree packaging' },
    { label: 'Extra Laundry Weight Batch (+3 kg)', category: 'LABOUR', amount: 320, reason: 'Additional clothes load beyond base' },
    { label: 'Express Same-Day Delivery Upgrade', category: 'OTHER', amount: 200, reason: 'Priority turnaround slot' },
  ],
  'ironing-help': [
    { label: 'Natural Cotton Starch & Crisp Collar Spray', category: 'PART', amount: 120, reason: 'Formal shirt & saree stiffening' },
    { label: 'Extra Garment Batch (+15 Clothes)', category: 'LABOUR', amount: 250, reason: 'Additional clothes basket' },
    { label: 'Delicate Silk / Blazer Steam Press Care', category: 'LABOUR', amount: 220, reason: 'Low-heat vertical steaming' },
    { label: 'Garment Hanger & Folding Organizer Pack', category: 'PART', amount: 150, reason: 'Extra shirt hangers supplied' },
  ],

  // Learning & Support (100% educational/coaching add-ons — ZERO AC/hardware leaks!)
  'home-tuition': [
    { label: 'Printed Chapter Workbook & Practice Sheets', category: 'PART', amount: 220, reason: 'Printed exercises for daily homework' },
    { label: 'Weekly Mock Test & Answer Evaluation Set', category: 'OTHER', amount: 280, reason: 'Exam pattern practice & grading' },
    { label: 'Formula & Concept Revision Flashcards', category: 'PART', amount: 180, reason: 'Quick memory aid card deck' },
    { label: 'Extra Doubt-Clearing Session (+30 Min)', category: 'LABOUR', amount: 300, reason: 'Additional topic revision time' },
  ],
  'seniors-computer': [
    { label: 'Large-Print Illustrated Step Guidebook', category: 'PART', amount: 240, reason: 'Easy-to-read home reference booklet' },
    { label: 'Capacitive Stylus Pen & Anti-Glare Guard', category: 'PART', amount: 280, reason: 'Easier touchscreen tapping clarity' },
    { label: 'Scam-Safe UPI & WhatsApp Privacy Setup', category: 'OTHER', amount: 200, reason: '2FA & fraud-blocker walkthrough' },
    { label: 'Extended Hands-On Practice (+30 Min)', category: 'LABOUR', amount: 250, reason: 'Repeated guided practice' },
  ],
  'spoken-english': [
    { label: 'Printed Phonetics & Pronunciation Workbook', category: 'PART', amount: 240, reason: 'Structured vowel/consonant drill book' },
    { label: 'Daily Vocabulary & Office Idioms Flashcards', category: 'PART', amount: 190, reason: 'Practical fluency phrase deck' },
    { label: 'Mock Interview & Presentation Score Sheet', category: 'OTHER', amount: 300, reason: 'Personalized accent & grammar audit' },
    { label: 'Extended 1-on-1 Conversation Drill (+30 Min)', category: 'LABOUR', amount: 320, reason: 'Extra live speaking fluency practice' },
  ],
  'coding-tutor': [
    { label: 'GitHub Portfolio & Project Repo Setup', category: 'OTHER', amount: 350, reason: 'Clean README & deployment hosting' },
    { label: 'Printed Algorithm & Syntax Cheat-Sheet', category: 'PART', amount: 180, reason: 'Quick desktop coding reference' },
    { label: 'Live Bug-Hunt & PR Code Review Session', category: 'LABOUR', amount: 400, reason: 'Deep debugging on student codebase' },
    { label: 'Extended Project Mentoring (+30 Min)', category: 'LABOUR', amount: 350, reason: 'Additional hands-on feature build' },
  ],
  'resume-writing': [
    { label: 'ATS-Friendly Resume Template Bundle (x3)', category: 'PART', amount: 280, reason: 'Editable Word/PDF role-specific layouts' },
    { label: 'LinkedIn Headline, About & Banner Rewrite', category: 'OTHER', amount: 450, reason: 'Recruiter keyword profile optimization' },
    { label: 'Cover Letter & Recruiter Cold-Email Kit', category: 'PART', amount: 250, reason: 'Tailored outreach templates' },
    { label: '1-on-1 Mock HR Screening Feedback (+30m)', category: 'LABOUR', amount: 400, reason: 'Interview pitch refinement' },
  ],

  // Property Services
  'tenant-ready': [
    { label: 'Latch Tightening & LED Bulb Swap Kit', category: 'PART', amount: 280, reason: 'Quick move-in hardware/lighting fixes' },
    { label: 'Sink Silicone Sealing & Putty Touch-up', category: 'PART', amount: 320, reason: 'Minor wall & counter handover polish' },
    { label: 'Balcony & Utility Pressure Rinse', category: 'LABOUR', amount: 380, reason: 'Handover exterior dust clearance' },
    { label: 'Digital Meter & Key Handover Inventory PDF', category: 'OTHER', amount: 200, reason: 'Signed move-in condition log' },
  ],
  'rental-inspection': [
    { label: 'Wall Moisture & Seepage Meter Scan', category: 'OTHER', amount: 350, reason: 'Hidden dampness detection across rooms' },
    { label: 'Electrical Socket Polarity & Earthing Test', category: 'OTHER', amount: 280, reason: 'Room-by-room outlet safety test' },
    { label: 'High-Res Snagging Photo Dossier PDF', category: 'PART', amount: 250, reason: 'Annotated defect report for landlord/builder' },
    { label: 'Plumbing Pressure & Drain Flow Audit', category: 'LABOUR', amount: 300, reason: 'Check concealed valve & trap leaks' },
  ],
  'pest-pre-purchase': [
    { label: 'Termite Moisture & Wood-Borer Probe Test', category: 'OTHER', amount: 420, reason: 'Door frame & wardrobe timber inspection' },
    { label: 'Thermal Dampness & Structural Hairline Scan', category: 'OTHER', amount: 480, reason: 'Wall & ceiling seepage check' },
    { label: 'Pre-Purchase Hygiene & Defect Summary PDF', category: 'PART', amount: 250, reason: 'Negotiation-ready inspection certificate' },
    { label: 'Preventive Termite/Gel Spot Treatment', category: 'PART', amount: 390, reason: 'Immediate entry-point barrier' },
  ],
  'house-appraisal': [
    { label: 'Local Circle-Rate & Recent Sale Comps Sheet', category: 'PART', amount: 450, reason: 'Comparable locality price benchmark' },
    { label: 'Laser Carpet vs Built-Up Area Verification', category: 'LABOUR', amount: 500, reason: 'On-site exact room measurement' },
    { label: 'Certified Valuation & Rental Yield PDF', category: 'OTHER', amount: 350, reason: 'Signed appraisal report' },
    { label: 'Additional Commercial / Plot Floor Appraisal', category: 'LABOUR', amount: 600, reason: 'Extra floor or annexure evaluation' },
  ],
  'key-management': [
    { label: 'Tamper-Evident Key Security Seal Tags (x5)', category: 'PART', amount: 180, reason: 'Sealed key custody log tracking' },
    { label: 'Bi-Weekly Tap Run & Plant Watering Visit', category: 'LABOUR', amount: 350, reason: 'Maintain locked flat utilities & plants' },
    { label: 'Emergency Society/Vendor Escort Visit', category: 'LABOUR', amount: 450, reason: 'Supervised access for repair/meter visit' },
    { label: 'Mail & Courier Collection Forwarding', category: 'OTHER', amount: 220, reason: 'Safe custody & dispatch of post' },
  ],

  // Festive & Seasonal
  waterproofing: [
    { label: 'Elastomeric Roof Crack Sealant Paste (2 kg)', category: 'PART', amount: 480, reason: 'Open terrace hairline fissure filling' },
    { label: 'Acrylic Waterproof Barrier Coat Drum (4L)', category: 'PART', amount: 950, reason: 'Extra terrace coat thickness' },
    { label: 'Fiber Mesh Reinforcement Joint Roll', category: 'PART', amount: 320, reason: 'Corner parapet crack bridging' },
    { label: 'Parapet & Rainwater Drain Outlet Grouting', category: 'LABOUR', amount: 450, reason: 'Seal leaky roof drain collars' },
  ],
  'diwali-prep': [
    { label: 'Waterproof Outdoor LED Rice Light Strings', category: 'PART', amount: 420, reason: 'Balcony & grill festive lighting' },
    { label: 'Toran Hooks & Brass Diya Mounting Pack', category: 'PART', amount: 220, reason: 'Damage-free doorway decor hooks' },
    { label: 'Balcony & Window Track Festive Wash', category: 'LABOUR', amount: 380, reason: 'Extra exterior dust rinse' },
    { label: 'Puja Room Brass Polishing Treatment', category: 'OTHER', amount: 280, reason: 'Restore shine on brass lamps/idols' },
  ],
  'air-purifier-service': [
    { label: 'True HEPA H13 Replacement Filter', category: 'PART', amount: 1350, reason: 'Choked particulate HEPA filter' },
    { label: 'Activated Carbon Odour Pre-Filter Sheet', category: 'PART', amount: 520, reason: 'Smoke/VOC carbon filter saturation' },
    { label: 'PM2.5 Laser Optical Sensor Cleaning', category: 'LABOUR', amount: 280, reason: 'Inaccurate AQI reading dust cleanup' },
    { label: 'Blower Impeller & Grill Sanitization', category: 'LABOUR', amount: 250, reason: 'Deep clean internal fan blades' },
  ],
  'christmas-tree-decor': [
    { label: 'Outdoor Weatherproof Extension & Timer Plug', category: 'PART', amount: 380, reason: 'Safe automated evening lawn lighting' },
    { label: 'Shatterproof Ornament & Star Topper Pack', category: 'PART', amount: 450, reason: 'Extra tree bauble & ribbon accents' },
    { label: 'Artificial Pine Garland & Warm LED Sync', category: 'PART', amount: 520, reason: 'Railing & mantel festive wrap' },
    { label: 'Lawn Stake & Rainproof Power Junction Box', category: 'PART', amount: 280, reason: 'Moisture-safe garden light joints' },
  ],
  'holi-color-clean': [
    { label: 'Organic Pigment & Stain Lifter Chemical Kit', category: 'PART', amount: 340, reason: 'Stubborn gulal/permanent colour marks' },
    { label: 'Exterior Balcony Pressure Wash Rinse', category: 'LABOUR', amount: 420, reason: 'Floor, railing & porch color removal' },
    { label: 'Touch-up Primer & Paint Patch (1L)', category: 'PART', amount: 450, reason: 'Cover permanent exterior wall blotches' },
    { label: 'Cushion & Curtain Steam De-staining', category: 'OTHER', amount: 380, reason: 'Soft furnishing colour extraction' },
  ],

  // Furniture & Decor
  'furniture-assembly': [
    { label: 'Cam Lock, Dowel & Allen Bolt Hardware Pack', category: 'PART', amount: 240, reason: 'Missing or stripped flat-pack fasteners' },
    { label: 'Anti-Tip Heavy Wall Anchor Brackets', category: 'PART', amount: 280, reason: 'Tall wardrobe child-safety wall fix' },
    { label: 'Felt Floor Protector Pads (Set of 16)', category: 'PART', amount: 140, reason: 'Scratch protection for wooden/tile floor' },
    { label: 'Extra Modular Unit / Shelf Assembly', category: 'LABOUR', amount: 450, reason: 'Additional flat-pack furniture piece' },
  ],
  'furniture-polish': [
    { label: 'Melamine / PU Wood Polish Top Coat (1L)', category: 'PART', amount: 580, reason: 'Protective satin/gloss wood finish' },
    { label: 'Wood Grain Filler & Fine Grit Abrasive Kit', category: 'PART', amount: 220, reason: 'Scratch filling & smooth prepping' },
    { label: 'Brass Handle Buffing & Hardware Wax', category: 'OTHER', amount: 240, reason: 'Restore tarnished vintage knobs' },
    { label: 'Heat Ring & White Water Mark Restoration', category: 'LABOUR', amount: 380, reason: 'Deep tabletop blemish removal' },
  ],
  'interior-design': [
    { label: '2D/3D Furniture & Lighting Plan Revision', category: 'OTHER', amount: 850, reason: 'Extra layout concept option' },
    { label: 'Laminate, Paint & Upholstery Swatch Binder', category: 'PART', amount: 450, reason: 'Physical material palette samples' },
    { label: 'False Ceiling & Electrical Point Drawing', category: 'OTHER', amount: 650, reason: 'Detailed contractor working drawing' },
    { label: 'Extra Room Design Walk-Through (+1 Hr)', category: 'LABOUR', amount: 500, reason: 'Additional room styling plan' },
  ],
  'wallpaper-install': [
    { label: 'Heavy-Duty Vinyl Wallpaper Adhesive (1 kg)', category: 'PART', amount: 340, reason: 'High-tack mould-resistant wall paste' },
    { label: 'Wall Sealer Primer Coat Before Pasting', category: 'PART', amount: 380, reason: 'Prevent peeling on chalky plaster' },
    { label: 'Seam Roller & Switchboard Trim Finishing', category: 'LABOUR', amount: 280, reason: 'Crisp cutout around sockets/cornices' },
    { label: 'Extra Accent Wall Roll Hanging (+1 Roll)', category: 'LABOUR', amount: 450, reason: 'Additional wall panel installation' },
  ],
  'sofa-upholstery': [
    { label: 'High-Density 40D PU Foam Seat Cushion', category: 'PART', amount: 850, reason: 'Sunken seat foam replacement' },
    { label: 'Matching Velvet / Leatherette Patch Fabric', category: 'PART', amount: 550, reason: 'Torn armrest/backrest panel re-cover' },
    { label: 'Zig-Zag Spring & Elastic Webbing Repair', category: 'PART', amount: 420, reason: 'Broken under-seat suspension support' },
    { label: 'Wooden Leg Tighten & Dust Under-Cloth', category: 'LABOUR', amount: 300, reason: 'Frame wobbling & base fabric fix' },
  ],
  'curtain-installation': [
    { label: 'Heavy Stainless Finial Brackets & Wall Plugs', category: 'PART', amount: 320, reason: 'Extra center load-bearing rod supports' },
    { label: 'Aluminium Sliding Curtain Track (6ft)', category: 'PART', amount: 580, reason: 'Ceiling-mounted sheer drape rail' },
    { label: 'Eyelet Ring / Hook Runner Replacement Pack', category: 'PART', amount: 180, reason: 'Broken/missing curtain sliders' },
    { label: 'Vertical Drape & Pleat Steam Finishing', category: 'LABOUR', amount: 300, reason: 'Remove folding creases after hanging' },
  ],
  'modular-kitchen-fix': [
    { label: 'Hydraulic Soft-Close Cabinet Hinges (Pair)', category: 'PART', amount: 340, reason: 'Slamming or rusted cupboard doors' },
    { label: 'Telescopic Ball-Bearing Channel (18")', category: 'PART', amount: 440, reason: 'Stuck cutlery/thali basket runner' },
    { label: 'Tandem Drawer Alignment & Screw Kit', category: 'PART', amount: 260, reason: 'Tilted drawer front adjustment' },
    { label: 'Under-Sink Aluminium Moisture Liner Mat', category: 'PART', amount: 380, reason: 'Protect cabinet base from dampness' },
  ],

  // Garden & Outdoor
  'plant-care': [
    { label: 'Organic Vermicompost & Cocopeat Mix (5 kg)', category: 'PART', amount: 260, reason: 'Nutrient-depleted pot soil enrichment' },
    { label: 'Cold-Pressed Neem Oil & Anti-Fungal Spray', category: 'PART', amount: 220, reason: 'Mealybug/aphid leaf protection' },
    { label: 'Terracotta / Nursery Repotting Planter Pot', category: 'PART', amount: 320, reason: 'Root-bound plant pot upgrade' },
    { label: 'Extra Pruning & Green Waste Disposal', category: 'LABOUR', amount: 300, reason: 'Heavy trimmed branch cleanup' },
  ],
  'lawn-mowing': [
    { label: 'Granular Turf Booster & Bio-Fertilizer (2 kg)', category: 'PART', amount: 280, reason: 'Patchy yellowing lawn recovery' },
    { label: 'Nylon Brushcutter Spool & Border Edging', category: 'LABOUR', amount: 260, reason: 'Crisp walkway & flowerbed edges' },
    { label: 'Selective Broadleaf Weed Spot Treatment', category: 'PART', amount: 240, reason: 'Invasive lawn weed removal' },
    { label: 'Wet Grass Bagging & Yard Composting', category: 'LABOUR', amount: 300, reason: 'Full clipping haul-away' },
  ],
  'welding-gate-fix': [
    { label: 'MS Welding Rods, Cut-off Discs & Grinding', category: 'PART', amount: 360, reason: 'Broken gate bar / hinge weld joint' },
    { label: 'Heavy-Duty Sliding Gate Roller Wheel Bearing', category: 'PART', amount: 520, reason: 'Jammed gate track bearing' },
    { label: 'Slide Drop-Bolt / Padlock Hasp Fabrication', category: 'PART', amount: 380, reason: 'New gate locking latch assembly' },
    { label: 'Red-Oxide Anti-Rust Primer Coat', category: 'PART', amount: 240, reason: 'Seal fresh bare weld against rust' },
  ],
  'drip-irrigation': [
    { label: '16mm UV Drip Lateral Pipe (25m Roll)', category: 'PART', amount: 420, reason: 'Extended planter line coverage' },
    { label: 'Adjustable Micro-Drippers & Tees (Set of 20)', category: 'PART', amount: 280, reason: 'Blocked emitters or extra pots' },
    { label: 'Digital Automatic Watering Timer Valve', category: 'PART', amount: 950, reason: 'Hands-free scheduled watering' },
    { label: 'Inline Mesh Disc Filter & Flow Regulator', category: 'PART', amount: 340, reason: 'Prevent silt clogging in drippers' },
  ],
  'garden-design': [
    { label: 'Modular Vertical Wall Pocket Planter Grid', category: 'PART', amount: 680, reason: 'Additional wall greenery panels' },
    { label: 'Lightweight Soil-less Potting Medium (10 kg)', category: 'PART', amount: 350, reason: 'Balcony weight-safe potting mix' },
    { label: 'Decorative White River Pebbles (5 kg)', category: 'PART', amount: 260, reason: 'Top-dressing mulch & drainage border' },
    { label: 'UV Balcony Shade Net & Hook Fixing', category: 'LABOUR', amount: 380, reason: 'Protect delicate afternoon-sun plants' },
  ],
  'outdoor-lighting': [
    { label: 'IP65 Waterproof Garden LED Spike Light', category: 'PART', amount: 580, reason: 'Extra tree/pathway accent uplight' },
    { label: 'Weatherproof Resin-Gel Cable Splice Kit', category: 'PART', amount: 260, reason: 'Moisture-proof underground joint' },
    { label: 'Dusk-to-Dawn Auto Photocell Timer Sensor', category: 'PART', amount: 420, reason: 'Automatic sunset/sunrise light switch' },
    { label: 'Armored Outdoor Garden Cable Run (10m)', category: 'PART', amount: 380, reason: 'Extended lawn lighting circuit' },
  ],

  // Relocation & Packers
  'full-home-shifting': [
    { label: 'Heavy-Duty 5-Ply Cartons Bundle (x5)', category: 'PART', amount: 550, reason: 'Additional crockery & wardrobe boxes' },
    { label: 'Bubble Wrap & Stretch Film Roll Pack', category: 'PART', amount: 420, reason: 'Extra glass & TV cushioning wrap' },
    { label: 'Foam Corner Guards & Mattress Cover', category: 'PART', amount: 360, reason: 'Scratch & dust protection in transit' },
    { label: 'Appliance Unmount / Heavy Stair Carry', category: 'LABOUR', amount: 600, reason: 'AC/TV unmount or upper-floor manual lift' },
  ],
  'single-item-transport': [
    { label: 'Quilted Moving Blanket & Edge Guards', category: 'PART', amount: 280, reason: 'Protect heavy appliance/sofa finish' },
    { label: 'Ratchet Tie-Down Straps & Dolly Handling', category: 'LABOUR', amount: 260, reason: 'Secure upright load stabilization' },
    { label: 'Narrow Staircase Rope / Harness Hoist', category: 'LABOUR', amount: 450, reason: 'Tight hallway/balcony manoeuvring' },
    { label: 'Extra Loading Crew Helper Support', category: 'LABOUR', amount: 400, reason: 'Safe 2–3 person heavy lift' },
  ],
  'storage-vault': [
    { label: 'Silica Desiccant & Cedar Pest Shield Pack', category: 'PART', amount: 240, reason: 'Long-term humidity & moth protection' },
    { label: 'Tamper-Proof Barcode Crate Seal Lock', category: 'PART', amount: 180, reason: 'Serialized locker security seal' },
    { label: 'Raised Moisture Pallet & Shrink Wrap', category: 'PART', amount: 380, reason: 'Off-floor palletized dust sealing' },
    { label: 'Itemized Photo Inventory Catalog PDF', category: 'OTHER', amount: 220, reason: 'Digital visual manifest before lock' },
  ],
  'office-shifting': [
    { label: 'Anti-Static Monitor & Server Bubble Sleeves', category: 'PART', amount: 480, reason: 'ESD-safe protection for IT assets' },
    { label: 'Colour-Coded Desk & LAN Cable Tag Kit', category: 'PART', amount: 240, reason: 'Organized workstation re-plugging' },
    { label: 'Archive Legal File Cartons (Set of 5)', category: 'PART', amount: 520, reason: 'Extra office cabinet document boxes' },
    { label: 'After-Hours / Weekend Dock Access Labour', category: 'LABOUR', amount: 750, reason: 'Off-peak commercial elevator window' },
  ],
  'packing-supplies': [
    { label: 'Extra 5-Ply Heavy Cartons Bundle (x10)', category: 'PART', amount: 850, reason: 'Additional packing box requirement' },
    { label: 'BOPP Packing Tape & Handheld Dispenser (x6)', category: 'PART', amount: 340, reason: 'Extra sealing tape & cutter gun' },
    { label: 'EPE Foam Sheet & Corrugated Roll (15m)', category: 'PART', amount: 480, reason: 'Furniture leg & fragile wrap' },
    { label: 'Fragile Labels & Permanent Inventory Markers', category: 'PART', amount: 140, reason: 'Room-wise box labeling kit' },
  ],
  'vehicle-transit': [
    { label: 'Wheel Chock & Soft Nylon Handlebar Straps', category: 'PART', amount: 380, reason: 'Zero-rub carrier tie-down set' },
    { label: 'Full-Body Foam & Bubble Scratch Wrap', category: 'PART', amount: 450, reason: 'Paint/fairing chip protection' },
    { label: 'Waterproof Tarpaulin Transit Cover', category: 'PART', amount: 350, reason: 'Open-highway dust & rain cover' },
    { label: 'Feeder Hub Pickup / Doorstep Drop Extension', category: 'LABOUR', amount: 550, reason: 'Home-to-highway carrier transfer' },
  ],

  // Health & Wellness
  'doctor-visit': [
    { label: 'Sterile Injection & IV Cannula Kit', category: 'PART', amount: 320, reason: 'On-spot prescribed medication admin' },
    { label: 'Portable ECG / Nebulizer Session Add-on', category: 'OTHER', amount: 450, reason: 'Bedside respiratory or cardiac check' },
    { label: 'Sterile Wound Dressing & Antiseptic Pack', category: 'PART', amount: 260, reason: 'Minor dressing / suture care' },
    { label: 'Extended Clinical Review & Charting (+20m)', category: 'LABOUR', amount: 350, reason: 'Second family member quick vitals check' },
  ],
  physio: [
    { label: 'Kinesiology Sports Support Tape Roll', category: 'PART', amount: 280, reason: 'Joint offloading & muscle taping' },
    { label: 'Self-Adhesive TENS / IFT Electrodes Pair', category: 'PART', amount: 240, reason: 'Fresh hygienic electrotherapy pads' },
    { label: 'Progressive Resistance Theraband Loop', category: 'PART', amount: 320, reason: 'Take-home daily rehab band' },
    { label: 'Extended Joint Mobilization (+20 Min)', category: 'LABOUR', amount: 350, reason: 'Extra manual therapy session' },
  ],
  'lab-diagnostics': [
    { label: 'Additional Vacutainer & Sterile Butterfly Kit', category: 'PART', amount: 120, reason: 'Extra blood panel tube / paediatric needle' },
    { label: 'Thyroid / Lipid Profile Add-on Test', category: 'OTHER', amount: 480, reason: 'Patient requested extra screening' },
    { label: 'Vitamin D3 / B12 Wellness Marker Add-on', category: 'OTHER', amount: 650, reason: 'Additional deficiency check' },
    { label: 'Priority Same-Day Express Lab Report', category: 'OTHER', amount: 200, reason: 'Fast-track sample courier' },
  ],
  'nurse-home-care': [
    { label: 'Sterile Dressing, Cotton & Betadine Kit', category: 'PART', amount: 260, reason: 'Post-op aseptic wound care' },
    { label: 'Foley Catheter / Ryles Tube Hygiene Pack', category: 'PART', amount: 380, reason: 'Scheduled tube care consumables' },
    { label: '24-Hour Vitals (BP/SpO2/Sugar) Charting', category: 'OTHER', amount: 220, reason: 'Continuous doctor-ready tracking log' },
    { label: 'Extended Bedside Nursing Shift (+2 Hrs)', category: 'LABOUR', amount: 500, reason: 'Additional recovery care hours' },
  ],
  'mental-wellbeing': [
    { label: 'Printed CBT Thought-Record Workbook', category: 'PART', amount: 220, reason: 'Structured daily anxiety/habit exercises' },
    { label: 'Guided Audio Mindfulness & Sleep Pack', category: 'OTHER', amount: 250, reason: 'Take-home relaxation audio toolkit' },
    { label: 'Extended Counseling Session (+30 Min)', category: 'LABOUR', amount: 450, reason: 'Additional uninterrupted therapy time' },
    { label: 'Family Caregiver Alignment Summary', category: 'OTHER', amount: 350, reason: 'Brief closing family support session' },
  ],
  'fitness-trainer': [
    { label: 'Loop Fabric Resistance Bands (Set of 3)', category: 'PART', amount: 450, reason: 'Progressive home strength gear' },
    { label: 'Body Composition & Posture Assessment PDF', category: 'OTHER', amount: 280, reason: 'Baseline flexibility & BMI tracking' },
    { label: 'Custom Weekly Workout & Macro Split PDF', category: 'OTHER', amount: 350, reason: 'Solo training day schedule' },
    { label: 'Extended Mobility Cool-Down (+30 Min)', category: 'LABOUR', amount: 300, reason: 'Extra guided stretch & core work' },
  ],
  'video-consult': [
    { label: 'Extended Doctor Consultation (+15 Min)', category: 'LABOUR', amount: 250, reason: 'Detailed medical history discussion' },
    { label: 'Digital Care Plan & Lab Review PDF', category: 'OTHER', amount: 180, reason: 'Annotated report summary for patient' },
    { label: '48-Hour Follow-Up Check-In Slot', category: 'OTHER', amount: 200, reason: 'Quick symptom progression review' },
  ],
  'pharmacy-delivery': [
    { label: 'Cold-Chain Insulated Gel Ice Pack', category: 'PART', amount: 120, reason: 'Keep insulin/vaccines at 2–8°C' },
    { label: 'Extra Pharmacy Store Stop for Unavailable Med', category: 'LABOUR', amount: 150, reason: 'Second chemist pickup run' },
    { label: 'Priority 30-Min Emergency Dispatch Fee', category: 'OTHER', amount: 140, reason: 'Urgent night/express medicine run' },
  ],

  // Kids & Elderly Care
  babysitting: [
    { label: 'Baby-Safe Wipes & Disposable Changing Mat', category: 'PART', amount: 180, reason: 'Fresh hygiene consumables' },
    { label: 'Age-Safe Wooden Puzzle & Storybook Kit', category: 'PART', amount: 260, reason: 'Screen-free creative engagement' },
    { label: 'Bottle Sterilization & Meal Prep Support', category: 'LABOUR', amount: 220, reason: 'Additional infant feeding care' },
    { label: 'Extended Babysitting Shift (+1 Hour)', category: 'LABOUR', amount: 300, reason: 'Late return childcare extension' },
  ],
  'special-needs-care': [
    { label: 'Sensory Calm Tool & Mobility Support Kit', category: 'PART', amount: 280, reason: 'Assisted comfort & tactile engagement' },
    { label: 'Hygiene & Bedside Linen Change Pack', category: 'PART', amount: 240, reason: 'Extra sanitization supplies' },
    { label: 'Visual Routine & Medication Cue Cards', category: 'PART', amount: 180, reason: 'Structured daily comfort aids' },
    { label: 'Extended Specialist Caregiver Shift (+2 Hrs)', category: 'LABOUR', amount: 550, reason: 'Additional assisted care hours' },
  ],
  'newborn-nanny': [
    { label: 'Organic Baby Massage Oil & Cotton Swaddle', category: 'PART', amount: 320, reason: 'Gentle newborn skin & warmth care' },
    { label: 'Sterile Feeding Prep & Burp Hygiene Cloths', category: 'PART', amount: 220, reason: 'Extra clean infant linen' },
    { label: 'Postnatal Mother Recovery Broth/Tea Prep', category: 'LABOUR', amount: 280, reason: 'Maternal comfort support' },
    { label: 'Overnight Night-Watch Shift (+2 Hours)', category: 'LABOUR', amount: 500, reason: 'Extended newborn sleep supervision' },
  ],
  'seniors-activity-companion': [
    { label: 'Large-Print Chess / Memory Game & Books', category: 'PART', amount: 240, reason: 'Cognitive stimulation games' },
    { label: 'Supervised Park Walk Escort (+30 Min)', category: 'LABOUR', amount: 220, reason: 'Extended safe outdoor walk' },
    { label: 'Daily Hydration & BP Log Sheet Setup', category: 'OTHER', amount: 150, reason: 'Structured wellness reminder log' },
    { label: 'Video Call & Smartphone Help for Family', category: 'LABOUR', amount: 200, reason: 'Connect with children/relatives cleanly' },
  ],

  // Pet Services
  'pet-grooming': [
    { label: 'Medicated Anti-Tick & Coat Shampoo', category: 'PART', amount: 320, reason: 'Tick/flea relief & sensitive skin' },
    { label: 'Ear Canal Cleanser & Nail Tip Smoothing', category: 'PART', amount: 220, reason: 'Hygienic ear & paw care' },
    { label: 'Paw Balm & Undercoat De-Shedding Brush', category: 'PART', amount: 280, reason: 'Dry paw pad & seasonal fur shed' },
    { label: 'Heavy Coat Matting Detangle (+30 Min)', category: 'LABOUR', amount: 350, reason: 'Careful knot removal on long coat' },
  ],
  'vet-visit': [
    { label: 'Annual Booster Vaccine Vial (Rabies/DHPPi)', category: 'PART', amount: 650, reason: 'Scheduled immunization shot' },
    { label: 'Deworming Tablet & Spot-On Tick Pipette', category: 'PART', amount: 420, reason: 'Parasite prevention dose' },
    { label: 'Ear / Skin Swab Microscopy Check', category: 'OTHER', amount: 380, reason: 'Targeted skin/ear infection check' },
    { label: 'Sterile Bandage & Pet-Safe Antiseptic Spray', category: 'PART', amount: 240, reason: 'Minor paw or scrape dressing' },
  ],
  'pet-walking': [
    { label: 'No-Pull Reflective Leash / Harness Check', category: 'PART', amount: 320, reason: 'Safer outdoor pulling control' },
    { label: 'Paw Wipe Sanitization & Portable Hydration', category: 'PART', amount: 140, reason: 'Clean muddy paws post-walk' },
    { label: 'Focused Leash-Manners Obedience Drill (+20m)', category: 'LABOUR', amount: 260, reason: 'Extra heel/sit discipline' },
    { label: 'Second Household Dog Co-Walk Add-on', category: 'LABOUR', amount: 250, reason: 'Walk two pets together' },
  ],
  'pet-sitting': [
    { label: 'Extra Fresh Meal Prep & Litter Tray Refresh', category: 'LABOUR', amount: 220, reason: 'Additional feeding & litter hygiene' },
    { label: 'Evening Fetch Play & Coat Brush (+30 Min)', category: 'LABOUR', amount: 260, reason: 'Extra active exercise attention' },
    { label: 'Scheduled Pet Meds / Drops Administration', category: 'OTHER', amount: 180, reason: 'Timely oral/ear drop dosing' },
    { label: 'Late-Night Extended Stay Coverage (+2 Hrs)', category: 'LABOUR', amount: 400, reason: 'Additional pet companionship' },
  ],
  'aquarium-cleaning': [
    { label: 'Activated Carbon & Ceramic Bio-Filter Media', category: 'PART', amount: 340, reason: 'Saturated biological filter media' },
    { label: 'Anti-Chlorine & Beneficial Bacteria Drops', category: 'PART', amount: 240, reason: 'Safe tap water conditioning' },
    { label: 'Algae Scraper Pad & Siphon Gravel Hose', category: 'PART', amount: 280, reason: 'Heavy glass algae & substrate clean' },
    { label: 'Filter Impeller Descale & Aquatic Plant Trim', category: 'LABOUR', amount: 300, reason: 'Slow filter pump restoration' },
  ],

  // Food & Kitchen
  'home-chef': [
    { label: 'Artisanal Cold-Pressed Oil & Spice Pack', category: 'PART', amount: 320, reason: 'Specialty gourmet recipe ingredients' },
    { label: 'Extra 3-Course Dessert / Starter Prep', category: 'LABOUR', amount: 450, reason: 'Additional party course' },
    { label: 'Table Plating & Kitchen Counter Reset', category: 'LABOUR', amount: 300, reason: 'Post-service dining clean' },
    { label: 'Extended Chef Service Hour (+1 Hr)', category: 'LABOUR', amount: 400, reason: 'Additional live cooking time' },
  ],
  'tiffin-subscription': [
    { label: 'Extra Grilled Protein / Salad Bowl Add-on', category: 'PART', amount: 180, reason: 'High-protein meal customization' },
    { label: 'Leak-Proof Microwavable Bento Pack Upgrade', category: 'PART', amount: 220, reason: 'Spill-free office tiffin boxes' },
    { label: 'Zero-Oil / Jain Diet Customization Prep', category: 'OTHER', amount: 160, reason: 'Dedicated separate cooking batch' },
    { label: 'Weekend Special Festive Thali Upgrade', category: 'OTHER', amount: 250, reason: 'Special sweet + farsan add-on' },
  ],
  'custom-cake': [
    { label: 'Edible Gold Leaf & Fondant Topper Figurines', category: 'PART', amount: 480, reason: 'Custom sculpted cake decoration' },
    { label: 'Fresh Berry / Belgian Chocolate Filling Upgrade', category: 'PART', amount: 420, reason: 'Premium sponge & ganache layer' },
    { label: 'Acrylic Custom Name Topper & Sparkle Candles', category: 'PART', amount: 240, reason: 'Personalized celebration topper' },
    { label: 'Chilled Gel Box & Tier Structural Dowels', category: 'PART', amount: 280, reason: 'Multi-tier safe transport stabilization' },
  ],
  'banquet-catering': [
    { label: 'Live Tandoor / Pasta Counter Station', category: 'OTHER', amount: 1200, reason: 'Hot made-to-order live counter' },
    { label: 'Chafing Dish Fuel & Warmer Setup Pack', category: 'PART', amount: 380, reason: 'Keep buffet hot for longer event' },
    { label: 'Additional Banquet Server (+1 Steward)', category: 'LABOUR', amount: 650, reason: 'Faster guest table service' },
    { label: 'Compostable Areca-Leaf Tableware (25 Guests)', category: 'PART', amount: 450, reason: 'Eco-friendly disposable plates & forks' },
  ],
  'dietician-plan': [
    { label: 'Custom 7-Day Macro & Recipe Grocery PDF', category: 'OTHER', amount: 300, reason: 'Ready supermarket shopping list' },
    { label: 'Kitchen Pantry Swap & Food Label Audit', category: 'LABOUR', amount: 400, reason: 'Evaluate existing home oils/snacks' },
    { label: 'Gut-Health & Micronutrient Meal Sheet', category: 'OTHER', amount: 280, reason: 'Targeted immunity & recovery foods' },
    { label: '14-Day WhatsApp Chart Check-In & Tweak', category: 'LABOUR', amount: 350, reason: 'Follow-up calorie adjustment' },
  ],

  // Travel & Commute
  'airport-transfer': [
    { label: 'Airport Arrival Express Parking & Toll', category: 'OTHER', amount: 240, reason: 'Actual terminal parking & highway toll' },
    { label: 'Flight Delay Waiting Extension (+30 Min)', category: 'LABOUR', amount: 200, reason: 'Extra driver wait beyond grace period' },
    { label: 'Bottled Water, Tissues & Sanitizing Pack', category: 'PART', amount: 100, reason: 'In-cabin travel refreshment kit' },
    { label: 'Rooftop Extra Luggage Strap & Rack Fix', category: 'PART', amount: 250, reason: 'Oversized international bags load' },
  ],
  'outstation-chauffeur': [
    { label: 'State Border Permit & Fastag Toll Buffer', category: 'OTHER', amount: 450, reason: 'Interstate tax & highway tolls' },
    { label: 'Driver Overnight Stay & Meal Allowance', category: 'OTHER', amount: 500, reason: 'Standard outstation night halt' },
    { label: 'Extra Hill-Route Driving Extension (+2 Hrs)', category: 'LABOUR', amount: 450, reason: 'Schedule extension on return leg' },
    { label: 'Roof Carrier Waterproof Tie-Down Pack', category: 'PART', amount: 220, reason: 'Secure extra outstation luggage' },
  ],
  'luxury-cab': [
    { label: 'Executive Cabin Water, Mints & Wi-Fi Pack', category: 'PART', amount: 180, reason: 'Corporate hospitality cabin add-on' },
    { label: 'Hourly Chauffeur Standby Extension (+1 Hr)', category: 'LABOUR', amount: 450, reason: 'Meeting overrun waiting time' },
    { label: 'Airport Meet-and-Greet Placard Parking', category: 'OTHER', amount: 280, reason: 'Arrival gate VIP pickup support' },
    { label: 'Multi-Stop Corporate City Route Add-on', category: 'LABOUR', amount: 350, reason: 'Additional office drop stop' },
  ],
  'weekend-getaway-driver': [
    { label: 'Highway Toll & Weekend State Tax Buffer', category: 'OTHER', amount: 400, reason: 'Actual highway & border transit fees' },
    { label: 'Driver Outstation Overnight Bata', category: 'OTHER', amount: 450, reason: 'Night stay allowance' },
    { label: 'Extra Sightseeing Detour (+50 km)', category: 'LABOUR', amount: 550, reason: 'Unscheduled viewpoint or temple stop' },
    { label: 'Road-Trip First-Aid & Ice Cooler Pack', category: 'PART', amount: 240, reason: 'Travel comfort safety kit' },
  ],

  // Society Management
  'rwa-bulk-clean': [
    { label: 'Industrial Floor Scrubber Chemical (5L)', category: 'PART', amount: 480, reason: 'Lobby granite & stilt oil-stain wash' },
    { label: 'High-Pressure Stilt & Staircase Jet Wash', category: 'LABOUR', amount: 650, reason: 'Parking ramp & basement deep wash' },
    { label: 'Community Bin Disinfectant & Deodorizer', category: 'PART', amount: 320, reason: 'Chute & dustbin area sanitization' },
    { label: 'Extra Society Wing / Basement Block Sweep', category: 'LABOUR', amount: 550, reason: 'Additional tower lobby coverage' },
  ],
  'society-security': [
    { label: 'Reflective Guard Vest, Whistle & Torch Kit', category: 'PART', amount: 350, reason: 'Night patrol high-visibility gear' },
    { label: 'Visitor Gate Logbook & Lanyard Passes (x10)', category: 'PART', amount: 280, reason: 'Backup manual entry register & badges' },
    { label: 'Extra Gate Relief Guard Shift (+4 Hrs)', category: 'LABOUR', amount: 650, reason: 'Peak visitor / event gate coverage' },
    { label: 'Boom Barrier Emergency Override Lock Key', category: 'PART', amount: 220, reason: 'Power-failure manual gate key' },
  ],
  'rwa-pest-spray': [
    { label: 'Thermal Fogging Pyrethrin Solution (1L)', category: 'PART', amount: 550, reason: 'Additional evening mosquito fogging tank' },
    { label: 'Basement Drain Larvicide Granules (2 kg)', category: 'PART', amount: 380, reason: 'Stop mosquito breeding in storm drains' },
    { label: 'Exterior Perimeter Rodent Bait Boxes (x4)', category: 'PART', amount: 480, reason: 'Boundary wall & garbage room control' },
    { label: 'Clubhouse & Garden Extra Fogging Round', category: 'LABOUR', amount: 450, reason: 'Additional landscaped lawn area' },
  ],
  'cctv-gate-sync': [
    { label: 'UHF RFID Windshield / Keyfob Tags (Pack of 10)', category: 'PART', amount: 750, reason: 'Extra resident vehicle boom-barrier tags' },
    { label: 'Boom Barrier Loop Sensor Coil Tuning', category: 'LABOUR', amount: 450, reason: 'Mis-triggering vehicle induction loop' },
    { label: '12V Gate Controller Relay & Surge Guard', category: 'PART', amount: 520, reason: 'Damaged access relay module' },
    { label: 'CAT6 / Power Cable Conduit Repair (10m)', category: 'PART', amount: 360, reason: 'Chewed or snapped gate-post wiring' },
  ],
};

// Map EVERY catalog service slug (110 catalog + 4 hub) explicitly to its exact preset group
const SERVICE_SLUG_PRESETS = {
  // Home Repairs (11)
  'ac-repair': PRESET_GROUPS['ac-repair'],
  'electrician-visit': PRESET_GROUPS.electrical,
  'electrical-safety': PRESET_GROUPS.electrical,
  'plumbing-fix': PRESET_GROUPS['plumbing-fix'],
  'carpenter-visit': PRESET_GROUPS['carpenter-visit'],
  'painter-pro': PRESET_GROUPS['painter-pro'],
  'geyser-repair': PRESET_GROUPS['geyser-repair'],
  'locksmith-pro': PRESET_GROUPS['locksmith-pro'],
  'appliance-install': PRESET_GROUPS['appliance-install'],
  'chimney-service': PRESET_GROUPS['chimney-service'],
  'water-purifier': PRESET_GROUPS['water-purifier'],

  // Vehicle Services (8)
  'car-wash': PRESET_GROUPS['car-wash'],
  'bike-repair': PRESET_GROUPS['bike-repair'],
  'battery-jumpstart': PRESET_GROUPS['battery-jumpstart'],
  'dent-paint': PRESET_GROUPS['dent-paint'],
  'car-detailing': PRESET_GROUPS['car-detailing'],
  'bike-puncture': PRESET_GROUPS['bike-puncture'],
  'windshield-repair': PRESET_GROUPS['windshield-repair'],
  'engine-coolant': PRESET_GROUPS['engine-coolant'],

  // Cleaning & Hygiene (7)
  'deep-clean': PRESET_GROUPS['deep-clean'],
  'sofa-cleaning': PRESET_GROUPS['sofa-cleaning'],
  'pest-control': PRESET_GROUPS['pest-control'],
  'water-tank-clean': PRESET_GROUPS['water-tank-clean'],
  'bathroom-deep-clean': PRESET_GROUPS['bathroom-deep-clean'],
  'kitchen-deep-clean': PRESET_GROUPS['kitchen-deep-clean'],
  'fridge-cleaning': PRESET_GROUPS['fridge-cleaning'],

  // Events & Celebrations (6)
  'birthday-decor': PRESET_GROUPS['birthday-decor'],
  'catering-service': PRESET_GROUPS['catering-service'],
  'dj-setup': PRESET_GROUPS['dj-setup'],
  'photographer-pro': PRESET_GROUPS['photographer-pro'],
  'stage-lighting': PRESET_GROUPS['stage-lighting'],
  'anchor-emcee': PRESET_GROUPS['anchor-emcee'],

  // Home IT & Tech Support (7)
  'wifi-setup': PRESET_GROUPS['wifi-setup'],
  'cctv-setup': PRESET_GROUPS['cctv-setup'],
  'smart-doorbell': PRESET_GROUPS['smart-doorbell'],
  'smart-tv-setup': PRESET_GROUPS['smart-tv-setup'],
  'pc-tuneup': PRESET_GROUPS['pc-tuneup'],
  'printer-install': PRESET_GROUPS['printer-install'],
  'home-theater-sync': PRESET_GROUPS['home-theater-sync'],

  // Care & Family (5)
  'elder-care': PRESET_GROUPS['elder-care'],
  'beauty-home': PRESET_GROUPS['beauty-home'],
  'makeup-artist': PRESET_GROUPS['makeup-artist'],
  'yoga-instructor': PRESET_GROUPS['yoga-instructor'],
  'cook-for-day': PRESET_GROUPS['cook-for-day'],

  // Utility & Daily Services (5)
  'driver-demand': PRESET_GROUPS['driver-demand'],
  'packers-helper': PRESET_GROUPS['packers-helper'],
  'errand-boy': PRESET_GROUPS['errand-boy'],
  'laundry-pickup': PRESET_GROUPS['laundry-pickup'],
  'ironing-help': PRESET_GROUPS['ironing-help'],

  // Learning & Support (5)
  'home-tuition': PRESET_GROUPS['home-tuition'],
  'seniors-computer': PRESET_GROUPS['seniors-computer'],
  'spoken-english': PRESET_GROUPS['spoken-english'],
  'coding-tutor': PRESET_GROUPS['coding-tutor'],
  'resume-writing': PRESET_GROUPS['resume-writing'],

  // Property Services (5)
  'tenant-ready': PRESET_GROUPS['tenant-ready'],
  'rental-inspection': PRESET_GROUPS['rental-inspection'],
  'pest-pre-purchase': PRESET_GROUPS['pest-pre-purchase'],
  'house-appraisal': PRESET_GROUPS['house-appraisal'],
  'key-management': PRESET_GROUPS['key-management'],

  // Festive & Seasonal (5)
  waterproofing: PRESET_GROUPS.waterproofing,
  'diwali-prep': PRESET_GROUPS['diwali-prep'],
  'air-purifier-service': PRESET_GROUPS['air-purifier-service'],
  'christmas-tree-decor': PRESET_GROUPS['christmas-tree-decor'],
  'holi-color-clean': PRESET_GROUPS['holi-color-clean'],

  // Furniture & Decor (7)
  'furniture-assembly': PRESET_GROUPS['furniture-assembly'],
  'furniture-polish': PRESET_GROUPS['furniture-polish'],
  'interior-design': PRESET_GROUPS['interior-design'],
  'wallpaper-install': PRESET_GROUPS['wallpaper-install'],
  'sofa-upholstery': PRESET_GROUPS['sofa-upholstery'],
  'curtain-installation': PRESET_GROUPS['curtain-installation'],
  'modular-kitchen-fix': PRESET_GROUPS['modular-kitchen-fix'],

  // Garden & Outdoor (6)
  'plant-care': PRESET_GROUPS['plant-care'],
  'lawn-mowing': PRESET_GROUPS['lawn-mowing'],
  'welding-gate-fix': PRESET_GROUPS['welding-gate-fix'],
  'drip-irrigation': PRESET_GROUPS['drip-irrigation'],
  'garden-design': PRESET_GROUPS['garden-design'],
  'outdoor-lighting': PRESET_GROUPS['outdoor-lighting'],

  // Relocation & Packers (6)
  'full-home-shifting': PRESET_GROUPS['full-home-shifting'],
  'single-item-transport': PRESET_GROUPS['single-item-transport'],
  'storage-vault': PRESET_GROUPS['storage-vault'],
  'office-shifting': PRESET_GROUPS['office-shifting'],
  'packing-supplies': PRESET_GROUPS['packing-supplies'],
  'vehicle-transit': PRESET_GROUPS['vehicle-transit'],

  // Health & Wellness (9)
  'doctor-visit': PRESET_GROUPS['doctor-visit'],
  physiotherapy: PRESET_GROUPS.physio,
  'health-session': PRESET_GROUPS.physio,
  'lab-diagnostics': PRESET_GROUPS['lab-diagnostics'],
  'nurse-home-care': PRESET_GROUPS['nurse-home-care'],
  'mental-wellbeing': PRESET_GROUPS['mental-wellbeing'],
  'fitness-trainer': PRESET_GROUPS['fitness-trainer'],
  'video-consult': PRESET_GROUPS['video-consult'],
  'pharmacy-delivery': PRESET_GROUPS['pharmacy-delivery'],

  // Kids & Elderly Care (4)
  babysitting: PRESET_GROUPS.babysitting,
  'special-needs-care': PRESET_GROUPS['special-needs-care'],
  'newborn-nanny': PRESET_GROUPS['newborn-nanny'],
  'seniors-activity-companion': PRESET_GROUPS['seniors-activity-companion'],

  // Pet Services (5)
  'pet-grooming': PRESET_GROUPS['pet-grooming'],
  'vet-visit': PRESET_GROUPS['vet-visit'],
  'pet-walking': PRESET_GROUPS['pet-walking'],
  'pet-sitting': PRESET_GROUPS['pet-sitting'],
  'aquarium-cleaning': PRESET_GROUPS['aquarium-cleaning'],

  // Food & Kitchen (5)
  'home-chef': PRESET_GROUPS['home-chef'],
  'tiffin-subscription': PRESET_GROUPS['tiffin-subscription'],
  'custom-cake': PRESET_GROUPS['custom-cake'],
  'banquet-catering': PRESET_GROUPS['banquet-catering'],
  'dietician-plan': PRESET_GROUPS['dietician-plan'],

  // Travel & Commute (4)
  'airport-transfer': PRESET_GROUPS['airport-transfer'],
  'outstation-chauffeur': PRESET_GROUPS['outstation-chauffeur'],
  'luxury-cab': PRESET_GROUPS['luxury-cab'],
  'weekend-getaway-driver': PRESET_GROUPS['weekend-getaway-driver'],

  // Society Management (4)
  'rwa-bulk-clean': PRESET_GROUPS['rwa-bulk-clean'],
  'society-security': PRESET_GROUPS['society-security'],
  'rwa-pest-spray': PRESET_GROUPS['rwa-pest-spray'],
  'cctv-gate-sync': PRESET_GROUPS['cctv-gate-sync'],
};

const CATEGORY_PRESETS = {
  'home-repairs': PRESET_GROUPS.electrical.slice(0, 3),
  'vehicle-services': PRESET_GROUPS['bike-repair'].slice(0, 3),
  'cleaning-hygiene': PRESET_GROUPS['deep-clean'].slice(0, 3),
  'events-hub': PRESET_GROUPS['birthday-decor'].slice(0, 3),
  'home-it-smart-devices': PRESET_GROUPS['wifi-setup'].slice(0, 3),
  'care-family': PRESET_GROUPS['elder-care'].slice(0, 3),
  'utility-daily': PRESET_GROUPS['errand-boy'].slice(0, 3),
  'learning-support': PRESET_GROUPS['home-tuition'].slice(0, 3),
  'property-services': PRESET_GROUPS['rental-inspection'].slice(0, 3),
  'festive-seasonal': PRESET_GROUPS['diwali-prep'].slice(0, 3),
  'furniture-decor': PRESET_GROUPS['furniture-assembly'].slice(0, 3),
  'garden-outdoor': PRESET_GROUPS['plant-care'].slice(0, 3),
  'packers-movers': PRESET_GROUPS['full-home-shifting'].slice(0, 3),
  'health-wellness': PRESET_GROUPS['doctor-visit'].slice(0, 3),
  'kids-elderly': PRESET_GROUPS.babysitting.slice(0, 3),
  'pet-services': PRESET_GROUPS['pet-grooming'].slice(0, 3),
  'food-kitchen': PRESET_GROUPS['home-chef'].slice(0, 3),
  'travel-commute': PRESET_GROUPS['airport-transfer'].slice(0, 3),
  'society-management': PRESET_GROUPS['rwa-bulk-clean'].slice(0, 3),
};

const DEFAULT_FALLBACK_PRESETS = [
  { label: 'Additional Scope Labour / Time', category: 'LABOUR', amount: 300, reason: 'Additional work beyond base checklist' },
  { label: 'Required Material / Kit Add-on', category: 'PART', amount: 250, reason: 'Extra service material required on site' },
  { label: 'Consumables & Hygiene Pack', category: 'OTHER', amount: 150, reason: 'Extra consumables required' },
];

/**
 * Returns ONLY exact service-matched parts/work options (strict slug lookup first,
 * then exact category slug fallback; never loose substring matching).
 */
export function getQuotationPresetsForJob(job) {
  const serviceSlug = String(job?.service?.slug || job?.service?.serviceId || '')
    .trim()
    .toLowerCase();

  if (serviceSlug && SERVICE_SLUG_PRESETS[serviceSlug]) {
    return SERVICE_SLUG_PRESETS[serviceSlug];
  }

  const catSlug = String(job?.category?.slug || '').trim().toLowerCase();
  if (catSlug && CATEGORY_PRESETS[catSlug]) {
    return CATEGORY_PRESETS[catSlug];
  }

  return DEFAULT_FALLBACK_PRESETS;
}
