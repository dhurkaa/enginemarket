export interface CarFitment {
  family: string;
  make: string;
  series: string;
  models: string[];
  chassisText: string;
  chassis: string[];
  years?: string;
  note?: string;
  label?: string;
}

const bmw = (family: string, series: string, models: string[], chassisText: string, chassis: string[], extra: Partial<CarFitment> = {}): CarFitment => ({
  family,
  make: "BMW",
  series,
  models,
  chassisText,
  chassis,
  ...extra,
});

export const CAR_FITMENTS: CarFitment[] = [
  bmw("BMW B58", "1 Series", ["M140i"], "F20/F21", ["F20", "F21"]),
  bmw("BMW B58", "2 Series", ["M240i"], "F22/F23", ["F22", "F23"]),
  bmw("BMW B58", "3 Series", ["340i"], "F30/F31/F34", ["F30", "F31", "F34"]),
  bmw("BMW B58", "3 Series", ["M340i"], "G20/G21", ["G20", "G21"]),
  bmw("BMW B58", "4 Series", ["440i"], "F32/F33/F36", ["F32", "F33", "F36"]),
  bmw("BMW B58", "4 Series", ["M440i"], "G22/G23/G26", ["G22", "G23", "G26"]),
  bmw("BMW B58", "5 Series", ["540i"], "G30/G31", ["G30", "G31"]),
  bmw("BMW B58", "7 Series", ["740i"], "G11/G12", ["G11", "G12"]),
  bmw("BMW B58", "8 Series", ["840i"], "G14/G15/G16", ["G14", "G15", "G16"]),
  bmw("BMW B58", "X3", ["M40i"], "G01", ["G01"]),
  bmw("BMW B58", "X4", ["M40i"], "G02", ["G02"]),
  bmw("BMW B58", "X5", ["xDrive40i"], "G05", ["G05"]),
  bmw("BMW B58", "X6", ["xDrive40i"], "G06", ["G06"]),
  bmw("BMW B58", "X7", ["xDrive40i"], "G07", ["G07"]),
  bmw("BMW B58", "Z4", ["M40i"], "G29", ["G29"]),
  { family: "BMW B58", make: "Toyota", series: "GR Supra", models: ["3.0"], chassisText: "A90", chassis: ["A90"] },
  { family: "BMW B58", make: "Morgan", series: "Plus Six", models: [], chassisText: "", chassis: [] },
  { family: "BMW B58", make: "Ineos", series: "Grenadier", models: [], chassisText: "", chassis: [] },

  bmw("BMW S58", "X3", ["M"], "F97", ["F97"], { years: "from 2019" }),
  bmw("BMW S58", "X4", ["M"], "F98", ["F98"], { years: "from 2019" }),
  bmw("BMW S58", "", ["M3 Saloon"], "G80", ["G80"], { years: "from 2020" }),
  bmw("BMW S58", "", ["M3 Touring"], "G81", ["G81"], { years: "from 2020" }),
  bmw("BMW S58", "", ["M4 Coupé and Convertible"], "G82/G83", ["G82", "G83"], { years: "from 2020" }),
  bmw("BMW S58", "", ["M2"], "G87", ["G87"], { years: "from 2023" }),

  bmw("BMW N55", "3 Series", ["335i"], "E90/E92/E93 from 2010, F30/F31/F34", ["E90", "E92", "E93", "F30", "F31", "F34"], { years: "E90/E92/E93 from 2010" }),
  bmw("BMW N55", "4 Series", ["435i"], "F32/F33/F36", ["F32", "F33", "F36"]),
  bmw("BMW N55", "5 Series", ["535i"], "F10/F11/F07", ["F10", "F11", "F07"]),
  bmw("BMW N55", "6 Series", ["640i"], "F06/F12/F13", ["F06", "F12", "F13"]),
  bmw("BMW N55", "7 Series", ["740i"], "F01/F02", ["F01", "F02"]),
  bmw("BMW N55", "X3", ["xDrive35i"], "F25", ["F25"]),
  bmw("BMW N55", "X4", ["xDrive35i"], "F26", ["F26"]),
  bmw("BMW N55", "X5", ["xDrive35i"], "E70/F15", ["E70", "F15"]),
  bmw("BMW N55", "X6", ["xDrive35i"], "E71/F16", ["E71", "F16"]),
  bmw("BMW N55", "", ["M135i"], "F20/F21", ["F20", "F21"]),
  bmw("BMW N55", "", ["M235i"], "F22/F23", ["F22", "F23"]),
  bmw("BMW N55", "", ["M2"], "F87", ["F87"]),

  bmw("BMW N54", "1 Series", ["135i"], "E82/E88", ["E82", "E88"]),
  bmw("BMW N54", "1 Series", ["M Coupé"], "E82", ["E82"]),
  bmw("BMW N54", "3 Series", ["335i"], "E90/E91/E92/E93, 2006–2010", ["E90", "E91", "E92", "E93"], { years: "2006–2010" }),
  bmw("BMW N54", "3 Series", ["335is"], "E92/E93", ["E92", "E93"]),
  bmw("BMW N54", "5 Series", ["535i"], "E60/E61", ["E60", "E61"]),
  bmw("BMW N54", "7 Series", ["740i"], "F01/F02, 2008–2012", ["F01", "F02"], { years: "2008–2012" }),
  bmw("BMW N54", "X6", ["xDrive35i"], "E71, 2008–2010", ["E71"], { years: "2008–2010" }),
  bmw("BMW N54", "Z4", ["sDrive35i", "35is"], "E89", ["E89"]),

  bmw("BMW N52", "1 Series", ["125i", "128i", "130i"], "E82/E87/E88", ["E82", "E87", "E88"]),
  bmw("BMW N52", "3 Series", ["325i", "328i", "330i"], "E90–E93", ["E90", "E91", "E92", "E93"]),
  bmw("BMW N52", "5 Series", ["525i", "528i", "530i"], "E60/E61", ["E60", "E61"]),
  bmw("BMW N52", "6 Series", ["630i"], "E63/E64", ["E63", "E64"]),
  bmw("BMW N52", "X3", ["3.0si"], "E83", ["E83"]),
  bmw("BMW N52", "X5", ["xDrive30i"], "E70", ["E70"]),
  bmw("BMW N52", "Z4", ["3.0si"], "E85/E86", ["E85", "E86"]),
  bmw("BMW N52", "Z4", ["sDrive30i"], "E89", ["E89"]),

  bmw("BMW N63", "5 Series", ["550i"], "F10/F11/F07", ["F10", "F11", "F07"]),
  bmw("BMW N63", "5 Series", ["M550i"], "G30", ["G30"]),
  bmw("BMW N63", "6 Series", ["650i"], "F06/F12/F13", ["F06", "F12", "F13"]),
  bmw("BMW N63", "8 Series", ["M850i"], "G14/G15/G16", ["G14", "G15", "G16"]),
  bmw("BMW N63", "7 Series", ["750i"], "F01/F02, G11/G12", ["F01", "F02", "G11", "G12"]),
  bmw("BMW N63", "X5", ["xDrive50i", "M50i"], "E70/F15/G05", ["E70", "F15", "G05"]),
  bmw("BMW N63", "X6", ["xDrive50i", "M50i"], "E71/F16/G06", ["E71", "F16", "G06"]),
  bmw("BMW N63", "X7", ["M50i"], "G07", ["G07"]),

  bmw("BMW N74", "", ["M760Li xDrive"], "G12", ["G12"], { years: "2016–2022" }),
  { family: "BMW N74", make: "Rolls-Royce", series: "", models: ["Ghost", "Wraith", "Dawn"], chassisText: "", chassis: [], note: "Rolls-Royce versions of the N74B66" },

  bmw("BMW i3 range extender (W20)", "", ["i3 REx", "i3s REx"], "I01", ["I01"]),

  { family: "Mercedes-AMG M139", make: "Mercedes-AMG", series: "", models: ["C 43 4MATIC"], chassisText: "W206", chassis: ["W206"] },
  { family: "Mercedes-AMG M139", make: "Mercedes-AMG", series: "", models: ["SL 43"], chassisText: "R232", chassis: ["R232"] },
  { family: "Mercedes-AMG M139", make: "Mercedes-AMG", series: "", models: ["GT 43 Coupé"], chassisText: "C192", chassis: ["C192"] },

  { family: "Mercedes-Benz M256", make: "Mercedes-Benz", series: "S-Class", models: [], chassisText: "W222 from 2017, W223", chassis: ["W222", "W223"], years: "W222 from 2017" },
  { family: "Mercedes-Benz M256", make: "Mercedes-Benz", series: "CLS", models: [], chassisText: "C257", chassis: ["C257"] },
  { family: "Mercedes-Benz M256", make: "Mercedes-Benz", series: "E-Class", models: [], chassisText: "W213/C238/A238", chassis: ["W213", "C238", "A238"] },
  { family: "Mercedes-Benz M256", make: "Mercedes-Benz", series: "GLE", models: [], chassisText: "V167", chassis: ["V167"] },
  { family: "Mercedes-Benz M256", make: "Mercedes-Benz", series: "GLS", models: [], chassisText: "X167", chassis: ["X167"] },
  { family: "Mercedes-Benz M256", make: "Mercedes-AMG", series: "", models: ["E 53", "CLS 53", "GLE 53", "AMG GT 53 4-door"], chassisText: "", chassis: [] },

  { family: "Mercedes-Benz OM654", make: "Mercedes-Benz", series: "Sprinter", models: [], chassisText: "907/910", chassis: ["907", "910"], years: "from 2021" },
  {
    family: "Mercedes-Benz OM654",
    make: "Mercedes-Benz",
    series: "",
    models: ["C", "E", "GLC", "GLE", "200 d", "220 d", "300 d", "Vito", "V-Class"],
    chassisText: "",
    chassis: [],
    note: "other type numbers",
    label: "C, E, GLC, GLE 200 d/220 d/300 d models and Vito/V-Class",
  },
];
