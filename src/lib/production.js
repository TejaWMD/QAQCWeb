// Shared logic for production orders, batch numbering and the day schedule.
// Orders link to Product Master (product, batch size, packaging) and to the
// Machines list (capacity and maintenance status).
import { base44 } from "@/api/base44Client";
import { actingUserName, appRoleOf, canAccess, isAdminUser } from "@/lib/permissions";
import { eventStamp, todayStr } from "@/lib/warehouse";
import { num } from "@/lib/planning";

export const PRODUCTION_SETTINGS_KEY = "production";
export const BATCH_PATTERN_DEFAULT = "{CODE}{DDMMYY}{LETTER}";
export const BATCH_PATTERN_TOKENS = ["{CODE}", "{DDMMYY}", "{DDMMYYYY}", "{YYMMDD}", "{LETTER}", "{SEQ}"];
export const DEFAULT_CPH = 300;
export const ORDER_STATUSES = ["Planned", "In Progress", "Completed", "Cancelled"];
export const PRIORITIES = ["Critical", "High", "Medium", "Normal", "Low", "Urgent"];
export const SLOT_MINUTES = 15;

const role = (user) => appRoleOf(user);

// Planning and deleting orders is available to admins, managers, supervisors, and anyone granted the module.
export const canPlanOrders = (user) =>
  isAdminUser(user) ||
  canAccess(user, "production_orders") ||
  canAccess(user, "production_schedule") ||
  ["manager", "supervisor"].includes(role(user));
export const canRunOrders = (user) =>
  isAdminUser(user) ||
  canAccess(user, "production_orders") ||
  canAccess(user, "production_schedule") ||
  ["manager", "supervisor", "operator"].includes(role(user));
export const canDeleteOrders = (user) =>
  isAdminUser(user) || canAccess(user, "production_orders") || role(user) === "manager";
export const canRestoreOrders = (user) => isAdminUser(user);
export const canEditProductionSettings = (user) =>
  isAdminUser(user) || canAccess(user, "production_orders") || role(user) === "manager";

export const fmtQty = (v) => num(v).toLocaleString("en-US", { maximumFractionDigits: 2 });
const pad2 = (n) => String(n).padStart(2, "0");

export const loadProductionSettings = async () => {
  const page = await base44.entities.ProductionSettings.filter({ key: PRODUCTION_SETTINGS_KEY }, { limit: 1 });
  const doc = (page.items || [])[0] || {};
  return {
    id: doc.id || "",
    batch_pattern: doc.batch_pattern || BATCH_PATTERN_DEFAULT,
    default_cph: num(doc.default_cph) || DEFAULT_CPH,
  };
};

export const saveProductionSettings = async ({ settings, user }) => {
  const payload = {
    key: PRODUCTION_SETTINGS_KEY,
    batch_pattern: (settings.batch_pattern || "").trim() || BATCH_PATTERN_DEFAULT,
    default_cph: num(settings.default_cph) || DEFAULT_CPH,
    updated_by: actingUserName(user),
  };
  if (settings.id) return base44.entities.ProductionSettings.update(settings.id, payload);
  const existingPage = await base44.entities.ProductionSettings.filter({ key: PRODUCTION_SETTINGS_KEY }, { limit: 1, throwOnError: true });
  const existingId = (existingPage.items || [])[0]?.id;
  if (existingId) return base44.entities.ProductionSettings.update(existingId, payload);
  return base44.entities.ProductionSettings.create(payload);
};

export const loadOrders = async ({ includeDeleted = false } = {}) => {
  const rows = await base44.entities.ProductionOrder.list({ sort: "-created_date", limit: 1000, includeDeleted }).catch(() => []);
  return Array.isArray(rows) ? rows : [];
};

export const loadReceipts = async () => {
  const rows = await base44.entities.GoodsReceipt.list("-created_date", 500).catch(() => []);
  return (Array.isArray(rows) ? rows : []).filter((r) => !r.deleted);
};

export const liveOrders = (orders = []) => orders.filter((o) => !o.deleted);

// ---- dates and times -------------------------------------------------------
export const localDateStr = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : todayStr(d);
};

export const toLocalInput = (iso) => {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return "";
  return `${todayStr(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

export const fromLocalInput = (value) => {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
};

export const minuteOfDay = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? 0 : d.getHours() * 60 + d.getMinutes();
};

export const atMinuteOfDay = (dateStr, minutes) => {
  const [y, m, d] = (dateStr || todayStr()).split("-").map(Number);
  return new Date(y, m - 1, d, 0, minutes, 0, 0).toISOString();
};

export const addMinutes = (iso, minutes) => {
  const base = new Date(iso);
  if (Number.isNaN(base.getTime())) return "";
  return new Date(base.getTime() + minutes * 60000).toISOString();
};

export const fmtTime = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

export const fmtDateTime = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

export const fmtRange = (startIso, endIso) => `${fmtTime(startIso)} – ${fmtTime(endIso)}`;

export const fmtDuration = (minutes) => {
  const mins = Math.max(0, Math.round(num(minutes)));
  const hours = Math.floor(mins / 60);
  const rest = mins % 60;
  if (!hours) return `${rest}m`;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
};

// ---- order maths -----------------------------------------------------------
export const batchCount = (product, quantity) => {
  const size = num(product?.standard_batch_cartons);
  const qty = num(quantity);
  if (!(size > 0) || !(qty > 0)) return 1;
  return Math.ceil(qty / size);
};

export const capacityOf = (machine, settings) => num(machine?.capacity_cph) || num(settings?.default_cph) || DEFAULT_CPH;

export const runMinutes = (quantity, cph) => {
  const rate = num(cph) || DEFAULT_CPH;
  const raw = (num(quantity) / rate) * 60;
  return Math.max(SLOT_MINUTES, Math.ceil(raw / SLOT_MINUTES) * SLOT_MINUTES);
};

// Suggested machine: the product's default line when it exists, otherwise the
// first machine that is not under maintenance.
export const suggestedMachine = (product, machines = []) => {
  const byName = machines.find((m) => m.name === product?.default_machine);
  if (byName) return byName;
  return machines.find((m) => m.status !== "Under Maintenance") || machines[0] || null;
};

export const letterFor = (index) => {
  let n = Math.max(1, Math.round(num(index) || 1)) - 1;
  let out = "";
  do {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
};

export const letterToIndex = (letters = "") => {
  const clean = String(letters || "").trim().toUpperCase();
  if (!/^[A-Z]+$/.test(clean)) return 0;
  let value = 0;
  for (let i = 0; i < clean.length; i += 1) {
    value = value * 26 + (clean.charCodeAt(i) - 64);
  }
  return value;
};

// Exception products where each batch gets its own sequential alphabet suffix (A, B, C...):
// Rasto Carbonara, Rasto Mushroom, and Rasto Traditional in 200gm, 220gm, or 350gm.
// All normal products share the same batch suffix (A) for every batch of the same product on the same day.
const UNIQUE_BATCH_CODE_RE = /^RSP[CMT](200|220|350)/i;
const UNIQUE_BATCH_SIZE_RE = /(?:^|[^0-9])(200|220|350)\s*(?:gm|g|gram|grams)(?:\b|x\s*\d|[^a-z]|$)/i;

export const isUniqueBatchSuffixProduct = (product) => {
  if (!product) return false;
  const code = String(product.product_code || product.item_code || "").trim();
  if (UNIQUE_BATCH_CODE_RE.test(code)) return true;

  const text = [
    product.product_name,
    product.display_name,
    product.recipe_name,
    product.brand,
    product.unit_weight,
    product.pack_size,
  ]
    .filter(Boolean)
    .join(" ")
    .toUpperCase();

  const isRastoExceptionFlavor =
    text.includes("RASTO") &&
    (text.includes("CARBONARA") || text.includes("MUSHROOM") || text.includes("TRADITIONAL"));

  if (!isRastoExceptionFlavor) return false;
  return UNIQUE_BATCH_SIZE_RE.test(text);
};

const ddmmyyyy = (dateStr) => {
  const [y, m, d] = (dateStr || todayStr()).split("-");
  return `${d}${m}${y}`;
};
const ddmmyy = (dateStr) => {
  const [y, m, d] = (dateStr || todayStr()).split("-");
  return `${d}${m}${y.slice(2)}`;
};
const yymmdd = (dateStr) => {
  const [y, m, d] = (dateStr || todayStr()).split("-");
  return `${y.slice(2)}${m}${d}`;
};

export const applyBatchPattern = (pattern, { code, dateStr, index }) => {
  const parts = {
    "{CODE}": String(code || "PROD").toUpperCase().replace(/\s+/g, ""),
    "{DDMMYYYY}": ddmmyyyy(dateStr),
    "{DDMMYY}": ddmmyy(dateStr),
    "{YYMMDD}": yymmdd(dateStr),
    "{LETTER}": letterFor(index),
    "{SEQ}": pad2(index),
  };
  let out = pattern || BATCH_PATTERN_DEFAULT;
  Object.entries(parts).forEach(([token, value]) => { out = out.split(token).join(value); });
  return out.replace(/[^A-Za-z0-9-]/g, "").toUpperCase();
};

const escapeRegex = (s) => String(s || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const buildSequenceMatcher = (pattern, { code, dateStr }) => {
  const rawPattern = pattern || BATCH_PATTERN_DEFAULT;
  const codeVal = String(code || "PROD").toUpperCase().replace(/[^A-Za-z0-9-]/g, "");
  const hasLetter = rawPattern.includes("{LETTER}");
  const hasSeq = rawPattern.includes("{SEQ}");
  const hasDateToken = rawPattern.includes("{DDMMYYYY}") || rawPattern.includes("{DDMMYY}") || rawPattern.includes("{YYMMDD}");
  if (!hasLetter && !hasSeq) return { regex: null, kind: null, hasDateToken };

  const tokenRe = /\{CODE\}|\{DDMMYYYY\}|\{YYMMDD\}|\{LETTER\}|\{SEQ\}/g;
  let src = "^";
  let lastIdx = 0;
  let kind = null;
  let m;
  while ((m = tokenRe.exec(rawPattern)) !== null) {
    const literal = rawPattern.slice(lastIdx, m.index).replace(/[^A-Za-z0-9-]/g, "").toUpperCase();
    src += escapeRegex(literal);
    const tok = m[0];
    if (tok === "{CODE}") src += escapeRegex(codeVal);
    else if (tok === "{DDMMYYYY}") src += escapeRegex(ddmmyyyy(dateStr));
    else if (tok === "{YYMMDD}") src += escapeRegex(yymmdd(dateStr));
    else if (tok === "{LETTER}") {
      if (!kind) {
        kind = "letter";
        src += "([A-Z]+)";
      } else {
        src += "[A-Z]+";
      }
    } else if (tok === "{SEQ}") {
      if (!kind) {
        kind = "seq";
        src += "(\\d+)";
      } else {
        src += "\\d+";
      }
    }
    lastIdx = tokenRe.lastIndex;
  }
  const tail = rawPattern.slice(lastIdx).replace(/[^A-Za-z0-9-]/g, "").toUpperCase();
  src += `${escapeRegex(tail)}$`;
  return { regex: new RegExp(src), kind, hasDateToken };
};

export const highestBatchIndexOnDate = ({ orders = [], code, dateStr, pattern, ignoreOrderId = "" }) => {
  const { regex, kind, hasDateToken } = buildSequenceMatcher(pattern, { code, dateStr });
  if (!regex || !kind) return 0;
  let maxIndex = 0;
  (orders || []).forEach((o) => {
    if (!o || o.deleted || o.status === "Cancelled") return;
    if (ignoreOrderId && o.id === ignoreOrderId) return;
    if (!hasDateToken && o.planned_start && localDateStr(o.planned_start) !== dateStr) return;
    const codes = Array.isArray(o.batch_codes) ? o.batch_codes : [];
    codes.forEach((raw) => {
      const clean = String(raw || "").trim().toUpperCase();
      const match = regex.exec(clean);
      if (!match) return;
      const idx = kind === "letter" ? letterToIndex(match[1]) : Number(match[1]) || 0;
      if (idx > maxIndex) maxIndex = idx;
    });
  });
  return maxIndex;
};

export const buildBatchCodes = ({
  code,
  plannedStart,
  count,
  pattern,
  product = null,
  existingOrders = [],
  ignoreOrderId = "",
  forceUniquePerBatch = false,
}) => {
  const dateStr = localDateStr(plannedStart) || todayStr();
  const batchTotal = Math.max(1, Math.round(num(count) || 1));
  const useUnique = forceUniquePerBatch || isUniqueBatchSuffixProduct(product);

  // Normal products: ALL batches of the same product on the same day share the same batch number (suffix A).
  if (!useUnique) {
    return [applyBatchPattern(pattern, { code, dateStr, index: 1 })];
  }

  // Exception products (Rasto Carbonara / Mushroom / Traditional 200g, 220g, 350g):
  // each batch gets its own sequential suffix (A, B, C...), continuing past any existing orders on the same date.
  const startIndex = highestBatchIndexOnDate({
    orders: existingOrders,
    code,
    dateStr,
    pattern,
    ignoreOrderId,
  }) + 1;

  return Array.from({ length: batchTotal }, (_, i) =>
    applyBatchPattern(pattern, { code, dateStr, index: startIndex + i })
  );
};

export const nextOrderNumber = (orders = []) => {
  const highest = orders.reduce((max, o) => {
    const found = /(\d+)\s*$/.exec(o.order_number || "");
    return found ? Math.max(max, Number(found[1])) : max;
  }, 0);
  return `PO-${String(highest + 1).padStart(4, "0")}`;
};

// Orders already sitting on a machine in a time window (cancelled and deleted
// orders do not block the plan).
export const overlapsOnMachine = (orders, machineName, startIso, endIso, ignoreId) => {
  const start = new Date(startIso).getTime();
  const end = new Date(endIso).getTime();
  return (orders || []).filter((o) => {
    if (o.deleted || o.status === "Cancelled" || o.id === ignoreId) return false;
    if ((o.machine || "") !== (machineName || "")) return false;
    const oStart = new Date(o.planned_start).getTime();
    const oEnd = new Date(o.planned_end || o.planned_start).getTime();
    return oStart < end && oEnd > start;
  });
};

export const isUnderMaintenance = (machine) => machine?.status === "Under Maintenance";

export const ordersOnDate = (orders, dateStr) =>
  (orders || []).filter((o) => !o.deleted && localDateStr(o.planned_start) === dateStr);

// ---- stock risk ------------------------------------------------------------
const receiptStock = (receipts = []) => {
  const map = new Map();
  receipts.forEach((r) => {
    const code = (r.item_code || "").trim().toUpperCase();
    if (!code) return;
    map.set(code, (map.get(code) || 0) + num(r.quantity));
  });
  return map;
};

// Materials come from the active recipe (one batch × number of batches), packaging
// from the product's packaging per carton × target cartons.
export const buildRisks = ({ order, product, recipe, packagingItems = [], receipts = [] }) => {
  const batches = num(order?.batches) || 1;
  const cartons = num(order?.quantity_cartons);
  const stock = receiptStock(receipts);

  const materials = (recipe?.ingredients || []).map((ing) => {
    const needed = num(ing.quantity_per_batch) * batches;
    const code = (ing.item_code || "").trim().toUpperCase();
    const available = code ? stock.get(code) ?? 0 : null;
    return {
      name: ing.material_name || ing.item_code || "Material",
      code: ing.item_code || "",
      unit: ing.unit || "",
      needed,
      available,
      short: available == null || available < needed,
    };
  });

  const packaging = (product?.packaging_per_carton || []).map((p) => {
    const item = packagingItems.find((i) => i.id === p.item_id) || packagingItems.find((i) => i.item_code === p.item_code);
    const needed = num(p.quantity) * cartons;
    const available = item ? num(item.quantity) : null;
    return {
      name: p.item_name || p.item_code || "Packaging",
      code: p.item_code || "",
      unit: p.unit || item?.unit || "",
      needed,
      available,
      short: available == null || available < needed,
    };
  });

  return {
    materials,
    packaging,
    materialsShort: materials.filter((m) => m.short),
    packagingShort: packaging.filter((p) => p.short),
    hasRecipe: !!recipe,
  };
};

// ---- audit -----------------------------------------------------------------
export const logProductionAudit = async ({ user, action, recordId, details, oldValue = "", newValue = "" }) => {
  try {
    await base44.entities.AuditLog.create({
      event_time: new Date().toISOString(),
      event_stamp: eventStamp(),
      user_name: actingUserName(user),
      module: "Production Orders",
      action,
      record_id: recordId || "",
      details,
      old_value: oldValue,
      new_value: newValue,
    });
  } catch {
    // The order change stands even if the audit entry cannot be written.
  }
};