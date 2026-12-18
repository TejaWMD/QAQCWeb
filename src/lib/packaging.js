// Shared logic for the Packaging Stock module: stock maths, movement logging,
// batch (FEFO) helpers and the approval rules for counts and large issues.
import { base44 } from "@/api/base44Client";
import { actingUserName, appRoleOf, canAccess, isEffectiveAdmin } from "@/lib/permissions";
import { eventStamp, todayStr } from "@/lib/warehouse";

export const PACKAGING_SETTINGS_KEY = "packaging_stock";
export const DEFAULT_CATEGORIES = [
  "Labels",
  "Cartons",
  "Caps & Closures",
  "Bottles & Jars",
  "Pouches & Foil",
  "Shrink Film",
  "Tape & Adhesive",
  "Other",
];
export const DEFAULT_UNITS = ["PCS", "kg", "roll", "box", "pack", "carton", "pallet", "L", "m"];
export const MOVEMENT_TYPES = ["In", "Use", "Adjustment"];
export const USE_THRESHOLD_DEFAULT = 500;

export const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
export const fmtQty = (v) => num(v).toLocaleString("en-US", { maximumFractionDigits: 2 });

// Warehouse staff key stock in, out and counts; supervisors, managers, and admins approve.
export const isPackagingStaff = (user) =>
  isEffectiveAdmin(user) ||
  canAccess(user, "packaging_stock") ||
  ["warehouse_staff", "warehouse_supervisor", "supervisor", "manager"].includes(appRoleOf(user));
export const canApproveStock = (user) =>
  isEffectiveAdmin(user) ||
  ["warehouse_supervisor", "manager"].includes(appRoleOf(user));
export const canManagePackaging = canApproveStock;

export const newGroupId = (prefix = "PKG") => `${prefix}-${Date.now().toString(36).toUpperCase()}`;

export const isLowStock = (item) => num(item?.quantity) <= num(item?.min_level);

export const itemStatus = (item, hasPendingApproval) => {
  if (hasPendingApproval) return "Pending approval";
  if (num(item.quantity) <= 0) return "No stock";
  if (isLowStock(item)) return "Low stock";
  return "In stock";
};

export const loadPackagingSettings = async () => {
  const page = await base44.entities.PackagingSettings.filter({ key: PACKAGING_SETTINGS_KEY }, { limit: 1 });
  const doc = (page.items || [])[0] || {};
  return {
    id: doc.id || "",
    categories: Array.isArray(doc.categories) && doc.categories.length ? doc.categories : DEFAULT_CATEGORIES,
    threshold: doc.use_approval_threshold != null ? num(doc.use_approval_threshold) : USE_THRESHOLD_DEFAULT,
  };
};

// Production orders for the "Use" form: active Production Orders + recent shift logs.
export const loadProductionOrders = async () => {
  const [orders, shiftRows] = await Promise.all([
    base44.entities.ProductionOrder.list("-created_date", 150).catch(() => []),
    base44.entities.ShiftLog.list("-created_date", 100).catch(() => []),
  ]);
  const seen = new Set();
  const options = [];
  (Array.isArray(orders) ? orders : [])
    .filter((o) => !o?.deleted && o?.status !== "Cancelled")
    .forEach((o) => {
      const value = o.order_number || "";
      if (!value || seen.has(value)) return;
      seen.add(value);
      const batch = Array.isArray(o.batch_codes) && o.batch_codes[0] ? o.batch_codes[0] : "";
      const label = [o.order_number, o.product_name, batch].filter(Boolean).join(" · ");
      options.push({ value, label, machine: o.machine || "", batch_number: batch });
    });
  (Array.isArray(shiftRows) ? shiftRows : []).forEach((r) => {
    const label = [r.product_name, r.batch_number].filter(Boolean).join(" · ");
    if (!label || seen.has(label)) return;
    seen.add(label);
    options.push({ value: label, label, machine: r.production_line || "", batch_number: r.batch_number || "" });
  });
  return options.slice(0, 150);
};

const logAudit = async (user, action, recordId, details) => {
  try {
    await base44.entities.AuditLog.create({
      event_time: new Date().toISOString(),
      event_stamp: eventStamp(),
      user_name: actingUserName(user),
      module: "Packaging Stock",
      action,
      record_id: recordId,
      details,
    });
  } catch {
    // An audit write must never block the stock action itself.
  }
};

export const logMovement = (item, type, quantity, user, extras = {}) =>
  base44.entities.PackagingMovement.create({
    item_id: item.id,
    item_code: item.item_code || "",
    item_name: item.description || item.item_code || "",
    category: item.category || "",
    unit: item.unit || "",
    type,
    quantity: num(quantity),
    movement_date: extras.movement_date || todayStr(),
    batch_number: extras.batch_number || "",
    rack_location: extras.rack_location || "",
    expiry_date: extras.expiry_date || "",
    supplier: extras.supplier || "",
    delivery_note: extras.delivery_note || "",
    production_order: extras.production_order || "",
    production_line: extras.production_line || "",
    product_id: extras.product_id || "",
    product_code: extras.product_code || "",
    product_name: extras.product_name || "",
    remarks: extras.remarks || "",
    source: extras.source || "",
    group_id: extras.group_id || "",
    approval_id: extras.approval_id || "",
    user_name: actingUserName(user),
    user_id: user?.id || "",
  });

const setItemQuantity = (item, quantity) =>
  base44.entities.PackagingItem.update(item.id, { quantity: Math.max(0, num(quantity)) });

export const receiveStock = async ({ item, quantity, user, extras = {}, skipRefetch = false }) => {
  const qty = num(quantity);
  if (!(qty > 0)) throw new Error("Quantity must be greater than zero.");
  const live = skipRefetch ? item : (await base44.entities.PackagingItem.get(item.id)) || item;
  if (!live || live.deleted) throw new Error(`Packaging item "${item?.item_code || item?.id}" no longer exists.`);
  const movement = await logMovement(live, "In", qty, user, extras);
  await setItemQuantity(live, num(live.quantity) + qty);
  await logAudit(user, "Created", live.id, `Stock in ${fmtQty(qty)} ${live.unit || ""} of ${live.item_code}`);
  return movement;
};

export const issueStock = async ({ item, quantity, user, extras = {} }) => {
  const qty = num(quantity);
  if (!(qty > 0)) throw new Error("Quantity must be greater than zero.");
  const live = await base44.entities.PackagingItem.get(item.id);
  if (!live || live.deleted) throw new Error(`Packaging item "${item.item_code || item.id}" no longer exists.`);
  if (qty > num(live.quantity)) {
    throw new Error(`Only ${fmtQty(live.quantity)} ${live.unit || ""} of ${live.item_code} in stock.`);
  }
  const movement = await logMovement(live, "Use", qty, user, extras);
  await setItemQuantity(live, num(live.quantity) - qty);
  await logAudit(user, "Updated", live.id, `Stock out ${fmtQty(qty)} ${live.unit || ""} of ${live.item_code}`);
  return movement;
};

const createApproval = async (payload) => {
  const body = { ...payload, status: "Pending", requested_date: new Date().toISOString() };
  try {
    return await base44.entities.PackagingApproval.create(body);
  } catch (err) {
    if (body.movement_date !== undefined && /movement_date/i.test(String(err?.message || ""))) {
      const { movement_date: _drop, ...fallback } = body;
      return base44.entities.PackagingApproval.create(fallback);
    }
    throw err;
  }
};

export const requestStockUse = async ({ item, quantity, user, extras = {}, threshold = 0 }) => {
  const qty = num(quantity);
  if (!(qty > 0)) throw new Error("Quantity must be greater than zero.");
  const live = (await base44.entities.PackagingItem.get(item.id)) || item;
  if (qty > num(live.quantity)) {
    throw new Error(`Only ${fmtQty(live.quantity)} ${live.unit || ""} of ${live.item_code} in stock.`);
  }
  const approval = await createApproval({
    approval_type: "Stock Use",
    item_id: live.id,
    item_code: live.item_code || "",
    item_name: live.description || live.item_code || "",
    unit: live.unit || "",
    system_qty: num(live.quantity),
    requested_qty: qty,
    difference: 0,
    reason: extras.reason || `Issue above the ${fmtQty(threshold)} ${live.unit || ""} approval threshold`,
    batch_number: extras.batch_number || "",
    rack_location: extras.rack_location || "",
    production_order: extras.production_order || "",
    production_line: extras.production_line || "",
    movement_date: extras.movement_date || todayStr(),
    remarks: extras.remarks || "",
    requested_by: actingUserName(user),
    requested_by_id: user?.id || "",
  });
  await logAudit(user, "Created", live.id, `Stock out of ${fmtQty(qty)} ${live.unit || ""} of ${live.item_code} sent for approval`);
  return approval;
};

// A stock issue that is over the threshold set in Settings goes to approvals
// instead of being deducted straight away.
export const submitStockUse = async ({ item, quantity, user, extras = {}, threshold = 0 }) => {
  const qty = num(quantity);
  if (!(qty > 0)) throw new Error("Quantity must be greater than zero.");
  const live = await base44.entities.PackagingItem.get(item.id);
  if (!live) throw new Error(`Packaging item "${item.item_code || item.id}" no longer exists.`);
  if (qty > num(live.quantity)) {
    throw new Error(`Only ${fmtQty(live.quantity)} ${live.unit || ""} of ${live.item_code} in stock.`);
  }
  if (threshold > 0 && qty > threshold) {
    const approval = await requestStockUse({ item: live, quantity: qty, user, extras, threshold });
    return { approval };
  }
  await issueStock({ item: live, quantity: qty, user, extras });
  return {};
};

export const requestAdjustment = async ({ item, counted, user, reason, extras = {} }) => {
  const live = (await base44.entities.PackagingItem.get(item.id)) || item;
  const difference = num(counted) - num(live.quantity);
  if (difference === 0) throw new Error("The counted quantity matches the system quantity.");
  if (!String(reason || "").trim()) throw new Error("A reason is required for a stock adjustment.");
  return createApproval({
    approval_type: "Stock Adjustment",
    item_id: live.id,
    item_code: live.item_code || "",
    item_name: live.description || live.item_code || "",
    unit: live.unit || "",
    system_qty: num(live.quantity),
    requested_qty: num(counted),
    difference,
    reason: String(reason).trim(),
    batch_number: extras.batch_number || "",
    rack_location: extras.rack_location || "",
    remarks: extras.remarks || "",
    requested_by: actingUserName(user),
    requested_by_id: user?.id || "",
  });
};

// Approving applies the correction (or deducts the approved issue) and logs it.
export const decideApproval = async ({ approval, decision, comment, user }) => {
  if (!canApproveStock(user)) {
    throw new Error("Only a Warehouse Supervisor, Manager, or Admin can decide stock approvals.");
  }
  if (decision === "Approved" && approval.requested_by_id && user?.id && approval.requested_by_id === user.id && !isEffectiveAdmin(user)) {
    throw new Error("You cannot approve your own stock request.");
  }
  const liveApproval = await base44.entities.PackagingApproval.get(approval.id);
  if (!liveApproval) throw new Error("Approval request no longer exists.");
  if (liveApproval.status !== "Pending") {
    throw new Error(`This request was already ${String(liveApproval.status || "decided").toLowerCase()}.`);
  }

  let liveItem = null;
  if (decision === "Approved") {
    liveItem = await base44.entities.PackagingItem.get(liveApproval.item_id);
    if (!liveItem || liveItem.deleted) {
      throw new Error(`Packaging item "${liveApproval.item_code || liveApproval.item_id}" no longer exists.`);
    }
    if (liveApproval.approval_type !== "Stock Adjustment" && num(liveApproval.requested_qty) > num(liveItem.quantity)) {
      throw new Error(`Only ${fmtQty(liveItem.quantity)} ${liveItem.unit || ""} of ${liveItem.item_code} in stock.`);
    }
  }

  const decided = {
    status: decision,
    decided_by: actingUserName(user),
    decided_by_id: user?.id || "",
    decided_date: new Date().toISOString(),
    decision_comment: String(comment || "").trim(),
  };
  await base44.entities.PackagingApproval.update(liveApproval.id, decided);
  if (decision === "Approved") {
    try {
      if (liveApproval.approval_type === "Stock Adjustment") {
        const counted = num(liveApproval.requested_qty);
        await logMovement(liveItem, "Adjustment", counted - num(liveItem.quantity), user, {
          movement_date: liveApproval.movement_date || todayStr(),
          batch_number: liveApproval.batch_number,
          rack_location: liveApproval.rack_location,
          remarks: liveApproval.reason,
          source: "Stock count",
          approval_id: liveApproval.id,
        });
        await setItemQuantity(liveItem, counted);
      } else {
        await issueStock({
          item: liveItem,
          quantity: liveApproval.requested_qty,
          user,
          extras: {
            movement_date: liveApproval.movement_date || todayStr(),
            batch_number: liveApproval.batch_number,
            rack_location: liveApproval.rack_location,
            production_order: liveApproval.production_order,
            production_line: liveApproval.production_line,
            remarks: liveApproval.remarks,
            source: "Approved issue",
            approval_id: liveApproval.id,
          },
        });
      }
      await logAudit(user, "Updated", liveApproval.item_id, `Approved stock ${liveApproval.approval_type.toLowerCase()} for ${liveApproval.item_code}`);
    } catch (err) {
      // Roll back approval status if stock mutation failed so request isn't lost
      try {
        await base44.entities.PackagingApproval.update(liveApproval.id, {
          status: "Pending",
          decided_by: "",
          decided_by_id: "",
          decided_date: null,
          decision_comment: "",
        });
      } catch (rbErr) {
        console.error("[Packaging] Approval rollback failed:", rbErr?.message || rbErr);
        throw new Error(`${err?.message || "Stock update failed"} (and approval rollback failed — please verify request status).`);
      }
      throw err;
    }
  }
};

// Batch / rack balances for one item, rebuilt from its movement log.
export const batchSummary = (movements = []) => {
  const map = new Map();
  movements.forEach((m) => {
    const batch = (m.batch_number || "").trim();
    const rack = (m.rack_location || "").trim();
    const key = `${batch}|${rack}`;
    const row = map.get(key) || { key, batch_number: batch, rack_location: rack, expiry_date: "", quantity: 0 };
    if (m.expiry_date && (!row.expiry_date || m.expiry_date < row.expiry_date)) row.expiry_date = m.expiry_date;
    const qty = num(m.quantity);
    row.quantity += m.type === "Use" ? -qty : qty;
    map.set(key, row);
  });
  return [...map.values()].map((r) => ({ ...r, quantity: Math.round(r.quantity * 1000) / 1000 }));
};

export const loadItemBatches = async (itemId) => {
  const page = await base44.entities.PackagingMovement.filter({ item_id: itemId }, { sort: "created_date", limit: 2000 });
  return batchSummary(page.items || []);
};

// First expired, first out: the oldest expiry date still in stock.
export const fefoBatch = (rows = []) => {
  const available = rows.filter((r) => r.batch_number && r.quantity > 0);
  const dated = available.filter((r) => r.expiry_date).sort((a, b) => a.expiry_date.localeCompare(b.expiry_date));
  return dated[0] || available[0] || null;
};

export const MOVEMENT_CSV_COLUMNS = [
  { label: "Date", key: "movement_date" },
  { label: "Item Code", key: "item_code" },
  { label: "Item", key: "item_name" },
  { label: "Category", key: "category" },
  { label: "Type", key: "type" },
  { label: "Quantity", key: "quantity" },
  { label: "Unit", key: "unit" },
  { label: "Batch", key: "batch_number" },
  { label: "Rack", key: "rack_location" },
  { label: "Production Order", key: "production_order" },
  { label: "User", key: "user_name" },
  { label: "Remarks", key: "remarks" },
];