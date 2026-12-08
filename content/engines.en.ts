export interface EngineReference {
  name: string;
  makes: string[];
  match: RegExp;
  summary: string[];
  facts: [label: string, value: string][];
  outputs: [version: string, rating: string][];
  applications: string[];
  notes: string[];
  variants?: Record<string, string>;
  sources: { label: string; url: string }[];
}

const BMW = ["BMW"];
const MB = ["Mercedes-Benz", "Mercedes-AMG"];

export const ENGINE_REFERENCE: EngineReference[] = [
  {
    name: "BMW B58",
    makes: BMW,
    match: /^B58/i,
    summary: [
      "The B58 is BMW's 3.0-litre turbocharged inline-six, introduced in 2015 to replace the N55. It belongs to BMW's modular engine family: the same 500 cm³ cylinder is used in the three-cylinder B38 and the four-cylinder B48.",
      "It has a closed-deck aluminium block, a single twin-scroll turbocharger, direct injection and BMW's Valvetronic variable valve lift. The charge-air cooler is water-cooled and built into the intake manifold, which keeps the intake path short.",
      "BMW revised the engine in 2018–2019 (often called B58TU) with a new cylinder head, 350 bar injection and changed cooling. First-generation and updated parts are not freely interchangeable.",
    ],
    facts: [
      ["Layout", "Inline six, turbocharged petrol"],
      ["Displacement", "2,998 cm³"],
      ["Bore × stroke", "82.0 × 94.6 mm"],
      ["Compression ratio", "11.0 : 1 (first generation)"],
      ["Block", "Aluminium, closed deck"],
      ["Cylinder head", "Aluminium, two overhead camshafts, 4 valves per cylinder"],
      ["Valve control", "Valvetronic variable intake valve lift, double VANOS"],
      ["Induction", "One twin-scroll turbocharger, water-cooled charge-air cooler in the intake manifold"],
      ["Fuel system", "Direct injection: 200 bar, 350 bar on the updated engine"],
      ["Timing drive", "Chain, at the gearbox end of the engine"],
      ["Firing order", "1-5-3-6-2-4"],
      ["Built", "From 2015"],
    ],
    outputs: [
      ["340i, 440i, 740i (first generation)", "240 kW (326 PS), 450 Nm"],
      ["M140i, M240i, 540i, X3/X4 M40i (first generation)", "250–265 kW (340–360 PS), 450–500 Nm"],
      ["M340i, M440i, Z4 M40i, X5/X6/X7 40i (updated engine)", "250–285 kW (340–387 PS), 450–500 Nm"],
      ["Toyota GR Supra 3.0 (2019 launch)", "250 kW (340 PS), 500 Nm"],
    ],
    applications: [
      "BMW 1 Series M140i (F20/F21), 2 Series M240i (F22/F23)",
      "BMW 3 Series 340i (F30/F31/F34), M340i (G20/G21)",
      "BMW 4 Series 440i (F32/F33/F36), M440i (G22/G23/G26)",
      "BMW 5 Series 540i (G30/G31), 7 Series 740i (G11/G12), 8 Series 840i (G14/G15/G16)",
      "BMW X3 M40i (G01), X4 M40i (G02), X5 xDrive40i (G05), X6 xDrive40i (G06), X7 xDrive40i (G07)",
      "BMW Z4 M40i (G29)",
      "Toyota GR Supra 3.0 (A90), Morgan Plus Six, Ineos Grenadier",
    ],
    notes: [
      "The engine control unit is coded to the car it came from. A replacement engine is matched to your car's DME/ECU by a BMW-capable workshop.",
      "First-generation (2015–2018) and updated (2018 on) B58 differ in cylinder head, injection and cooling parts: tell us your VIN and we confirm the right generation.",
      "Mounted lengthways in rear- and all-wheel-drive BMWs; the timing chain sits at the rear, so chain work is an engine-out job.",
    ],
    variants: {
      B58B30A:
        "Parts catalogues tie B58B30A to the first-generation engine, rated 240 kW / 450 Nm in the 340i (F30) and 440i (F32) from 2015. Some list it for higher-output versions too, so we confirm the exact version against the part number on the block.",
      B58B30B:
        "Enthusiast guides tie B58B30B to a higher-output version, around 265 kW / 500 Nm, in the X3 M40i (G01) and X4 M40i (G02). The sources disagree on this code, so we confirm the exact version against the part number on the block.",
      B58B30C:
        "Several sources tie B58B30C to the Toyota GR Supra (A90), rated 250 kW at its 2019 launch. The sources disagree on this code, so we confirm the exact version against the part number on the block.",
    },
    sources: [
      { label: "BMW Group technical training: B58 engine (ST1505)", url: "https://archive.org/details/BMWTechnicalTrainingDocuments" },
      { label: "Wikipedia: BMW B58", url: "https://en.wikipedia.org/wiki/BMW_B58" },
      { label: "BMWBLOG: B58 engine", url: "https://www.bmwblog.com/2024/07/06/2025-bmw-x3-m50-upgraded-b58-engine" },
      { label: "AutoHints: B58B30A", url: "https://www.autohints.com/bmw-b58b30a-3l-326hp-inline-6-cylinder-engine-1188" },
    ],
  },
  {
    name: "BMW S58",
    makes: BMW,
    match: /^S58/i,
    summary: [
      "The S58 is BMW M's 3.0-litre twin-turbo inline-six, introduced in 2019 in the X3 M and X4 M and used in the M3, M4 and M2 since. It shares its basic architecture with the B58 but is a different engine in almost every part.",
      "BMW M gave it a forged crankshaft, a stiffer closed-deck block with sprayed cylinder liners, two mono-scroll turbochargers with electrically controlled wastegates, and a cylinder-head core made by 3D printing. It revs to 7,200 rpm.",
    ],
    facts: [
      ["Layout", "Inline six, twin-turbo petrol (BMW M)"],
      ["Displacement", "2,993 cm³"],
      ["Bore × stroke", "84.0 × 90.0 mm"],
      ["Compression ratio", "9.3 : 1"],
      ["Block", "Aluminium, closed deck, wire-arc sprayed cylinder walls"],
      ["Crankshaft", "Forged"],
      ["Induction", "Two mono-scroll turbochargers, electric wastegates, indirect charge-air cooling"],
      ["Fuel system", "Direct injection, 350 bar"],
      ["Maximum engine speed", "7,200 rpm"],
      ["Built", "From 2019"],
    ],
    outputs: [
      ["X3 M, X4 M (F97/F98)", "353 kW (480 PS), 600 Nm; Competition 375 kW (510 PS), 600 Nm"],
      ["M3, M4 (G80/G82)", "353 kW (480 PS), 550 Nm; Competition 375 kW (510 PS), 650 Nm"],
      ["M3 CS, M4 CSL", "405 kW (550 PS), 650 Nm"],
      ["M2 (G87)", "338 kW (460 PS), 550 Nm; from 2024 353 kW (480 PS)"],
    ],
    applications: ["BMW X3 M (F97), X4 M (F98), from 2019", "BMW M3 Saloon (G80), M3 Touring (G81), M4 Coupé and Convertible (G82/G83), from 2020", "BMW M2 (G87), from 2023"],
    notes: [
      "The rating is set by the variant and its software: BMW uses several S58 type codes (S58B30T0 in the X3 M and X4 M, for example). We confirm the version from the part number.",
      "The engine control unit is coded to the car it came from; a replacement is matched by a BMW-capable workshop.",
    ],
    sources: [
      { label: "BMW Group technical training: S58 engine (ST1926)", url: "https://bmwtechinfo.bmwgroup.com/tech_training_manual/ST1926%20S58%20Engine.pdf" },
      { label: "Wikipedia: BMW S58", url: "https://en.wikipedia.org/wiki/BMW_S58" },
      { label: "BimmerArchive: S58B30T0", url: "https://www.bimmerarchive.org/m-code/s58b30t0-405.html" },
    ],
  },
  {
    name: "BMW N55",
    makes: BMW,
    match: /^N55/i,
    summary: [
      "The N55 is BMW's 3.0-litre single-turbo inline-six, built from 2009 as the successor to the twin-turbo N54. It was the first BMW engine to combine a twin-scroll turbocharger, direct injection and Valvetronic variable valve lift.",
      "It shares bore and stroke with the N54 (84.0 × 89.6 mm) but uses one twin-scroll turbo instead of two, solenoid injectors instead of piezo, and Valvetronic.",
    ],
    facts: [
      ["Layout", "Inline six, turbocharged petrol"],
      ["Displacement", "2,979 cm³"],
      ["Bore × stroke", "84.0 × 89.6 mm"],
      ["Compression ratio", "10.2 : 1"],
      ["Block and head", "Aluminium; two overhead camshafts, 4 valves per cylinder"],
      ["Valve control", "Valvetronic III, double VANOS"],
      ["Induction", "One twin-scroll turbocharger"],
      ["Fuel system", "Direct injection, solenoid injectors, 200 bar"],
      ["Timing drive", "Chain"],
      ["Built", "2009–2018"],
    ],
    outputs: [
      ["335i, 435i, 535i, X3/X4/X5/X6 35i", "225 kW (306 PS), 400 Nm"],
      ["M135i, M235i, 640i, 740i", "235–240 kW (320–326 PS), 450 Nm"],
      ["M2 (F87, 2016–2018)", "272 kW (370 PS), 465 Nm"],
    ],
    applications: [
      "BMW 3 Series 335i (E90/E92/E93 from 2010, F30/F31/F34), 4 Series 435i (F32/F33/F36)",
      "BMW 5 Series 535i (F10/F11/F07), 6 Series 640i (F06/F12/F13), 7 Series 740i (F01/F02)",
      "BMW X3 xDrive35i (F25), X4 xDrive35i (F26), X5 xDrive35i (E70/F15), X6 xDrive35i (E71/F16)",
      "BMW M135i (F20/F21), M235i (F22/F23), M2 (F87)",
    ],
    notes: ["N55 and N54 share bore and stroke, but most other parts differ: we check part numbers before anything is used across the two."],
    variants: {
      N55B30A: "N55B30A is the standard N55, listed at 225 kW (306 PS) / 400 Nm in most applications.",
    },
    sources: [
      { label: "BMW Group technical training: N55 engine (ST916)", url: "https://bmwtechinfo.bmwgroup.com/tech_training_manual/ST916%20N55%20Engine.pdf" },
      { label: "Wikipedia: BMW N55", url: "https://en.wikipedia.org/wiki/BMW_N55" },
      { label: "AutoHints: N55B30A", url: "https://www.autohints.com/bmw-n55b30a-3.0-306hp-engine-1115" },
    ],
  },
  {
    name: "BMW N54",
    makes: BMW,
    match: /^N54/i,
    summary: [
      "The N54 was BMW's first turbocharged petrol engine in series production: a 3.0-litre inline-six with two small turbochargers working in parallel and piezo direct injection, introduced in the 335i in 2006.",
      "Its closed-deck aluminium block and forged-steel internals made it popular for tuning. It has double VANOS but no Valvetronic.",
    ],
    facts: [
      ["Layout", "Inline six, twin-turbo petrol"],
      ["Displacement", "2,979 cm³"],
      ["Bore × stroke", "84.0 × 89.6 mm"],
      ["Compression ratio", "10.2 : 1"],
      ["Block and head", "Aluminium, closed deck; two overhead camshafts, 4 valves per cylinder"],
      ["Valve control", "Double VANOS"],
      ["Induction", "Two turbochargers in parallel, one per three cylinders; air-to-air intercooler"],
      ["Fuel system", "Direct injection, piezo injectors, 200 bar"],
      ["Timing drive", "Chain"],
      ["Built", "2006–2016"],
    ],
    outputs: [
      ["135i, 335i, 535i, X6 35i, Z4 sDrive35i", "225 kW (306 PS), 400 Nm"],
      ["335is, 740i (F01)", "240 kW (326 PS), 450 Nm"],
      ["1 Series M Coupé, Z4 sDrive35is", "250 kW (340 PS), 450 Nm"],
    ],
    applications: [
      "BMW 1 Series 135i (E82/E88), 1 Series M Coupé (E82)",
      "BMW 3 Series 335i (E90/E91/E92/E93, 2006–2010), 335is (E92/E93)",
      "BMW 5 Series 535i (E60/E61), 7 Series 740i (F01/F02, 2008–2012)",
      "BMW X6 xDrive35i (E71, 2008–2010), Z4 sDrive35i and 35is (E89)",
    ],
    notes: ["N54 and N55 share bore and stroke, but most other parts differ: we check part numbers before anything is used across the two."],
    sources: [
      { label: "Wikipedia: BMW N54", url: "https://en.wikipedia.org/wiki/BMW_N54" },
      { label: "WardsAuto: direct injection, turbo pay off for BMW", url: "https://wardsauto.com/bmw/direct-injection-turbo-pay-off-for-bmw" },
      { label: "auto-data.net: 335i (E91 LCI)", url: "https://www.auto-data.net/en/bmw-3-series-touring-e91-lci-facelift-2008-335i-306hp-steptronic-44651" },
    ],
  },
  {
    name: "BMW N52",
    makes: BMW,
    match: /^N52/i,
    summary: [
      "The N52 is BMW's naturally aspirated 3.0-litre inline-six of 2004–2015, known for its magnesium-aluminium composite block: an aluminium inner core carrying the cylinders and bearings, with a magnesium outer shell to save weight.",
      "It uses Valvetronic and double VANOS with port fuel injection, and was fitted across the 1, 3, 5 and 6 Series, the X3, X5 and Z4.",
    ],
    facts: [
      ["Layout", "Inline six, naturally aspirated petrol"],
      ["Displacement", "2,996 cm³"],
      ["Bore × stroke", "85.0 × 88.0 mm"],
      ["Compression ratio", "10.7 : 1"],
      ["Block", "Magnesium-aluminium composite"],
      ["Valve control", "Valvetronic, double VANOS"],
      ["Fuel system", "Port injection"],
      ["Built", "2004–2015"],
    ],
    outputs: [["By model and year", "160–200 kW (218–272 PS)"]],
    applications: [
      "BMW 1 Series 125i/128i/130i (E82/E87/E88), 3 Series 325i/328i/330i (E90–E93)",
      "BMW 5 Series 525i/528i/530i (E60/E61), 6 Series 630i (E63/E64)",
      "BMW X3 3.0si (E83), X5 xDrive30i (E70), Z4 3.0si (E85/E86), Z4 sDrive30i (E89)",
    ],
    notes: [
      "The N52 crankshaft has an 88.0 mm stroke; the N54 and N55 use 89.6 mm. Using it in another engine changes the stroke and piston height, so it is not a drop-in N54 or N55 part: ask us before you plan it as one.",
    ],
    sources: [
      {
        label: "BMW Group technical training: 2007 engine introduction (ST613)",
        url: "https://archive.org/download/BMWTechnicalTrainingDocuments/ST613%202007%20NG6%20Engines/01_2007%2520Engine%2520Introduction.pdf",
      },
      { label: "Wikipedia: BMW N52", url: "https://en.wikipedia.org/wiki/BMW_N52" },
    ],
  },
  {
    name: "BMW N63",
    makes: BMW,
    match: /^N63/i,
    summary: [
      'The N63 is BMW\'s 4.4-litre twin-turbo V8, introduced in 2008. Its turbochargers sit inside the V between the cylinder banks (a "hot V", which BMW introduced with this engine), keeping the exhaust path short and the engine compact.',
      "BMW updated it three times: N63TU (2012, Valvetronic added), N63TU2 (2016) and N63TU3 (2018, larger twin-scroll turbochargers, higher injection pressure). Each generation has its own cylinder heads, turbochargers and wiring.",
    ],
    facts: [
      ["Layout", "V8 (90°), twin-turbo petrol"],
      ["Displacement", "4,395 cm³"],
      ["Bore × stroke", "89.0 × 88.3 mm"],
      ["Compression ratio", "10.0–10.5 : 1, by generation"],
      ["Block and heads", "Aluminium"],
      ["Valve control", "Double VANOS; Valvetronic from the 2012 update"],
      ["Induction", "Two turbochargers inside the V; twin-scroll on later generations"],
      ["Fuel system", "Direct injection"],
      ["Built", "From 2008"],
    ],
    outputs: [
      ["750i, 550i, X5/X6 50i (2008–2012)", "300 kW (408 PS), 600 Nm"],
      ["N63TU / TU2: 550i, 650i, 750i, M550i (2017), X5/X6 50i", "330–340 kW (450–462 PS), 650 Nm"],
      ["N63TU3: M550i (from 2020), M850i, 750i (from 2019), X5/X6/X7 M50i", "390 kW (530 PS), 750 Nm"],
      ["N63TU3: X5/X7 xDrive50i (G05/G07)", "340 kW (462 PS), 650 Nm"],
    ],
    applications: [
      "BMW 5 Series 550i (F10/F11/F07), M550i (G30)",
      "BMW 6 Series 650i (F06/F12/F13), 8 Series M850i (G14/G15/G16)",
      "BMW 7 Series 750i (F01/F02, G11/G12)",
      "BMW X5 xDrive50i and M50i (E70/F15/G05), X6 xDrive50i and M50i (E71/F16/G06), X7 M50i (G07)",
    ],
    notes: [
      "Which generation a unit is decides its output and the parts around it. We confirm the generation from the part number before dispatch.",
      "The engine control unit is coded to the car it came from; a replacement is matched by a BMW-capable workshop.",
    ],
    variants: {
      N63B44D:
        "One engine database lists N63B44D as the N63TU3 version: 390 kW (530 PS) / 750 Nm in the M550i and M850i. Other sources name the TU3 codes differently, so we confirm against the part number.",
    },
    sources: [
      { label: "BMW Group technical training: N63TU3 engine (ST1854)", url: "https://bmwtechinfo.bmwgroup.com/tech_training_manual/ST1854%20N63TU3%20Engine.pdf" },
      { label: "Wikipedia: BMW N63", url: "https://en.wikipedia.org/wiki/BMW_N63" },
      { label: "AutoHints: N63B44D", url: "https://www.autohints.com/engine/1304" },
    ],
  },
  {
    name: "BMW N74",
    makes: BMW,
    match: /^N74/i,
    summary: [
      "The N74 is BMW's twin-turbo V12. The 6.6-litre N74B66, an enlarged version of the original 6.0-litre N74B60, powers the BMW M760Li xDrive and, in Rolls-Royce's own versions, the Ghost, Wraith and Dawn.",
      "It has one turbocharger per cylinder bank, direct injection and double VANOS, in an all-aluminium block and heads.",
    ],
    facts: [
      ["Layout", "V12 (60°), twin-turbo petrol"],
      ["Displacement", "6,592 cm³"],
      ["Bore × stroke", "89.0 × 88.3 mm"],
      ["Block and heads", "Aluminium"],
      ["Valve control", "Double VANOS"],
      ["Induction", "Two turbochargers, one per bank"],
      ["Fuel system", "Direct injection"],
    ],
    outputs: [
      ["M760Li xDrive (G12, 2016–2019)", "448 kW (609 PS), 800 Nm"],
      ["M760Li xDrive (G12, 2019–2022)", "430 kW (585 PS), 850 Nm"],
    ],
    applications: ["BMW M760Li xDrive (G12), 2016–2022", "Rolls-Royce Ghost (2009–2020), Wraith, Dawn: Rolls-Royce versions of the N74B66"],
    notes: [
      "Rolls-Royce versions differ from the BMW engine in parts and software: we check the part number before a BMW engine is offered for a Rolls-Royce, or the other way round.",
      "The engine control unit is coded to the car it came from; a replacement is matched by a BMW-capable workshop.",
    ],
    variants: {
      N74B66C: "auto-data.net lists N74B66C in the updated M760Li xDrive (G12, 2019–2022): 430 kW (585 PS), 850 Nm.",
    },
    sources: [
      { label: "BMW Group technical training: N74 engine (ST915)", url: "https://bmwtechinfo.bmwgroup.com/tech_training_manual/ST915%20N74%20Engine.pdf" },
      { label: "Wikipedia: BMW N74", url: "https://en.wikipedia.org/wiki/BMW_N74" },
      { label: "auto-data.net: M760Li xDrive (G12 LCI)", url: "https://www.auto-data.net/en/bmw-7-series-long-g12-lci-facelift-2019-m760li-v12-585hp-xdrive-steptronic-35563" },
    ],
  },
  {
    name: "BMW i3 range extender (W20)",
    makes: BMW,
    match: /^W20/i,
    summary: [
      "The W20 is the 647 cm³ two-cylinder petrol engine BMW fitted to the i3 and i3s with range extender (REx). It never drives the wheels: it runs a generator that charges the battery when it runs low.",
    ],
    facts: [
      ["Layout", "Inline two-cylinder petrol, drives a generator"],
      ["Displacement", "647 cm³"],
      ["Output", "25 kW (34 PS)"],
      ["Built", "From 2013"],
    ],
    outputs: [["i3 REx, i3s REx", "25 kW (34 PS)"]],
    applications: ["BMW i3 REx and i3s REx (I01)"],
    notes: ["The range extender is registered to the car's software; fitting it is a job for a BMW i-qualified workshop."],
    sources: [{ label: "Wikipedia: BMW i3", url: "https://en.wikipedia.org/wiki/BMW_i3" }],
  },
  {
    name: "Mercedes-AMG M139",
    makes: MB,
    match: /^(M\s*)?139/i,
    summary: [
      "The M139 is Mercedes-AMG's 2.0-litre turbocharged four-cylinder, introduced in 2019 and assembled by hand in Affalterbach under AMG's \"one man, one engine\" principle. It is among the most powerful four-cylinder engines in series production.",
      "The lengthways-mounted version (M139l) used in the C 43, SL 43 and GT 43 adds an electric exhaust-gas turbocharger: a motor about 4 cm thin sits on the turbo shaft between the turbine and compressor wheels and spins it up before exhaust gas does, on the car's 48-volt system. Mercedes-AMG developed it with Garrett from its Formula 1 technology.",
    ],
    facts: [
      ["Layout", "Inline four, turbocharged petrol"],
      ["Displacement", "1,991 cm³"],
      ["Bore × stroke", "83.0 × 92.0 mm"],
      ["Compression ratio", "9.0 : 1"],
      ["Block", "Aluminium, closed deck"],
      ["Induction", "Twin-scroll turbocharger; electric exhaust-gas turbocharger on the M139l"],
      ["Electrical", "48-volt system with belt-driven starter-generator (M139l)"],
      ["Maximum engine speed", "7,200 rpm"],
      ["Built", "From 2019, hand-assembled in Affalterbach"],
    ],
    outputs: [
      ["SL 43 (R232)", "280 kW (381 PS), 480 Nm"],
      ["C 43 4MATIC (W206)", "300 kW (408 PS), 500 Nm"],
      ["GT 43 Coupé (C192)", "310 kW (421 PS), 500 Nm"],
    ],
    applications: ["Mercedes-AMG C 43 4MATIC (W206)", "Mercedes-AMG SL 43 (R232)", "Mercedes-AMG GT 43 Coupé (C192)"],
    notes: [
      "The 43 models share the M139l but differ in software and output; the C 63 S E PERFORMANCE uses a further version as part of its hybrid drive. We confirm the version from the part number on the engine.",
      "The engine control unit is coded to the car it came from; a replacement is matched by a Mercedes-capable workshop.",
    ],
    variants: {
      "139580":
        "The supplier names the C 43, GT 43 and SL 43 for type 139.580. One parts seller also lists 139.580 for the C 63 S E PERFORMANCE (W206), so we confirm against the part number on the engine.",
    },
    sources: [
      {
        label: "Mercedes-Benz Canada: the new Mercedes-AMG C 43 4MATIC",
        url: "https://media.mercedes-benz.ca/releases/release-b8bdc9f19f2cd4c6ccfc09acd9016f63-the-new-mercedes-amg-c-43-4matic-more-power-and-efficiency",
      },
      { label: "Wikipedia: Mercedes-Benz M139 engine", url: "https://en.wikipedia.org/wiki/Mercedes-Benz_M139_engine" },
      { label: "Motor1: SL 43 debuts with F1 turbo tech", url: "https://www.motor1.com/news/578120/mercedes-amg-sl43-debuts-turbo-four-f1/" },
      { label: "paultan.org: 2024 Mercedes-AMG GT 43", url: "https://paultan.org/2024/03/20/2024-mercedes-amg-gt43-debuts/" },
    ],
  },
  {
    name: "Mercedes-Benz M256",
    makes: MB,
    match: /^(M\s*)?256/i,
    summary: [
      "The M256 is Mercedes-Benz's 3.0-litre inline-six of 2017, which replaced the V6. It was built from the start as a 48-volt mild hybrid: an integrated starter-generator (EQ Boost) sits between engine and gearbox, and the water pump and air-conditioning compressor are electric, so the engine has no accessory belt.",
      "It has an aluminium block with NANOSLIDE coated cylinder walls and the same 90 mm cylinder spacing as Mercedes' modular four-cylinder petrol and diesel engines. The higher-output versions add an electric auxiliary compressor that fills in boost before the turbocharger spools.",
    ],
    facts: [
      ["Layout", "Inline six, turbocharged petrol, 48-volt mild hybrid"],
      ["Displacement", "2,999 cm³"],
      ["Bore × stroke", "83.0 × 92.4 mm"],
      ["Cylinder spacing", "90 mm"],
      ["Block", "Aluminium, NANOSLIDE coated cylinder walls"],
      ["Induction", "Twin-scroll turbocharger; electric auxiliary compressor on higher-output versions"],
      ["Hybrid system", "Integrated starter-generator, short-term boost of 16 kW and 250 Nm"],
      ["Accessories", "Electric water pump and air-conditioning compressor: no belt drive"],
      ["Built", "From 2017"],
    ],
    outputs: [
      ["S 450, CLS 450, E 450, GLE 450", "270 kW (367 PS), 500 Nm, plus 16 kW / 250 Nm boost"],
      ["S 500, AMG 53 models", "320 kW (435 PS), 520 Nm, plus boost"],
    ],
    applications: [
      "Mercedes-Benz S-Class (W222 from 2017, W223)",
      "Mercedes-Benz CLS (C257), E-Class (W213/C238/A238)",
      "Mercedes-Benz GLE (V167), GLS (X167)",
      "Mercedes-AMG 53 models (E 53, CLS 53, GLE 53, AMG GT 53 4-door)",
    ],
    notes: ["The 48-volt starter-generator and the engine software belong together: a replacement engine is coded to the car by a Mercedes-capable workshop."],
    variants: {
      "256930":
        "Engine databases list type 256.930 at 270 kW (367 PS) / 500 Nm, and some also at 320 kW (435 PS). This unit's factory label reads A 256 010 08 03, type 256930, dated 26.10.2022; we confirm the version against that part number.",
    },
    sources: [
      { label: "Wikipedia: Mercedes-Benz M256 engine", url: "https://en.wikipedia.org/wiki/Mercedes-Benz_M256_engine" },
      { label: "kfz-tech.de: Mercedes M256", url: "https://kfz-tech.de/Engl/Hersteller/Mercedes/MercedesM2562017.htm" },
      { label: "AutoHints: M 256.930", url: "https://www.autohints.com/mercedes-benz-m-256930-3l-367hp-inline-6-cylinder-engine-9405" },
    ],
  },
  {
    name: "Mercedes-Benz OM654",
    makes: MB,
    match: /^(OM\s*)?654/i,
    summary: [
      "The OM654 is Mercedes-Benz's 2.0-litre four-cylinder diesel of 2016: lighter, more compact and cleaner than the OM651 it replaced. It has an aluminium block with NANOSLIDE coated cylinder walls and, for the first time in a Mercedes-Benz car diesel, steel pistons.",
      "All exhaust aftertreatment (oxidation catalyst, particulate filter with SCR coating, AdBlue injection) sits close to the engine, so it reaches working temperature quickly. Since 2021 it powers the Sprinter in four output levels, replacing the OM651.",
    ],
    facts: [
      ["Layout", "Inline four, turbo diesel"],
      ["Displacement", "1,950 cm³"],
      ["Bore × stroke", "82.0 × 92.3 mm"],
      ["Compression ratio", "15.5 : 1"],
      ["Block", "Aluminium, NANOSLIDE coated cylinder walls, steel pistons"],
      ["Fuel system", "Common-rail direct injection"],
      ["Emissions", "Close-coupled oxidation catalyst, particulate filter with SCR coating, AdBlue"],
      ["Built", "From 2016; in the Sprinter from 2021"],
    ],
    outputs: [
      ["Sprinter, 114 PS version (single turbo)", "84 kW (114 PS)"],
      ["Sprinter, 150 PS version (single turbo)", "110 kW (150 PS), 340 Nm"],
      ["Sprinter, 170 PS version (single turbo)", "125 kW (170 PS), 400 Nm"],
      ["Sprinter, 190 PS version (twin turbo)", "140 kW (190 PS), 450 Nm"],
    ],
    applications: ["Mercedes-Benz Sprinter (907/910), 2.0 l diesel, from 2021", "OM654 family also: C, E, GLC, GLE 200 d/220 d/300 d models and Vito/V-Class (other type numbers)"],
    notes: [
      "The Sprinter's single-turbo and twin-turbo versions differ in turbocharger and intake parts: we confirm the version from the part number.",
      "The engine control unit is coded to the van it came from; a replacement is matched by a Mercedes-capable workshop.",
    ],
    variants: {
      "654920":
        "Parts catalogues list type 654.920 for the Sprinter (907/910) 2.0 l diesel; one lists it at 110 kW (150 PS). This unit's label reads A 654 010 04 06, type 654920, and the supplier describes it as the single-turbo version.",
    },
    sources: [
      { label: "Mercedes-Benz Group: OM 654 diesel engine", url: "https://group.mercedes-benz.com/innovation/diesel/new-diesel-engine-om-654.html" },
      { label: "Wikipedia: Mercedes-Benz OM654 engine", url: "https://en.wikipedia.org/wiki/Mercedes-Benz_OM654_engine" },
      { label: "promobil: Sprinter with the OM 654", url: "https://www.promobil.de/einzeltest/fahrtest-mercedes-sprinter-motor-om-654/" },
      { label: "CarExpert: Sprinter 419 powertrain", url: "https://www.carexpert.co.nz/mercedes-benz/sprinter/419/powertrain-and-performance" },
    ],
  },
];

export function engineReference(manufacturer: string, code: string): (EngineReference & { variant: string | null }) | null {
  const c = code.replace(/[\s.]/g, "").toUpperCase();
  const ref = ENGINE_REFERENCE.find((r) => r.makes.includes(manufacturer) && r.match.test(c));
  if (!ref) return null;
  const variant = Object.entries(ref.variants ?? {}).find(([k]) => k.toUpperCase() === c)?.[1] ?? null;
  return { ...ref, variant };
}
