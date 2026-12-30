// Shared logic for the Yield & Loss module: settings, role gates, the yield maths,
// the packaging waste comparison, residual product loss and the giveaway calculations.
// Data is reused from Batch Records, Production Orders (Schedule), Goods Issued,
// Packaging Stock, Product Master and Daily Packaging Data rather than duplicated.
import { base44 } from "@/api/base44Client";
import { actingUserName, appRoleOf, canAccess, isEffectiveAdmin } from "@/lib/permissions";
import { eventStamp } from "@/lib/warehouse";
import { num } from "@/lib/planning";
import { pcsPerCarton as parsePcsPerCarton } from "@/lib/packingConfig";
import { productDisplayName } from "@/lib/productMaster";

const upper = (v) => (v || "").trim().toUpperCase();

export const YIELD_SETTINGS_KEY = "yield_loss";
export const DISPOSITIONS = ["Reused in new batch", "Reprocessed", "Downgraded / sold as B-grade", "Discarded"];
export const SHIFTS = ["Morning", "Night"];
export const DEFAULT_WASTE_REASONS = ["Changeover", "Jam", "Misprint", "Damaged roll", "Setup", "Other"];
export const DEFAULT_REWORK_REASONS = ["Off-spec viscosity", "Overfill", "Label error", "Machine start-up", "Power interruption", "Expired material", "Other"];
export const DEFAULT_SETTINGS = {
  id: "",
  yield_tolerance_pct: 1.5,
  packaging_waste_threshold_pct: 3,
  max_rework_pct: 2,
  waste_reasons: DEFAULT_WASTE_REASONS,
  rework_reasons: DEFAULT_REWORK_REASONS,
};

// ---- roles -----------------------------------------------------------------
const role = (user) => appRoleOf(user);
// Production staff enter the data, supervisors verify it, QA and Admin own the settings.
export const canEnterYieldLoss = (user) =>
  isEffectiveAdmin(user) ||
  canAccess(user, "yield_loss") ||
  ["manager", "supervisor", "operator", "qa_officer"].includes(role(user));
export const canVerifyYieldLoss = (user) =>
  isEffectiveAdmin(user) || ["manager", "supervisor", "qa_officer"].includes(role(user));
export const canApproveRework = (user) =>
  isEffectiveAdmin(user) || ["qa_officer", "manager"].includes(role(user));
export const canEditYieldSettings = (user) =>
  isEffectiveAdmin(user) || ["qa_officer", "manager"].includes(role(user));

// A verifier can never be the person who entered the record.
export const canVerifyRecord = (user, record) =>
  canVerifyYieldLoss(user) && record?.status !== "Verified" && record?.owner_id !== user?.id;

// ---- settings --------------------------------------------------------------
const cleanList = (value, fallback) =>
  Array.isArray(value) && value.length ? value.map((v) => String(v).trim()).filter(Boolean) : fallback;

export const loadYieldSettings = async () => {
  const page = await base44.entities.YieldLossSettings.filter({ key: YIELD_SETTINGS_KEY }, { limit: 1 });
  const doc = (page.items || [])[0] || {};
  return {
    id: doc.id || "",
    yield_tolerance_pct: doc.yield_tolerance_pct == null ? DEFAULT_SETTINGS.yield_tolerance_pct : num(doc.yield_tolerance_pct),
    packaging_waste_threshold_pct:
      doc.packaging_waste_threshold_pct == null ? DEFAULT_SETTINGS.packaging_waste_threshold_pct : num(doc.packaging_waste_threshold_pct),
    max_rework_pct: doc.max_rework_pct == null ? DEFAULT_SETTINGS.max_rework_pct : num(doc.max_rework_pct),
    waste_reasons: cleanList(doc.waste_reasons, DEFAULT_WASTE_REASONS),
    rework_reasons: cleanList(doc.rework_reasons, DEFAULT_REWORK_REASONS),
  };
};

export const saveYieldSettings = async ({ settings, user }) => {
  const payload = {
    key: YIELD_SETTINGS_KEY,
    yield_tolerance_pct: num(settings.yield_tolerance_pct),
    packaging_waste_threshold_pct: num(settings.packaging_waste_threshold_pct),
    max_rework_pct: num(settings.max_rework_pct),
    waste_reasons: cleanList(settings.waste_reasons, DEFAULT_WASTE_REASONS),
    rework_reasons: cleanList(settings.rework_reasons, DEFAULT_REWORK_REASONS),
    updated_by: actingUserName(user),
  };
  if (settings.id) return base44.entities.YieldLossSettings.update(settings.id, payload);
  const existingPage = await base44.entities.YieldLossSettings.filter({ key: YIELD_SETTINGS_KEY }, { limit: 1, throwOnError: true });
  const existingId = (existingPage.items || [])[0]?.id;
  if (existingId) return base44.entities.YieldLossSettings.update(existingId, payload);
  return base44.entities.YieldLossSettings.create(payload);
};

// ---- loaders ---------------------------------------------------------------
const activeRows = (rows) => (Array.isArray(rows) ? rows.filter((r) => !r?.deleted) : []);

export const loadBatchYields = async ({ throwOnError = false } = {}) => {
  try {
    const rows = await base44.entities.BatchYield.list({ sort: "-shift_date", limit: 1500, throwOnError });
    return activeRows(rows);
  } catch (err) {
    if (throwOnError) throw err;
    return [];
  }
};
export const loadPackagingWastes = async ({ throwOnError = false } = {}) => {
  try {
    const rows = await base44.entities.PackagingWaste.list({ sort: "-waste_date", limit: 1500, throwOnError });
    return activeRows(rows);
  } catch (err) {
    if (throwOnError) throw err;
    return [];
  }
};
export const loadFillChecks = async ({ throwOnError = false } = {}) => {
  try {
    const rows = await base44.entities.FillCheck.list({ sort: "-created_date", limit: 1500, throwOnError });
    return activeRows(rows);
  } catch (err) {
    if (throwOnError) throw err;
    return [];
  }
};
export const loadReworks = async ({ throwOnError = false } = {}) => {
  try {
    const rows = await base44.entities.ReworkRecord.list({ sort: "-rework_date", limit: 1500, throwOnError });
    return activeRows(rows);
  } catch (err) {
    if (throwOnError) throw err;
    return [];
  }
};
export const loadIssues = async ({ throwOnError = false } = {}) => {
  try {
    const rows = await base44.entities.PackagingMovement.list({ sort: "-created_date", limit: 2000, throwOnError });
    return activeRows(rows);
  } catch (err) {
    if (throwOnError) throw err;
    return [];
  }
};
const inFlightLists = new Map();
const cachedLists = new Map();
const LIST_CACHE_TTL_MS = 5000;

export const invalidateYieldLossCache = () => {
  cachedLists.clear();
};

const dedupedList = (key, fetcher, { force = false, throwOnError = false } = {}) => {
  if (!force) {
    const cached = cachedLists.get(key);
    if (cached && Date.now() - cached.at < LIST_CACHE_TTL_MS) {
      return Promise.resolve(cached.rows);
    }
    if (inFlightLists.has(key)) return inFlightLists.get(key);
  }
  const promise = fetcher()
    .then((rows) => {
      const cleaned = activeRows(rows);
      if (!rows?.error) {
        cachedLists.set(key, { rows: cleaned, at: Date.now() });
      }
      return cleaned;
    })
    .catch((err) => {
      if (throwOnError) throw err;
      return [];
    })
    .finally(() => {
      inFlightLists.delete(key);
    });
  inFlightLists.set(key, promise);
  return promise;
};

export const loadShiftEntries = (opts = {}) =>
  dedupedList("ShiftLog", () => base44.entities.ShiftLog.list({ sort: "-shift_date", limit: 1500, throwOnError: Boolean(opts?.throwOnError) }), opts);
export const loadOperationLogs = (opts = {}) =>
  dedupedList("OperationLog", () => base44.entities.OperationLog.list({ sort: "-ot_date", limit: 1500, throwOnError: Boolean(opts?.throwOnError) }), opts);

// Normalize batch key so legacy DDMMYYYY codes (e.g. DSJ29102026A) match DDMMYY (DSJ291026A)
const normBatchKey = (v) => {
  const clean = String(v || "").trim().toUpperCase().replace(/\s+/g, "");
  if (!clean) return "";
  const m = clean.match(/^([A-Z0-9-]{2,8}?)(\d{2})(\d{2})20(\d{2})([A-Z]{1,3})?$/);
  if (m) return `${m[1]}${m[2]}${m[3]}${m[4]}${m[5] || ""}`;
  return clean;
};

// Auto-calculate Residual Product Loss (product retained in tanks, pipes, and equipment)
// by matching Production Orders against Daily Packaging Data (ShiftLog / OperationLog)
// using the same batch number:
// - Planned Qty from Production Order (kg) = Product Master batch_output_kg × batches
// - Planned Qty from Daily Packaging Data (kg) = Net filling per unit (kg) × Planned Qty (pcs)
// - Actual Qty from Daily Packaging Data (kg) = Net filling per unit (kg) × Actual Qty (pcs)
// - Loss (kg) = Actual Qty from Daily Packaging Data (kg) − Planned Qty from Production Order (kg)
export const computeResidualProductLoss = ({
  orders = [],
  shiftLogs = [],
  operationLogs = [],
  products = [],
} = {}) => {
  const productById = new Map();
  const productByCode = new Map();
  const productByName = new Map();
  (products || []).forEach((p) => {
    if (p?.id) productById.set(p.id, p);
    if (p?.product_code) productByCode.set(upper(p.product_code), p);
    if (p?.product_name) productByName.set(upper(p.product_name), p);
    if (p?.product_name_original) productByName.set(upper(p.product_name_original), p);
    const dn = productDisplayName(p);
    if (dn) productByName.set(upper(dn), p);
  });

  const resolveProduct = ({ product_id, product_code, product_name }) =>
    (product_id && productById.get(product_id)) ||
    (product_code && productByCode.get(upper(product_code))) ||
    (product_name && productByName.get(upper(product_name))) ||
    null;

  // Net filling per single unit (kg/pc) from Product Master (net_weight_kg),
  // falling back to target_net_weight_g, net_filling_kg / carton_size, or size/name parsing.
  const unitNetFillingKgFor = (product, fallbackPpc = 0, fallbackName = "") => {
    const directKg = num(product?.net_weight_kg);
    if (directKg > 0) return directKg;
    const targetG = num(product?.target_net_weight_g);
    if (targetG > 0) return targetG / 1000;
    const directCartonFillKg = num(product?.net_filling_kg);
    const cs =
      num(product?.carton_size) ||
      num(fallbackPpc) ||
      num(parsePcsPerCarton(product?.product_name || fallbackName)) ||
      0;
    if (directCartonFillKg > 0 && cs > 0) {
      return Math.round((directCartonFillKg / cs) * 100000) / 100000;
    }
    const sizeVal = num(product?.size_value);
    const sizeUnit = upper(product?.size_unit);
    if (sizeVal > 0 && sizeUnit) {
      if (["G", "GM", "GR", "ML", "MLS"].includes(sizeUnit)) return sizeVal / 1000;
      if (["KG", "KGS", "L", "LT", "LTR", "LITRE", "LITER"].includes(sizeUnit)) return sizeVal;
    }
    const text = [product?.product_name, product?.display_name, fallbackName].filter(Boolean).join(" ");
    // Handle composite weights like "900G+100G" or "200G+27G"
    const plusMatch = text.match(/(\d+(?:\.\d+)?)\s*(G|GM|KG|ML|L|LITRE|LITER)\s*\+\s*(\d+(?:\.\d+)?)\s*(G|GM|KG|ML|L|LITRE|LITER)/i);
    if (plusMatch) {
      const toKg = (val, u) => (/^(KG|L|LITRE|LITER)$/i.test(u) ? Number(val) : Number(val) / 1000);
      return toKg(plusMatch[1], plusMatch[2]) + toKg(plusMatch[3], plusMatch[4]);
    }
    const singleMatch = text.match(/(\d+(?:\.\d+)?)\s*(KG|KGS|GM|G|ML|MLS|LITRE|LITER|LTR|LT|L)(?:\b|[^A-Z])/i);
    if (singleMatch) {
      const val = Number(singleMatch[1]);
      const u = singleMatch[2].toUpperCase();
      if (val > 0) {
        if (["KG", "KGS", "LITRE", "LITER", "LTR", "LT", "L"].includes(u)) return val;
        if (["G", "GM", "ML", "MLS"].includes(u)) return val / 1000;
      }
    }
    return 0;
  };

  // 1. Planned output & batch count per batch number from Production Orders
  const plannedMap = new Map();
  (orders || [])
    .filter((o) => !o?.deleted && o?.status !== "Cancelled")
    .forEach((o) => {
      const codes = Array.isArray(o.batch_codes) ? o.batch_codes.filter(Boolean) : [];
      if (!codes.length) return;
      const totalCartons = num(o.quantity_cartons);
      const perOccurrenceCartons = totalCartons > 0 ? totalCartons / codes.length : num(o.batch_cartons);
      const orderBatches = num(o.batches) || 1;
      const perOccurrenceBatches = codes.length === 1 ? orderBatches : (orderBatches / codes.length);
      const product = resolveProduct(o);
      const plannedDate = String(o.planned_start || o.due_date || "").slice(0, 10);

      codes.forEach((rawCode) => {
        const key = normBatchKey(rawCode);
        if (!key) return;
        const entry = plannedMap.get(key) || {
          batch_number: String(rawCode).trim().toUpperCase(),
          order_numbers: new Set(),
          planned_cartons: 0,
          scheduled_batches: 0,
          planned_date: plannedDate,
          product_id: o.product_id || product?.id || "",
          product_code: o.product_code || product?.product_code || "",
          product_name: o.product_name || product?.product_name || "",
          display_name: productDisplayName(product) || o.product_name || "",
          order_status: o.status || "",
          product,
        };
        if (o.order_number) entry.order_numbers.add(o.order_number);
        entry.planned_cartons += perOccurrenceCartons;
        entry.scheduled_batches += perOccurrenceBatches;
        if (!entry.planned_date && plannedDate) entry.planned_date = plannedDate;
        if (!entry.product && product) entry.product = product;
        plannedMap.set(key, entry);
      });
    });

  // 2. Planned Qty (pcs) and Actual Qty (pcs) per batch number from Daily Packaging Data
  // Deduplicate OperationLog rows already mirrored from ShiftLog via session_id.
  const seenSessions = new Set();
  const packagingRows = [];
  (shiftLogs || []).forEach((s) => {
    if (s?.session_id) seenSessions.add(String(s.session_id));
    if (normBatchKey(s?.batch_number)) {
      const ppc = num(s.pcs_per_carton);
      const plannedPcs = num(s.planned_qty) || (num(s.planned_cartons) * ppc);
      packagingRows.push({
        source: "ShiftLog",
        batch_number: String(s.batch_number).trim().toUpperCase(),
        planned_pcs: plannedPcs,
        actual_pcs: num(s.actual_output),
        rejected_pcs: num(s.rejected_qty),
        pcs_per_carton: ppc,
        shift_date: String(s.shift_date || "").slice(0, 10),
        shift_type: s.shift_type || "",
        product_name: s.product_name || "",
      });
    }
  });
  (operationLogs || []).forEach((op) => {
    if (op?.session_id && seenSessions.has(String(op.session_id))) return;
    if (normBatchKey(op?.batch_number)) {
      const ppc = num(op.pcs_per_carton);
      const plannedPcs = num(op.planned_ot_qty) || (num(op.planned_cartons) * ppc);
      packagingRows.push({
        source: "OperationLog",
        batch_number: String(op.batch_number).trim().toUpperCase(),
        planned_pcs: plannedPcs,
        actual_pcs: num(op.actual_good_output),
        rejected_pcs: num(op.rejected_wasted_qty),
        pcs_per_carton: ppc,
        shift_date: String(op.ot_date || op.shift_date || "").slice(0, 10),
        shift_type: op.shift_type || "",
        product_name: op.product_name || op.product_sku || "",
      });
    }
  });

  const actualMap = new Map();
  packagingRows.forEach((row) => {
    const key = normBatchKey(row.batch_number);
    if (!key) return;
    const planned = plannedMap.get(key);
    const product = planned?.product || resolveProduct({ product_name: row.product_name });
    const ppc =
      num(row.pcs_per_carton) ||
      num(product?.carton_size) ||
      num(parsePcsPerCarton(row.product_name || planned?.product_name)) ||
      0;
    const cartons = ppc > 0 ? row.actual_pcs / ppc : 0;

    const entry = actualMap.get(key) || {
      batch_number: row.batch_number,
      actual_cartons: 0,
      planned_pcs: 0,
      actual_pcs: 0,
      rejected_pcs: 0,
      pcs_per_carton: ppc,
      log_count: 0,
      latest_date: row.shift_date,
      shifts: new Set(),
      product_name: row.product_name,
      product,
    };
    entry.actual_cartons += cartons;
    entry.planned_pcs += row.planned_pcs;
    entry.actual_pcs += row.actual_pcs;
    entry.rejected_pcs += row.rejected_pcs;
    entry.log_count += 1;
    if (row.shift_date && (!entry.latest_date || row.shift_date > entry.latest_date)) {
      entry.latest_date = row.shift_date;
    }
    if (row.shift_type) entry.shifts.add(row.shift_type);
    if (!entry.product && product) entry.product = product;
    actualMap.set(key, entry);
  });

  // 3. Join by batch number
  const allKeys = new Set([...plannedMap.keys(), ...actualMap.keys()]);
  const rows = [];
  allKeys.forEach((key) => {
    const planned = plannedMap.get(key) || null;
    const actual = actualMap.get(key) || null;
    const product = planned?.product || actual?.product || null;

    const plannedCartons = Math.round(num(planned?.planned_cartons) * 100) / 100;
    const actualCartons = Math.round(num(actual?.actual_cartons) * 100) / 100;
    const scheduledBatches = Math.round(num(planned?.scheduled_batches) * 100) / 100;
    const batchOutputKg = num(product?.batch_output_kg);

    const fallbackName = planned?.product_name || actual?.product_name || "";
    const fallbackPpc = actual?.pcs_per_carton || num(product?.carton_size) || 0;
    const unitNetFillingKg = unitNetFillingKgFor(product, fallbackPpc, fallbackName);

    const plannedPcs = Math.round(num(actual?.planned_pcs));
    const actualPcs = Math.round(num(actual?.actual_pcs));

    // Planned Qty from Production order (KG): Product Master batch_output_kg × batches
    const plannedOrderKg =
      planned && batchOutputKg > 0 && scheduledBatches > 0
        ? Math.round(batchOutputKg * scheduledBatches * 100) / 100
        : 0;

    // Planned Qty from Daily Packaging Data (KG): Net filling per unit (kg) × Planned Qty (pcs)
    const plannedPackagingKg =
      actual && unitNetFillingKg > 0 && plannedPcs > 0
        ? Math.round(unitNetFillingKg * plannedPcs * 100) / 100
        : 0;

    // Actual Qty from Daily Packaging Data (KG): Net filling per unit (kg) × Actual Qty (pcs)
    const actualPackagingKg =
      actual && unitNetFillingKg > 0 && actualPcs > 0
        ? Math.round(unitNetFillingKg * actualPcs * 100) / 100
        : 0;

    const hasPlanned = !!planned && (plannedOrderKg > 0 || plannedCartons > 0);
    const hasActual = !!actual && actual.log_count > 0;

    // Loss (kg) = Actual Qty from Daily Packaging Data (kg) − Planned Qty from Production order (kg)
    const lossKg =
      hasPlanned && hasActual && plannedOrderKg > 0
        ? Math.round((actualPackagingKg - plannedOrderKg) * 100) / 100
        : null;
    const lossPct =
      lossKg !== null && plannedOrderKg > 0
        ? Math.round((lossKg / plannedOrderKg) * 1000) / 10
        : null;

    const residualCartons =
      hasPlanned && hasActual && plannedCartons > 0
        ? Math.round((actualCartons - plannedCartons) * 100) / 100
        : null;

    const matchStatus =
      hasPlanned && hasActual
        ? "Matched"
        : hasPlanned
          ? "Pending packaging"
          : "Unscheduled";

    rows.push({
      batch_number: planned?.batch_number || actual?.batch_number || key,
      order_numbers: planned ? Array.from(planned.order_numbers) : [],
      date: actual?.latest_date || planned?.planned_date || "",
      planned_date: planned?.planned_date || "",
      packaging_date: actual?.latest_date || "",
      shifts: actual ? Array.from(actual.shifts) : [],
      product_id: planned?.product_id || product?.id || "",
      product_code: planned?.product_code || product?.product_code || "",
      product_name: planned?.product_name || product?.product_name || actual?.product_name || "",
      display_name: productDisplayName(product) || planned?.display_name || actual?.product_name || "",
      scheduled_batches: scheduledBatches,
      batch_output_kg: batchOutputKg,
      unit_net_filling_kg: unitNetFillingKg,
      planned_order_kg: plannedOrderKg,
      planned_packaging_kg: plannedPackagingKg,
      actual_packaging_kg: actualPackagingKg,
      planned_pcs: plannedPcs,
      actual_pcs: actualPcs,
      planned_cartons: plannedCartons,
      actual_cartons: actualCartons,
      pcs_per_carton: actual?.pcs_per_carton || num(product?.carton_size) || 0,
      log_count: actual?.log_count || 0,
      residual_loss_cartons: residualCartons,
      residual_loss_pct: lossPct,
      planned_kg: plannedOrderKg,
      actual_kg: actualPackagingKg,
      residual_loss_kg: lossKg,
      match_status: matchStatus,
      order_status: planned?.order_status || "",
    });
  });

  rows.sort((a, b) => (b.date || "").localeCompare(a.date || "") || a.batch_number.localeCompare(b.batch_number));
  return rows;
};

// ---- maths -----------------------------------------------------------------
export const fmtKg = (v) => `${num(v).toLocaleString("en-US", { maximumFractionDigits: 2 })} kg`;
export const fmtPct = (v) => `${num(v).toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;
export const round1 = (v) => Math.round(num(v) * 10) / 10;

// Mass to kg, so litres of liquid ingredients count as kg.
export const kgFrom = (qty, unit) => {
  const n = num(qty);
  const u = (unit || "").trim().toLowerCase();
  if (u === "g" || u === "ml") return n / 1000;
  if (["kg", "l", "lt", "litre", "liter"].includes(u)) return n;
  return 0;
};

// Ingredient kg issued to a batch: PackagingMovements with type Use that carry the
// batch number, its order number, or the same line and date, limited to the item
// codes on the product's active recipe.
export const issuedIngredientsForBatch = ({ record, order, recipe, movements = [] }) => {
  const codes = new Set((recipe?.ingredients || []).map((i) => upper(i.item_code)).filter(Boolean));
  const batch = upper(record?.batch_number);
  const orderNo = upper(record?.order_number || order?.order_number);
  const line = upper(record?.machine);
  const date = String(record?.production_date || "").slice(0, 10);

  const lines = (movements || [])
    .filter((m) => {
      if ((m.type || "").toLowerCase() !== "use") return false;
      // Recipe ingredients by code, plus anything issued as a raw material in kg.
      const isRecipeItem = codes.has(upper(m.item_code));
      const rawMaterial = upper(m.category) === "RAW MATERIAL" && kgFrom(m.quantity, m.unit) > 0;
      if (!isRecipeItem && !rawMaterial) return false;
      if (batch && upper(m.batch_number) === batch) return true;
      if (orderNo && upper(m.production_order) === orderNo) return true;
      return !!line && upper(m.production_line) === line && String(m.movement_date || "").slice(0, 10) === date;
    })
    .map((m) => ({
      item_code: m.item_code || "",
      item_name: m.item_name || m.item_code || "Material",
      quantity: num(m.quantity),
      unit: m.unit || "",
      kg: kgFrom(m.quantity, m.unit),
    }));

  return {
    kg: lines.reduce((sum, l) => sum + l.kg, 0),
    lines,
    lineCount: lines.length,
    hasRecipe: !!recipe,
    ingredientCount: (recipe?.ingredients || []).length,
  };
};

export const outputKgFor = ({ cartons, cartonSize, netWeightG }) =>
  (num(cartons) * num(cartonSize) * num(netWeightG)) / 1000;

export const yieldPctFor = (outputKg, inputKg) => (num(inputKg) > 0 ? (num(outputKg) / num(inputKg)) * 100 : 0);

// Variance against the recipe standard; red when the shortfall beats the tolerance.
export const yieldVariance = ({ yieldPct, standardPct, tolerancePct }) => {
  const variance = num(yieldPct) - num(standardPct);
  const within = num(standardPct) <= 0 || variance >= -Math.abs(num(tolerancePct));
  return { variance_pct: round1(variance), within_tolerance: within };
};

// Pieces issued from Packaging Stock to a line on a day.
export const packagingUsedForLine = ({ movements = [], dateStr, line }) => {
  const targetDay = String(dateStr || "").slice(0, 10);
  const rows = (movements || []).filter(
    (m) =>
      (m.type || "") === "Use" &&
      String(m.movement_date || "").slice(0, 10) === targetDay &&
      (!line || upper(m.production_line) === upper(line))
  );
  const pieces = rows
    .filter((m) => ["pcs", "pc", "piece", "pieces", "unit", "units"].includes((m.unit || "").trim().toLowerCase()))
    .reduce((sum, m) => sum + num(m.quantity), 0);
  return { rows, pieces, total: rows.reduce((sum, m) => sum + num(m.quantity), 0) };
};

export const wasteSummary = ({ cartons, labels, pouches, usedUnits, thresholdPct }) => {
  const wasteUnits = num(cartons) + num(labels) + num(pouches);
  const pct = num(usedUnits) > 0 ? (wasteUnits / num(usedUnits)) * 100 : 0;
  return {
    waste_units: wasteUnits,
    waste_pct: round1(pct),
    exceeded: num(usedUnits) > 0 && pct > num(thresholdPct),
  };
};

// Waste the Daily Packaging Entry already captured for that line, date and shift, so
// the same figures are never asked for twice.
const SHIFT_WASTE_FIELDS = { labels: "label_waste", pouches: "pouch_waste", cartons: "carton_box_waste", film_m: "foil_waste" };

export const shiftEntryWaste = ({ entries = [], dateStr, line, shift }) => {
  const targetDay = String(dateStr || "").slice(0, 10);
  const match = (entries || []).find(
    (e) =>
      String(e.shift_date || "").slice(0, 10) === targetDay &&
      (!line || upper(e.production_line) === upper(line)) &&
      (!shift || e.shift_type === shift)
  );
  if (!match) return null;
  const pulled = Object.fromEntries(Object.entries(SHIFT_WASTE_FIELDS).map(([field, key]) => [field, num(match[key])]));
  const usedFromEntry = ["label_used", "pouch_used", "carton_box_used", "foil_used"].reduce((sum, key) => sum + num(match[key]), 0);
  return { id: match.id, ...pulled, usedFromEntry, hasWaste: Object.values(pulled).some((v) => v > 0) };
};

// Average, giveaway and the cost of that giveaway for one fill check.
export const fillSummary = ({ samples = [], targetG, lowerG, packs = 0, costPerKg = 0 }) => {
  const values = (samples || []).map(num).filter((v) => v > 0);
  const target = num(targetG);
  const avg = values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
  const giveaway = values.length && target > 0 ? avg - target : 0;
  const underweight = num(lowerG) > 0 ? values.filter((v) => v < num(lowerG)).length : 0;
  const costPerPack = (Math.max(0, giveaway) / 1000) * num(costPerKg);
  return {
    sample_count: values.length,
    avg_g: Math.round(avg * 100) / 100,
    giveaway_g: Math.round(giveaway * 100) / 100,
    giveaway_pct: target > 0 ? round1((giveaway / target) * 100) : 0,
    underweight_count: underweight,
    compliance_risk: underweight > 0,
    cost_per_batch: Math.round(costPerPack * num(packs) * 100) / 100,
  };
};

// RW-28102026-01 style lot IDs, one sequence per day.
export const nextReworkLotId = (existing = [], dateStr) => {
  const [y, m, d] = (dateStr || "").split("-");
  const stamp = y ? `${d}${m}${y}` : "";
  const prefix = `RW-${stamp}-`;
  const highest = (existing || []).reduce((max, r) => {
    const id = r.rework_lot_id || "";
    if (!id.startsWith(prefix)) return max;
    const seq = Number(id.slice(prefix.length));
    return Number.isFinite(seq) ? Math.max(max, seq) : max;
  }, 0);
  return `${prefix}${String(highest + 1).padStart(2, "0")}`;
};

export const reworkPctFor = (quantityKg, batchOutputKg) =>
  num(batchOutputKg) > 0 ? round1((num(quantityKg) / num(batchOutputKg)) * 100) : 0;

// ---- audit -----------------------------------------------------------------
export const logYieldAudit = async ({ user, action, recordId, details, oldValue = "", newValue = "" }) => {
  try {
    await base44.entities.AuditLog.create({
      event_time: new Date().toISOString(),
      event_stamp: eventStamp(),
      user_name: actingUserName(user),
      module: "Residual Product Loss",
      action,
      record_id: recordId || "",
      details,
      old_value: oldValue,
      new_value: newValue,
    });
  } catch {
    // The saved record stands even if the audit entry cannot be written.
  }
};