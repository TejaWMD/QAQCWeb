// Shared reference data for shift log and OT log entry forms

export const productionLines = [
  "SA01 - Milan / Sufri Machine",
  "SA02 - 1kg Packing Machine",
  "SA03 - Perencah Packing Machine",
  "PA01 - Tomyam / Asam Jawa 200g Packing",
  "PS01 - Pasta Pouch Machine",
  "SE01 - Mesti Sedap / Chicken Stock Packing",
  "SR01 - Syrup Line (Mont / Trevor's)",
  "LW01 - Lime Water Line",
  "MANUAL - Manual Filling (Garlic Butter, Tomyam)",
];

// Standardized packaging lines from Product Master (distinct from cooking/mixing tanks)
export const ACTUAL_PACKAGING_LINES = [
  "Garlic Spread Line",
  "Lime Water Line",
  "Manual Packing Line",
  "Mayo Line",
  "Pasta Pouch Line",
  "Perencah Line",
  "Repack",
  "Sauce & Paste Line",
  "Sauce Line",
  "Seasoning Powder Line",
  "Syrup Line",
  "Tomyam Cup Sealer Line",
];

const ACTUAL_PACKAGING_LINE_MAP = new Map(
  ACTUAL_PACKAGING_LINES.map((line) => [line.toUpperCase(), line])
);

// Normalizes a Product Master line_type (e.g. "MAYO LINE") to its canonical display name ("Mayo Line").
export const normalizePackagingLineName = (raw) => {
  const cleaned = String(raw || "").trim();
  if (!cleaned) return "";
  return ACTUAL_PACKAGING_LINE_MAP.get(cleaned.toUpperCase()) || cleaned;
};

// "SA01 - Milan / Sufri Machine" -> "SA01"
export const lineCode = (label) => String(label || "").split(" - ")[0].split(" ")[0];

const LINE_MATCH_ALIASES = {
  SA01: [/^SA01\b/i, /\bMILAN\b/i, /\bSUFRI\b/i],
  SA02: [/^SA02\b/i, /\b1\s*KG\s*PACKING\b/i, /\bAUTO\s*PACKING\s*1KG\b/i, /\bCHEESE\s*1KG\b/i],
  SA03: [/^SA03\b/i, /\bPERENCAH\b/i],
  PA01: [/^PA01\b/i, /TOMYAM.*ASAM\s*JAWA/i, /ASAM\s*JAWA.*CUP/i, /CUP\s*SEALER/i],
  PS01: [/^PS01\b/i, /\bPASTA\s*POUCH\b/i, /\bPOUCH\s*PACKING\b/i],
  SE01: [/^SE01\b/i, /\bMESTI\s*SEDAP\b/i, /\bCHICKEN\s*STOCK\b/i, /\bSEASONING\b/i],
  SR01: [/^SR01\b/i, /\bSYRUP\s*LINE\b/i, /\bMONT\b/i, /\bTREVOR/i, /\bSIRAP\b/i],
  LW01: [/^LW01\b/i, /\bLIME\s*WATER\b/i],
  MANUAL: [/^MANUAL\b/i, /\bMANUAL\s*FILL/i, /\bMANUAL\s*PACK/i, /\bGARLIC\s*(BUTTER|SPREAD)\b/i, /^SP01\b/i],
};

// Matches a shift/operation log's raw production_line string against a clean dropdown option
export const matchesProductionLineFilter = (recordLine, selectedLine) => {
  if (!selectedLine || selectedLine === "all") return true;
  const raw = String(recordLine || "").trim();
  if (!raw) return false;
  const code = lineCode(selectedLine).toUpperCase();
  if (raw.toUpperCase() === selectedLine.toUpperCase()) return true;
  if (code && raw.toUpperCase().startsWith(code)) return true;
  const patterns = LINE_MATCH_ALIASES[code];
  if (patterns) return patterns.some((re) => re.test(raw));
  return raw.toUpperCase().includes(selectedLine.trim().toUpperCase());
};

export const taskOptions = [
  "Carton Packing",
  "Automatic Machine Filling",
  "Production Planning",
  "Packaging Supervisor",
  "Inventory Checker",
  "Apply sticker",
  "Put Cap (Babu Machine)",
  "Manual Filling & Capping",
];

export const wasteComponents = [
  { label: "Bottle", key: "bottle" },
  { label: "Jar", key: "jar" },
  { label: "Plastic", key: "plastic" },
  { label: "Pouch", key: "pouch" },
  { label: "Foil", key: "foil" },
  { label: "Cup", key: "cup" },
  { label: "Tub", key: "tub" },
  { label: "Cap", key: "cap" },
  { label: "Lid", key: "lid" },
  { label: "Packet", key: "packet" },
  { label: "Shrink Label", key: "shrink_label" },
  { label: "Label", key: "label" },
  { label: "Extra Sticker", key: "extra_sticker" },
  { label: "Carton Box", key: "carton_box" },
];

export const productNames = [
  "CIK SURI CHICKEN STOCK 100G X 14 X 4",
  "CIK SURI CHICKEN STOCK 1kg x 20",
  "CIK SURI ASAM JAWA 150G X 24",
  "CIK SURI ASAM JAWA XTRA 200G x 24",
  "CIK SURI ASAM JAWA XTRA 200G x 36",
  "CIK SURI PES PERENCAH ASAM JAWA EXTRA 40G X 30",
  "CIK SURI ASAM JAWA 5KG X 4",
  "CIK SURI ASAM JAWA 900G+100G x 12",
  "CIK SURI PES PERENCAH BIHUN GORENG 2S X 30G",
  "CIK SURI PES PERENCAH BIHUN GORENG 30G X 30",
  "CIK SURI PES BAWANG PUTIH 200G X 24",
  "CIK SURI PES BAWANG PUTIH 200G x 36",
  "CIK SURI PES NASI GORENG CINA MUSLIM 2S X 30G",
  "CIK SURI CILI GILING 6IN1 150G X 24",
  "CIK SURI CILI GILING 6IN1 200G X 24",
  "CIK SURI CILI GILING 6IN1 350G X 24",
  "CIK SURI CILI GILING KAMPUNG 1KG X 20",
  "CIK SURI CILI GILING KAMPUNG 200G X 24",
  "CIK SURI CILI GILING KAMPUNG 350G X 24",
  "CIK SURI CILI GILING KAMPUNG 3IN1 150G X 24",
  "CIK SURI PES NASI GORENG CINA MUSLIM 30G X 30",
  "CIK SURI FISH SAUCE 750ml X 12",
  "CIK SURI PES HALIA 200G X 24",
  "CIK SURI PES HALIA 200G X 36",
  "CIK SURI PES NASI GORENG KAMPUNG KLASIK 2S X 30G",
  "CIK SURI PES NASI GORENG KAMPUNG KLASIK 30G X 30",
  "CIK SURI LIME WATER 1L X 12",
  "CIK SURI MESTI SEDAP (100G X 14 X 2)",
  "CIK SURI MESTI SEDAP (100G X 14 X 4)",
  "CIK SURI MESTI SEDAP 1KG X 20",
  "PAPADAM SURI BULAT 100G X 10's X 20",
  "CIK SURI THAI TOMYAM 200G+27G X 24",
  "CIK SURI PES PERENCAH THAI TOMYAM 2S X 40G",
  "CIK SURI PES PERENCAH THAI TOMYAM 40G X 30",
  "DUTCHDIP MAYO DRESSING SAUCE 150G X 36",
  "DUTCHDIP MAYO DRESSING SAUCE 160G X 24",
  "DUTCHDIP NACHO CHEESE SAUCE 150G X 36",
  "DUTCHDIP  ROASTED SESAME 150G X 24",
  "DUTCHDIP ROASTED SESAME SAUCE 150G X 36",
  "DUTCHDIP THOUSAND ISLAND SAUCE 160G X 36",
  "DUTCHLAND MAYONNAISE SAUCE 160G X 36",
  "DUTCHLAND NACHO CHEESE SAUCE 150G X 36",
  "DUTCHLAND NACHO CHEESE SAUCE SPICY 150G X 36",
  "DUTCHLAND  ROASTED SESAME 150G X 36",
  "DUTCHLAND THOUSAND ISLAND SAUCE 160G X 36",
  "DUTCHLAND THAI SWEET CHILI SAUCE 150G X 36",
  "MONT SWITZERLAND BUTTERSCOTCH 375ML X 12",
  "MONT SWITZERLAND BUTTERSCOTCH 750ML X 12",
  "MONT SWITZERLAND CARAMEL 375ML X 12",
  "MONT SWITZERLAND CARAMEL 750ML X 12",
  "MONT SWITZERLAND COCONUT 375ML X 12",
  "MONT SWITZERLAND COCONUT 750ML X 12",
  "MONT SWITZERLAND FRENCH VANILLA 375ML X 12",
  "MONT SWITZERLAND FRENCH VANILLA 750ML X 12",
  "MONT SWITZERLAND HAZELNUT 375ML X 12",
  "MONT SWITZERLAND HAZELNUT 750ML X 12",
  "MONT SWITZERLAND MACADEMIA 375ML X 12",
  "MONT SWITZERLAND MACADEMIA 750ML X 12",
  "MONT SWITZERLAND SALTED CARAMEL 375ML X 12",
  "MONT SWITZERLAND SALTED CARAMEL 750ML X 12",
  "MONT SWITZERLAND SUGAR CANE 375ML X 12",
  "MONT SWITZERLAND SUGAR CANE 750ML X 12",
  "MONT SWITZERLAND TOFFEE 375ML X 12",
  "MONT SWITZERLAND TOFFEE 750ML X 12",
  "MONT SWITZERLAND VANILLA 375ML X 12",
  "MONT SWITZERLAND VANILLA 750ML X 12",
  "ESBERG  HONEY BLEND 1KG X 12",
  "ESBERG HONEY BLEND 380G X 24",
  "OEM",
  "ES ES ASAM JAWA XTRA 200G x 24",
  "OEM ASAM JAWA",
  "RASTO CREAMY MAYONNAISE 250G X 24",
  "RASTO CREAMY MAYONNAISE 470ML X24",
  "RASTO CREAMY MAYO LIGHT 470ML X24",
  "RASTO DEEP ROASTED SESAME SAUCE 250G X 24",
  "RASTO CLASSIC GARLIC SPREAD 200G X 24",
  "RASTO GARLIC SPREAD CHEESE 200G X 12",
  "RASTO GARLIC SPREAD CHEEZY 200G X 24",
  "RASTO HONEY MUSTARD 250G X 24",
  "RASTO LOW FAT MAYONNAISE 470ML X24",
  "RASTO MAYO GARLIC 1KG X 20",
  "RASTO MAYO GARLIC 250G X 24",
  "RASTO MAYO MAX 1KG X 20",
  "RASTO PERI PERI SAUCE HOT 250G X 24",
  "RASTO RANCH SAUCES  1000ML X 20",
  "RASTO RANCH SAUCES  250G X 24",
  "RASTO ROASTED SESAME SAUCE 1000ML X 12",
  "RASTO ROASTED SESAME SAUCE 1000ML X 20",
  "RASTO ROASTED SESAME SAUCE 1000ML X 6",
  "RASTO ROASTED SESAME SAUCE 1KG X 12",
  "RASTO ROASTED SESAME SAUCE 250G X 24",
  "RASTO ROASTED SESAME SAUCE 500ML X 12",
  "RASTO ROASTED SESAME SAUCE 500ML X 24",
  "RASTO BBQ SAUCE 1KG X 20",
  "RASTO BLACK PEPPER SAUCE 1KG X 20",
  "RASTO NACHO CHEESE SAUCE 1KG X 20",
  "RASTO NACHOS CHEESE SAUCE 250G X 12",
  "RASTO NACHO CHEESE SAUCE 250G X 24",
  "RASTO NACHO CHEESE SAUCE 250G X 36",
  "RASTO CHILI SAUCE 1KG X 20",
  "RASTO CHIPOTLE  MAYO 250G X 24",
  "RASTO SPICY JALAPENO NACHO CHEESE SAUCES 250G X 24",
  "RASTO KOREAN SAUCE 1KG X 20",
  "RASTO KOREAN SAUCE 200G X 36",
  "RASTO KOREAN SAUCE 250GX 12",
  "RASTO KOREAN SAUCE 250G X 24",
  "RASTO KOREAN SAUCE 250G X 36",
  "RASTO CARBONARA MUSHROOM PASTA SAUCE 200G X 24",
  "RASTO CARBONARA MUSHROOM PASTA SAUCE 210G X 24",
  "RASTO CARBONARA MUSHROOM PASTA SAUCE 220G X 24",
  "RASTO CARBONARA MUSHROOM PASTA SAUCE 350G X 12",
  "RASTO CARBONARA MUSHROOM PASTA SAUCE 350G X 24",
  "RASTO MUSHROOM PASTA SAUCE 200G X 24",
  "RASTO MUSHROOM PASTA SAUCE 210G X 24",
  "RASTO MUSHROOM PASTA SAUCE 220G X 24",
  "RASTO MUSHROOM TOMATO PASTA SAUCE 350G X 12",
  "RASTO MUSHROOM TOMATO PASTA SAUCE 350G X 24",
  "RASTO TRADITIONAL PASTA SAUCE 200G X 24",
  "RASTO TRADITIONAL PASTA SAUCE 210G X 24",
  "RASTO TRADITIONAL PASTA SAUCE 220G X 24",
  "RASTO TRADITIONAL TOMATO PASTA SAUCE 350G X 12",
  "RASTO TRADITIONAL TOMATO PASTA SAUCE 350G X 24",
  "RASTO THOUSAND ISLAND SAUCE 250G X 24",
  "RASTO TOMATO SAUCE 1KG X 20",
  "RASTO THAI SWEET CHILLI SAUCE 200G X 36",
  "RASTO THOUSAND ISLAND SAUCE 1KG X 20",
  "RASTO TARTAR SAUCE 250G X 24",
  "AGLIO ALIO SEASONING MIX WITH BUTTER OIL 100G X 20",
  "SONGKHLA LIME WATER 1 LITRE X 12",
  "SONGKHLA LIME WATER 500ML X 12",
  "SONGKHLA THAI CHILI PASTE 228G X 24",
  "SONGKHLA THAI CHILI PASTE 3KG X 4",
  "SONGKHLA TOMYAM PUTIH 150G X 36",
  "SONGKHLA TOMYAM PEDAS 150G X 36",
  "SONGKHLA TOMYAM PASTE 150G X 24",
  "SONGKHLA TOMYAM PASTE 200G X 24",
  "SONGKHLA TOMYAM PASTE 200G X 36",
  "SONGKHLA TOMYAM PASTE 227G X 12",
  "SONGKHLA TOMYAM PASTE 454G X 24",
  "SONGKHLA TOMYAM PASTE 4KG X 4",
  "TREVOR'S CREAMY HONEY BLEND 1KG x 12",
  "TREVOR'S CREAMY HONEY BLEND 200G x 24",
  "TREVOR'S CREAMY HONEY BLEND 375G x 24",
  "TREVOR'S CREAMY HONEY BLEND 500G x 24",
  "TREVOR'S CREAMY BLEND HONEY STICKS 7.5G x 100's x 10",
];

export const otObjectives = [
  "Production Catch-up",
  "Maintenance",
  "Cleaning",
  "Changeover",
  "Quality Issue",
  "Trial Run",
  "To complete the day's order",
];