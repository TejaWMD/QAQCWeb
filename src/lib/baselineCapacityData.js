// Reference Baseline Capacity dataset sourced from the Baseline Capacity sheet.
// Used as fallback / enrichment alongside live BaselineCapacity database records
// so Theoretical UPM vs Actual UPM charts and Line UPM baselines always have data.

export const BASELINE_CAPACITY_SEED = [
  { packing_line_code: "Lime water", product_name: "CIK SURI FISH SAUCE 750ml X 12", unit_per_minute: null, pcs_per_carton: 12 },
  { packing_line_code: "Lime water", product_name: "CIK SURI LIME WATER 1L X 12", unit_per_minute: null, pcs_per_carton: 12 },
  { packing_line_code: "Lime water", product_name: "SONGKHLA LIME WATER 1 LITRE X 12", unit_per_minute: null, pcs_per_carton: 12 },
  { packing_line_code: "Lime water", product_name: "SONGKHLA LIME WATER 500ML X 12", unit_per_minute: null, pcs_per_carton: 12 },
  { packing_line_code: "MANUAL", product_name: "CIK SURI ASAM JAWA 5KG X 4", unit_per_minute: null, pcs_per_carton: 4 },
  { packing_line_code: "MANUAL", product_name: "CIK SURI ASAM JAWA 900G+100G x 12", unit_per_minute: null, pcs_per_carton: 12 },
  { packing_line_code: "MANUAL", product_name: "SONGKHLA THAI CHILI PASTE 3KG X 4", unit_per_minute: null, pcs_per_carton: 4 },
  { packing_line_code: "MANUAL", product_name: "SONGKHLA TOMYAM PASTE 4KG X 4", unit_per_minute: null, pcs_per_carton: 4 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "CIK SURI THAI TOMYAM 200G+27G X 24", unit_per_minute: null, pcs_per_carton: 24 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "DUTCHDIP MAYO DRESSING SAUCE 160G X 24", unit_per_minute: 27, pcs_per_carton: 24 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "DUTCHDIP NACHO CHEESE SAUCE 150G X 36", unit_per_minute: 19, pcs_per_carton: 36 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "DUTCHDIP ROASTED SESAME 150G X 24", unit_per_minute: 30, pcs_per_carton: 24 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "DUTCHDIP ROASTED SESAME SAUCE 150G X 36", unit_per_minute: 30, pcs_per_carton: 36 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "DUTCHDIP THOUSAND ISLAND SAUCE 160G X 36", unit_per_minute: 30, pcs_per_carton: 36 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "DUTCHLAND MAYONNAISE SAUCE 160G X 36", unit_per_minute: 27, pcs_per_carton: 36 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "DUTCHLAND NACHO CHEESE SAUCE 150G X 36", unit_per_minute: 19, pcs_per_carton: 36 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "DUTCHLAND NACHO CHEESE SAUCE SPICY 150G X 36", unit_per_minute: 19, pcs_per_carton: 36 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "DUTCHLAND ROASTED SESAME 150G X 36", unit_per_minute: 30, pcs_per_carton: 36 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "DUTCHLAND THOUSAND ISLAND SAUCE 160G X 36", unit_per_minute: 30, pcs_per_carton: 36 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "RASTO CARBONARA MUSHROOM PASTA SAUCE 350G X 24", unit_per_minute: 18, pcs_per_carton: 24 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "RASTO CHIPOTLE SAUCES 250G X 24", unit_per_minute: 16, pcs_per_carton: 24 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "RASTO CREAMY MAYONNAISE 250G X 24", unit_per_minute: 16, pcs_per_carton: 24 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "RASTO CREAMY MAYONNAISE 470ML X24", unit_per_minute: null, pcs_per_carton: 24 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "RASTO DEEP ROASTED SESAME SAUCE 250G X 24", unit_per_minute: 20, pcs_per_carton: 24 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "RASTO HONEY MUSTARD 250G X 24", unit_per_minute: 16, pcs_per_carton: 24 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "RASTO KOREAN SAUCE 250G X 24", unit_per_minute: 20, pcs_per_carton: 24 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "RASTO KOREAN SAUCE 250G X 36", unit_per_minute: 20, pcs_per_carton: 36 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "RASTO KOREAN SAUCE 250GX 12", unit_per_minute: 20, pcs_per_carton: 12 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "RASTO LOW FAT MAYONNAISE 470ML X24", unit_per_minute: null, pcs_per_carton: 24 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "RASTO MAYO GARLIC 250G X 24", unit_per_minute: 16, pcs_per_carton: 24 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "RASTO MUSHROOM TOMATO PASTA SAUCE 350G X 12", unit_per_minute: 18, pcs_per_carton: 12 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "RASTO MUSHROOM TOMATO PASTA SAUCE 350G X 24", unit_per_minute: 18, pcs_per_carton: 24 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "RASTO NACHO CHEESE SAUCE 250G X 24", unit_per_minute: 18, pcs_per_carton: 24 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "RASTO NACHO CHEESE SAUCE 250G X 36", unit_per_minute: 18, pcs_per_carton: 36 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "RASTO NACHOS CHEESE SAUCE 250G X 12", unit_per_minute: 18, pcs_per_carton: 12 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "RASTO PERI PERI SAUCE HOT 250G X 24", unit_per_minute: 16, pcs_per_carton: 24 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "RASTO RANCH SAUCES 250G X 24", unit_per_minute: 16, pcs_per_carton: 24 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "RASTO ROASTED SESAME SAUCE 1000ML X 12", unit_per_minute: null, pcs_per_carton: 12 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "RASTO ROASTED SESAME SAUCE 1000ML X 20", unit_per_minute: null, pcs_per_carton: 20 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "RASTO ROASTED SESAME SAUCE 1000ML X 6", unit_per_minute: null, pcs_per_carton: 6 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "RASTO ROASTED SESAME SAUCE 250G X 24", unit_per_minute: 20, pcs_per_carton: 24 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "RASTO ROASTED SESAME SAUCE 500ML X 12", unit_per_minute: null, pcs_per_carton: 12 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "RASTO ROASTED SESAME SAUCE 500ML X 24", unit_per_minute: null, pcs_per_carton: 24 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "RASTO SPICY JALAPENO NACHO CHEESE SAUCES 250G X 24", unit_per_minute: 18, pcs_per_carton: 24 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "RASTO TARTAR SAUCE 250G X 24", unit_per_minute: 16, pcs_per_carton: 24 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "RASTO THOUSAND ISLAND SAUCE 250G X 24", unit_per_minute: 18, pcs_per_carton: 24 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "RASTO TRADITIONAL TOMATO PASTA SAUCE 350G X 12", unit_per_minute: 18, pcs_per_carton: 12 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "RASTO TRADITIONAL TOMATO PASTA SAUCE 350G X 24", unit_per_minute: 18, pcs_per_carton: 24 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "SONGKHLA THAI CHILI PASTE 228G X 24", unit_per_minute: null, pcs_per_carton: 24 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "SONGKHLA TOMYAM PASTE 227G X 12", unit_per_minute: null, pcs_per_carton: 12 },
  { packing_line_code: "Mixed (Hot Sauce and Mayo Line)", product_name: "SONGKHLA TOMYAM PASTE 454G X 24", unit_per_minute: null, pcs_per_carton: 24 },
  { packing_line_code: "Others", product_name: "TREVOR'S CREAMY BLEND HONEY STICKS 7.5G x 100's x 10", unit_per_minute: null, pcs_per_carton: 1000 },
  { packing_line_code: "Paste/ Cup Sealer", product_name: "CIK SURI ASAM JAWA 150G X 24", unit_per_minute: 24, pcs_per_carton: 24 },
  { packing_line_code: "Paste/ Cup Sealer", product_name: "CIK SURI ASAM JAWA XTRA 200G x 24", unit_per_minute: 24, pcs_per_carton: 24 },
  { packing_line_code: "Paste/ Cup Sealer", product_name: "CIK SURI ASAM JAWA XTRA 200G x 36", unit_per_minute: 24, pcs_per_carton: 36 },
  { packing_line_code: "Paste/ Cup Sealer", product_name: "CIK SURI CILI GILING 6IN1 150G X 24", unit_per_minute: 24, pcs_per_carton: 24 },
  { packing_line_code: "Paste/ Cup Sealer", product_name: "CIK SURI CILI GILING KAMPUNG 3IN1 150G X 24", unit_per_minute: 24, pcs_per_carton: 24 },
  { packing_line_code: "Paste/ Cup Sealer", product_name: "CIK SURI PES BAWANG PUTIH 200G X 24", unit_per_minute: 24, pcs_per_carton: 24 },
  { packing_line_code: "Paste/ Cup Sealer", product_name: "CIK SURI PES BAWANG PUTIH 200G x 36", unit_per_minute: 24, pcs_per_carton: 36 },
  { packing_line_code: "Paste/ Cup Sealer", product_name: "CIK SURI PES HALIA 200G X 24", unit_per_minute: 24, pcs_per_carton: 24 },
  { packing_line_code: "Paste/ Cup Sealer", product_name: "CIK SURI PES HALIA 200G X 36", unit_per_minute: 24, pcs_per_carton: 36 },
  { packing_line_code: "Paste/ Cup Sealer", product_name: "OEM ES ASAM JAWA XTRA 200G x 24", unit_per_minute: 24, pcs_per_carton: 24 },
  { packing_line_code: "Paste/ Cup Sealer", product_name: "SONGKHLA TOMYAM PASTE 150G X 24", unit_per_minute: 24, pcs_per_carton: 24 },
  { packing_line_code: "Paste/ Cup Sealer", product_name: "SONGKHLA TOMYAM PASTE 200G X 24", unit_per_minute: 24, pcs_per_carton: 24 },
  { packing_line_code: "Paste/ Cup Sealer", product_name: "SONGKHLA TOMYAM PASTE 200G X 36", unit_per_minute: 24, pcs_per_carton: 36 },
  { packing_line_code: "Paste/ Cup Sealer", product_name: "SONGKHLA TOMYAM PEDAS 150G X 36", unit_per_minute: 24, pcs_per_carton: 36 },
  { packing_line_code: "Paste/ Cup Sealer", product_name: "SONGKHLA TOMYAM PUTIH 150G X 36", unit_per_minute: 24, pcs_per_carton: 36 },
  { packing_line_code: "Paste/ Cup Sealer", product_name: "AGLIO ALIO SEASONING MIX WITH BUTTER OIL 100G X 20", unit_per_minute: null, pcs_per_carton: 20 },
  { packing_line_code: "Paste/ Cup Sealer", product_name: "RASTO CARBONARA MUSHROOM PASTA SAUCE 200G X 24 // 220G X 24", unit_per_minute: 20, pcs_per_carton: 24 },
  { packing_line_code: "Paste/ Cup Sealer", product_name: "RASTO MUSHROOM PASTA SAUCE 200G X 24 // 220G X 24", unit_per_minute: 20, pcs_per_carton: 24 },
  { packing_line_code: "Paste/ Cup Sealer", product_name: "RASTO TRADITIONAL PASTA SAUCE 200G X 24 // 220G X 24", unit_per_minute: 20, pcs_per_carton: 24 },
  { packing_line_code: "Sauce & Paste", product_name: "CIK SURI CILI GILING 6IN1 200G X 24", unit_per_minute: 16, pcs_per_carton: 24 },
  { packing_line_code: "Sauce & Paste", product_name: "CIK SURI CILI GILING 6IN1 350G X 24", unit_per_minute: 14, pcs_per_carton: 24 },
  { packing_line_code: "Sauce & Paste", product_name: "CIK SURI CILI GILING KAMPUNG 1KG X 20", unit_per_minute: null, pcs_per_carton: 20 },
  { packing_line_code: "Sauce & Paste", product_name: "CIK SURI CILI GILING KAMPUNG 200G X 24", unit_per_minute: 16, pcs_per_carton: 24 },
  { packing_line_code: "Sauce & Paste", product_name: "CIK SURI CILI GILING KAMPUNG 350G X 24", unit_per_minute: 14, pcs_per_carton: 24 },
  { packing_line_code: "Sauce & Paste", product_name: "RASTO BBQ SAUCE 1KG X 20", unit_per_minute: 15, pcs_per_carton: 20 },
  { packing_line_code: "Sauce & Paste", product_name: "RASTO BLACK PEPPER SAUCE 1KG X 20", unit_per_minute: 15, pcs_per_carton: 20 },
  { packing_line_code: "Sauce & Paste", product_name: "RASTO CHILI SAUCE 1KG X 20", unit_per_minute: 15, pcs_per_carton: 20 },
  { packing_line_code: "Sauce & Paste", product_name: "RASTO KOREAN SAUCE 1KG X 20", unit_per_minute: 12, pcs_per_carton: 20 },
  { packing_line_code: "Sauce & Paste", product_name: "RASTO MAYO MAX 1KG X 20", unit_per_minute: null, pcs_per_carton: 20 },
  { packing_line_code: "Sauce & Paste", product_name: "RASTO NACHO CHEESE SAUCE 1KG X 20", unit_per_minute: 13, pcs_per_carton: 20 },
  { packing_line_code: "Sauce & Paste", product_name: "RASTO RANCH SAUCES 1000ML X 20", unit_per_minute: null, pcs_per_carton: 20 },
  { packing_line_code: "Sauce & Paste", product_name: "RASTO TOMATO SAUCE 1KG X 20", unit_per_minute: 15, pcs_per_carton: 20 },
  { packing_line_code: "Perencah", product_name: "CIK SURI PES NASI GORENG CINA MUSLIM 2S X 30G", unit_per_minute: null, pcs_per_carton: 0 },
  { packing_line_code: "Perencah", product_name: "CIK SURI PES NASI GORENG CINA MUSLIM 30G X 30", unit_per_minute: null, pcs_per_carton: 30 },
  { packing_line_code: "Perencah", product_name: "CIK SURI PES NASI GORENG KAMPUNG KLASIK 2S X 30G", unit_per_minute: null, pcs_per_carton: 0 },
  { packing_line_code: "Perencah", product_name: "CIK SURI PES NASI GORENG KAMPUNG KLASIK 30G X 30", unit_per_minute: null, pcs_per_carton: 30 },
  { packing_line_code: "Perencah", product_name: "CIK SURI PES PERENCAH ASAM JAWA EXTRA 40G X 30", unit_per_minute: null, pcs_per_carton: 30 },
  { packing_line_code: "Perencah", product_name: "CIK SURI PES PERENCAH BIHUN GORENG 2S X 30G", unit_per_minute: null, pcs_per_carton: 0 },
  { packing_line_code: "Perencah", product_name: "CIK SURI PES PERENCAH BIHUN GORENG 30G X 30", unit_per_minute: null, pcs_per_carton: 30 },
  { packing_line_code: "Perencah", product_name: "CIK SURI PES PERENCAH THAI TOMYAM 2S X 40G", unit_per_minute: null, pcs_per_carton: 0 },
  { packing_line_code: "Perencah", product_name: "CIK SURI PES PERENCAH THAI TOMYAM 40G X 30", unit_per_minute: null, pcs_per_carton: 30 },
  { packing_line_code: "Seasoning", product_name: "CIK SURI CHICKEN STOCK 100G X 14 X 4", unit_per_minute: 18, pcs_per_carton: 56 },
  { packing_line_code: "Seasoning", product_name: "CIK SURI CHICKEN STOCK 1kg x 20", unit_per_minute: 12, pcs_per_carton: 20 },
  { packing_line_code: "Seasoning", product_name: "CIK SURI MESTI SEDAP (100G X 14 X 2)", unit_per_minute: 18, pcs_per_carton: 28 },
  { packing_line_code: "Seasoning", product_name: "CIK SURI MESTI SEDAP (100G X 14 X 4)", unit_per_minute: 18, pcs_per_carton: 56 },
  { packing_line_code: "Seasoning", product_name: "CIK SURI MESTI SEDAP 1KG X 20", unit_per_minute: 12, pcs_per_carton: 20 },
  { packing_line_code: "Spread", product_name: "RASTO CLASSIC GARLIC SPREAD 200G X 24", unit_per_minute: null, pcs_per_carton: 24 },
  { packing_line_code: "Spread", product_name: "RASTO GARLIC SPREAD CHEESE 200G X 12", unit_per_minute: null, pcs_per_carton: 12 },
  { packing_line_code: "Spread", product_name: "RASTO GARLIC SPREAD CHEEZY 200G X 24", unit_per_minute: null, pcs_per_carton: 24 },
  { packing_line_code: "Syrup Line", product_name: "ESBERG HONEY BLEND 1KG X 12", unit_per_minute: null, pcs_per_carton: 12 },
  { packing_line_code: "Syrup Line", product_name: "ESBERG HONEY BLEND 380G X 24", unit_per_minute: null, pcs_per_carton: 24 },
  { packing_line_code: "Syrup Line", product_name: "MONT SWITZERLAND BUTTERSCOTCH 375ML X 12", unit_per_minute: null, pcs_per_carton: 12 },
  { packing_line_code: "Syrup Line", product_name: "MONT SWITZERLAND BUTTERSCOTCH 750ML X 12", unit_per_minute: null, pcs_per_carton: 12 },
  { packing_line_code: "Syrup Line", product_name: "MONT SWITZERLAND CARAMEL 375ML X 12", unit_per_minute: null, pcs_per_carton: 12 },
  { packing_line_code: "Syrup Line", product_name: "MONT SWITZERLAND CARAMEL 750ML X 12", unit_per_minute: null, pcs_per_carton: 12 },
  { packing_line_code: "Syrup Line", product_name: "MONT SWITZERLAND COCONUT 375ML X 12", unit_per_minute: null, pcs_per_carton: 12 },
  { packing_line_code: "Syrup Line", product_name: "MONT SWITZERLAND COCONUT 750ML X 12", unit_per_minute: null, pcs_per_carton: 12 },
  { packing_line_code: "Syrup Line", product_name: "MONT SWITZERLAND FRENCH VANILLA 375ML X 12", unit_per_minute: null, pcs_per_carton: 12 },
  { packing_line_code: "Syrup Line", product_name: "MONT SWITZERLAND FRENCH VANILLA 750ML X 12", unit_per_minute: null, pcs_per_carton: 12 },
  { packing_line_code: "Syrup Line", product_name: "MONT SWITZERLAND HAZELNUT 375ML X 12", unit_per_minute: null, pcs_per_carton: 12 },
  { packing_line_code: "Syrup Line", product_name: "MONT SWITZERLAND HAZELNUT 750ML X 12", unit_per_minute: null, pcs_per_carton: 12 },
  { packing_line_code: "Syrup Line", product_name: "MONT SWITZERLAND MACADEMIA 375ML X 12", unit_per_minute: null, pcs_per_carton: 12 },
  { packing_line_code: "Syrup Line", product_name: "MONT SWITZERLAND MACADEMIA 750ML X 12", unit_per_minute: null, pcs_per_carton: 12 },
  { packing_line_code: "Syrup Line", product_name: "MONT SWITZERLAND SALTED CARAMEL 375ML X 12", unit_per_minute: null, pcs_per_carton: 12 },
  { packing_line_code: "Syrup Line", product_name: "MONT SWITZERLAND SALTED CARAMEL 750ML X 12", unit_per_minute: null, pcs_per_carton: 12 },
  { packing_line_code: "Syrup Line", product_name: "MONT SWITZERLAND SUGAR CANE 375ML X 12", unit_per_minute: null, pcs_per_carton: 12 },
  { packing_line_code: "Syrup Line", product_name: "MONT SWITZERLAND SUGAR CANE 750ML X 12", unit_per_minute: null, pcs_per_carton: 12 },
  { packing_line_code: "Syrup Line", product_name: "MONT SWITZERLAND TOFFEE 375ML X 12", unit_per_minute: null, pcs_per_carton: 12 },
  { packing_line_code: "Syrup Line", product_name: "MONT SWITZERLAND TOFFEE 750ML X 12", unit_per_minute: null, pcs_per_carton: 12 },
  { packing_line_code: "Syrup Line", product_name: "MONT SWITZERLAND VANILLA 375ML X 12", unit_per_minute: null, pcs_per_carton: 12 },
  { packing_line_code: "Syrup Line", product_name: "MONT SWITZERLAND VANILLA 750ML X 12", unit_per_minute: null, pcs_per_carton: 12 },
  { packing_line_code: "Syrup Line", product_name: "TREVOR'S CREAMY HONEY BLEND 1KG x 12", unit_per_minute: null, pcs_per_carton: 12 },
  { packing_line_code: "Syrup Line", product_name: "TREVOR'S CREAMY HONEY BLEND 200G x 24", unit_per_minute: null, pcs_per_carton: 24 },
  { packing_line_code: "Syrup Line", product_name: "TREVOR'S CREAMY HONEY BLEND 375G x 24", unit_per_minute: null, pcs_per_carton: 24 },
  { packing_line_code: "Syrup Line", product_name: "TREVOR'S CREAMY HONEY BLEND 500G x 24", unit_per_minute: null, pcs_per_carton: 24 },
  { packing_line_code: "Others", product_name: "PAPADAM SURI BULAT 100G X 10's X 20", unit_per_minute: null, pcs_per_carton: 200 },
];

export const BASELINE_PACKAGING_LINES = Array.from(
  new Set(BASELINE_CAPACITY_SEED.map((r) => r.packing_line_code).filter(Boolean))
);

export function normalizeProductKey(name) {
  return String(name || "")
    .toUpperCase()
    .replace(/×/g, "X")
    .replace(/\s*X\s*/g, " X ")
    .replace(/\s+/g, " ")
    .trim();
}

function expandVariants(name) {
  const raw = String(name || "").trim();
  if (!raw) return [];
  if (!raw.includes("//")) return [raw];
  // e.g. "RASTO CARBONARA MUSHROOM PASTA SAUCE 200G X 24 // 220G X 24"
  const parts = raw.split("//").map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return [raw];
  const basePrefix = parts[0].replace(/\s+\d+(?:\.\d+)?\s*(?:G|KG|ML|L)\s*[xX×]\s*\d+\s*$/i, "").trim();
  const out = [raw, parts[0]];
  for (let i = 1; i < parts.length; i += 1) {
    out.push(basePrefix ? `${basePrefix} ${parts[i]}` : parts[i]);
  }
  return out;
}

function addEntryToMap(map, productName, upm, line) {
  const rate = Number(upm);
  if (!(rate > 0)) return;
  for (const variant of expandVariants(productName)) {
    const key = normalizeProductKey(variant);
    if (!key) continue;
    map.set(key, { upm: rate, line: line || "", product_name: variant });
    // Also index compact key (ignoring parentheses & spaces around X) for fuzzy matching
    const compact = key.replace(/[()]/g, "").replace(/\s+/g, " ").trim();
    if (compact && !map.has(compact)) {
      map.set(compact, { upm: rate, line: line || "", product_name: variant });
    }
  }
}

export function buildTheoreticalUpmMap(dbRows = []) {
  const map = new Map();
  // 1. Seed with attached Baseline Capacity sheet values
  for (const row of BASELINE_CAPACITY_SEED) {
    if (row.unit_per_minute > 0) {
      addEntryToMap(map, row.product_name, row.unit_per_minute, row.packing_line_code);
    }
  }
  // 2. Override / enrich with live BaselineCapacity database records
  for (const row of Array.isArray(dbRows) ? dbRows : []) {
    const directUpm = Number(row?.unit_per_minute);
    const derivedUpm = Number(row?.theoretical_uph) > 0 ? Number(row.theoretical_uph) / 60 : 0;
    const upm = directUpm > 0 ? directUpm : derivedUpm;
    if (upm > 0 && row?.product_name) {
      addEntryToMap(map, row.product_name, upm, row.packing_line_code);
    }
  }
  return map;
}

export function lookupTheoreticalUpm(productName, upmMap) {
  if (!productName || !upmMap) return null;
  const key = normalizeProductKey(productName);
  if (!key) return null;
  const direct = upmMap.get(key);
  if (direct) return direct.upm;

  // Strip leading numeric customer prefix like "99 " (e.g., "99 SONGKHLA ..." -> "SONGKHLA ...")
  const withoutPrefix = key.replace(/^\d+\s+/, "");
  if (withoutPrefix !== key && upmMap.has(withoutPrefix)) {
    return upmMap.get(withoutPrefix).upm;
  }

  // Strip parentheses and retry
  const compact = withoutPrefix.replace(/[()]/g, "").replace(/\s+/g, " ").trim();
  if (upmMap.has(compact)) return upmMap.get(compact).upm;

  // Handle minor singular/plural differences (e.g. "SAUCE" vs "SAUCES", "NACHO" vs "NACHOS", "CHIPOTLE MAYO" vs "CHIPOTLE SAUCES")
  const singular = compact.replace(/\bSAUCES\b/g, "SAUCE").replace(/\bNACHOS\b/g, "NACHO");
  for (const [k, val] of upmMap.entries()) {
    const kNorm = k.replace(/[()]/g, "").replace(/\bSAUCES\b/g, "SAUCE").replace(/\bNACHOS\b/g, "NACHO");
    if (kNorm === singular) return val.upm;
  }

  return null;
}
