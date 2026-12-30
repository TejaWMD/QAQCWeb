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

// Always normalize legacy {DDMMYYYY} to {DDMMYY} so batch numbers use 2-digit year (e.g. CPA051226A).
export const normalizeBatchPattern = (pattern) => {
  const raw = String(pattern || "").trim() || BATCH_PATTERN_DEFAULT;
  return raw.replace(/\{DDMMYYYY\}/gi, "{DDMMYY}");
};

export const loadProductionSettings = async () => {
  const page = await base44.entities.ProductionSettings.filter({ key: PRODUCTION_SETTINGS_KEY }, { limit: 1 });
  const doc = (page.items || [])[0] || {};
  return {
    id: doc.id || "",
    batch_pattern: normalizeBatchPattern(doc.batch_pattern),
    default_cph: num(doc.default_cph) || DEFAULT_CPH,
  };
};

export const saveProductionSettings = async ({ settings, user }) => {
  const payload = {
    key: PRODUCTION_SETTINGS_KEY,
    batch_pattern: normalizeBatchPattern(settings.batch_pattern),
    default_cph: num(settings.default_cph) || DEFAULT_CPH,
    updated_by: actingUserName(user),
  };
  if (settings.id) return base44.entities.ProductionSettings.update(settings.id, payload);
  const existingPage = await base44.entities.ProductionSettings.filter({ key: PRODUCTION_SETTINGS_KEY }, { limit: 1, throwOnError: true });
  const existingId = (existingPage.items || [])[0]?.id;
  if (existingId) return base44.entities.ProductionSettings.update(existingId, payload);
  return base44.entities.ProductionSettings.create(payload);
};

const inFlightOrders = new Map();
const cachedOrders = new Map();
const ORDERS_CACHE_TTL_MS = 5000;

export const invalidateOrdersCache = () => {
  cachedOrders.clear();
};

export const loadOrders = async ({ includeDeleted = false, force = false, throwOnError = false } = {}) => {
  const key = includeDeleted ? "all" : "active";
  if (!force) {
    const cached = cachedOrders.get(key);
    if (cached && Date.now() - cached.at < ORDERS_CACHE_TTL_MS) {
      return cached.rows;
    }
    if (inFlightOrders.has(key)) return inFlightOrders.get(key);
  }
  const promise = base44.entities.ProductionOrder.list({ sort: "-created_date", limit: 1000, includeDeleted, throwOnError })
    .then((rows) => {
      const normalized = Array.isArray(rows) ? rows : [];
      if (!rows?.error) {
        cachedOrders.set(key, { rows: normalized, at: Date.now() });
      }
      return normalized;
    })
    .catch((err) => {
      if (throwOnError) throw err;
      return [];
    })
    .finally(() => {
      inFlightOrders.delete(key);
    });
  inFlightOrders.set(key, promise);
  return promise;
};

export const loadReceipts = async ({ throwOnError = false } = {}) => {
  try {
    const rows = await base44.entities.GoodsReceipt.list({ sort: "-created_date", limit: 500, throwOnError });
    return (Array.isArray(rows) ? rows : []).filter((r) => !r.deleted);
  } catch (err) {
    console.warn("[production] Could not load goods receipts:", err?.message || err);
    if (throwOnError) throw err;
    return [];
  }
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
    "{DDMMYYYY}": ddmmyy(dateStr),
    "{DDMMYY}": ddmmyy(dateStr),
    "{YYMMDD}": yymmdd(dateStr),
    "{LETTER}": letterFor(index),
    "{SEQ}": pad2(index),
  };
  let out = normalizeBatchPattern(pattern);
  Object.entries(parts).forEach(([token, value]) => { out = out.split(token).join(value); });
  return out.replace(/[^A-Za-z0-9-]/g, "").toUpperCase();
};

const escapeRegex = (s) => String(s || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const buildSequenceMatcher = (pattern, { code, dateStr, anyCode = false }) => {
  const rawPattern = normalizeBatchPattern(pattern);
  const codeVal = String(code || "PROD").toUpperCase().replace(/[^A-Za-z0-9-]/g, "");
  const hasLetter = rawPattern.includes("{LETTER}");
  const hasSeq = rawPattern.includes("{SEQ}");
  const hasDateToken = rawPattern.includes("{DDMMYYYY}") || rawPattern.includes("{DDMMYY}") || rawPattern.includes("{YYMMDD}");
  if (!hasLetter && !hasSeq) return { regex: null, kind: null, hasDateToken };

  const tokenRe = /\{CODE\}|\{DDMMYYYY\}|\{DDMMYY\}|\{YYMMDD\}|\{LETTER\}|\{SEQ\}/g;
  const date6 = ddmmyy(dateStr);
  const date8 = ddmmyyyy(dateStr);
  let src = "^";
  let lastIdx = 0;
  let kind = null;
  let m;
  while ((m = tokenRe.exec(rawPattern)) !== null) {
    const literal = rawPattern.slice(lastIdx, m.index).replace(/[^A-Za-z0-9-]/g, "").toUpperCase();
    src += escapeRegex(literal);
    const tok = m[0];
    if (tok === "{CODE}") src += anyCode ? "[A-Z0-9-]+?" : escapeRegex(codeVal);
    else if (tok === "{DDMMYYYY}" || tok === "{DDMMYY}") src += `(?:${escapeRegex(date6)}|${escapeRegex(date8)})`;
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

export const highestBatchIndexOnDate = ({
  orders = [],
  code,
  dateStr,
  pattern,
  ignoreOrderId = "",
  anyCode = true,
}) => {
  const { regex, kind, hasDateToken } = buildSequenceMatcher(pattern, { code, dateStr, anyCode });
  if (!regex || !kind) return 0;
  let maxIndex = 0;
  (orders || []).forEach((o) => {
    if (!o || o.deleted || o.status === "Cancelled") return;
    if (ignoreOrderId && o.id === ignoreOrderId) return;
    if (o.planned_start && localDateStr(o.planned_start) !== dateStr) {
      if (!hasDateToken) return;
    }
    const codes = Array.isArray(o.batch_codes) ? o.batch_codes : [];
    let matchedOrder = false;
    codes.forEach((raw) => {
      const clean = String(raw || "").trim().toUpperCase();
      const match = regex.exec(clean);
      if (!match) return;
      matchedOrder = true;
      const idx = kind === "letter" ? letterToIndex(match[1]) : Number(match[1]) || 0;
      if (idx > maxIndex) maxIndex = idx;
    });
    // Fallback for same-day active orders whose codes don't match the current pattern:
    // still extract any trailing letter suffix if it belongs to the same planned date.
    if (!matchedOrder && anyCode && o.planned_start && localDateStr(o.planned_start) === dateStr && kind === "letter") {
      codes.forEach((raw) => {
        const trailing = String(raw || "").trim().toUpperCase().match(/\d([A-Z]{1,3})$/);
        if (trailing) {
          const idx = letterToIndex(trailing[1]);
          if (idx > maxIndex) maxIndex = idx;
        }
      });
    }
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

  // Follow daily production sequence across all products scheduled on the same date:
  // 1st product -> A, 2nd product -> B, 3rd -> C, 4th -> D, 5th -> E, etc.
  const startIndex = highestBatchIndexOnDate({
    orders: existingOrders,
    code,
    dateStr,
    pattern,
    ignoreOrderId,
    anyCode: true,
  }) + 1;

  // Normal products: all batches of this product order share its daily sequence suffix.
  if (!useUnique) {
    return [applyBatchPattern(pattern, { code, dateStr, index: startIndex })];
  }

  // Exception products (Rasto Carbonara / Mushroom / Traditional 200g, 220g, 350g):
  // each batch gets its own sequential suffix continuing from the day's sequence.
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

// ---- auto start & auto complete by allocated schedule time -----------------
const autoSyncInFlight = new Set();

// Returns the status patch when an active order's allocated time window has
// started (Planned -> In Progress) or ended (Planned/In Progress -> Completed).
export const computeAutoStatusPatch = (order, nowMs = Date.now()) => {
  if (!order || order.deleted) return null;
  if (order.status === "Cancelled" || order.status === "Completed") return null;
  if (!order.planned_start) return null;

  const startMs = new Date(order.planned_start).getTime();
  if (!Number.isFinite(startMs)) return null;

  const endMs = order.planned_end ? new Date(order.planned_end).getTime() : NaN;
  const hasValidEnd = Number.isFinite(endMs) && endMs > startMs;

  if (hasValidEnd && nowMs >= endMs) {
    return {
      action: "Auto-Completed",
      patch: {
        status: "Completed",
        actual_start: order.actual_start || order.planned_start,
        actual_end: order.actual_end || order.planned_end,
        produced_cartons:
          Number(order.produced_cartons) > 0
            ? Number(order.produced_cartons)
            : Number(order.quantity_cartons) || 0,
      },
    };
  }

  if (nowMs >= startMs && order.status === "Planned") {
    return {
      action: "Auto-Started",
      patch: {
        status: "In Progress",
        actual_start: order.actual_start || order.planned_start,
      },
    };
  }

  return null;
};

// Milliseconds until the next order's planned_start or planned_end boundary,
// so the schedule can auto-transition right on time.
export const nextAutoTransitionMs = (orders = [], nowMs = Date.now()) => {
  let earliest = Infinity;
  (orders || []).forEach((o) => {
    if (!o || o.deleted || o.status === "Cancelled" || o.status === "Completed") return;
    const s = o.planned_start ? new Date(o.planned_start).getTime() : NaN;
    const e = o.planned_end ? new Date(o.planned_end).getTime() : NaN;
    if (o.status === "Planned" && Number.isFinite(s) && s > nowMs && s < earliest) {
      earliest = s;
    }
    if (Number.isFinite(e) && e > nowMs && e < earliest) {
      earliest = e;
    }
  });
  if (!Number.isFinite(earliest)) return null;
  return Math.max(1000, earliest - nowMs + 500);
};

// Automatically starts and completes scheduled orders whose allocated time
// window has been reached, persisting to Supabase and writing an audit trail.
export const syncScheduledOrderStatuses = async (orders = [], { user = null, nowMs = Date.now() } = {}) => {
  const candidates = [];
  (orders || []).forEach((order) => {
    const decision = computeAutoStatusPatch(order, nowMs);
    if (!decision) return;
    const key = `${order.id}:${decision.patch.status}:${order.planned_start || ""}:${order.planned_end || ""}`;
    if (autoSyncInFlight.has(key)) return;
    autoSyncInFlight.add(key);
    candidates.push({ order, decision, key });
  });

  if (!candidates.length) {
    return { changed: false, updatedMap: new Map(), startedCount: 0, completedCount: 0 };
  }

  const updatedMap = new Map();
  let startedCount = 0;
  let completedCount = 0;

  await Promise.all(
    candidates.map(async ({ order, decision, key }) => {
      try {
        const updated = await base44.entities.ProductionOrder.update(order.id, decision.patch);
        const merged = updated ? { ...order, ...updated, ...decision.patch } : { ...order, ...decision.patch };
        updatedMap.set(order.id, merged);
        if (decision.patch.status === "Completed") completedCount += 1;
        else if (decision.patch.status === "In Progress") startedCount += 1;
        logProductionAudit({
          user,
          action: decision.action,
          recordId: order.id,
          details: `${order.order_number || order.id} ${decision.action.toLowerCase()} per allocated schedule (${fmtRange(order.planned_start, order.planned_end)})`,
          oldValue: order.status || "",
          newValue: decision.patch.status,
        }).catch(() => {});
      } catch (err) {
        console.warn("[production] Auto status transition failed:", order.order_number || order.id, err?.message || err);
      } finally {
        setTimeout(() => autoSyncInFlight.delete(key), 5000);
      }
    })
  );

  if (updatedMap.size > 0) {
    invalidateOrdersCache();
  }

  return {
    changed: updatedMap.size > 0,
    updatedMap,
    startedCount,
    completedCount,
  };
};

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