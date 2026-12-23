// Links a saved batch to the production order it came from, the downtime events
// logged while it ran, and the ingredient / packaging lots it consumed. The lot
// link works both ways: batch → supplier lots, and supplier lot → finished batches.
import { base44 } from "@/api/base44Client";
import { actingUserName } from "@/lib/permissions";
import { num } from "@/lib/planning";
import { invalidateOrdersCache, loadReceipts, localDateStr } from "@/lib/production";
import { todayStr } from "@/lib/warehouse";

const upper = (v) => (v || "").trim().toUpperCase();

// ---- order link ------------------------------------------------------------
const findOrderForBatch = async (record) => {
  if (!record) return null;
  if (record.order_id) {
    const byId = await base44.entities.ProductionOrder.get(record.order_id).catch(() => null);
    if (byId && !byId.deleted) return byId;
  }
  if (record.order_number) {
    const page = await base44.entities.ProductionOrder.filter({ order_number: record.order_number }, { limit: 1 }).catch(() => ({ items: [] }));
    const match = (page?.items || []).find((o) => !o.deleted);
    if (match) return match;
  }
  return null;
};

const sameRecordedBatch = (entry, record) => {
  if (record?.id && entry?.record_id) return entry.record_id === record.id;
  return Boolean(record?.batch_number && upper(entry?.batch_number) === upper(record.batch_number));
};

// Keeps ProductionOrder.recorded_batches and produced_cartons synced when a batch is edited.
export const syncBatchOnOrder = async ({ record, cartons }) => {
  const order = await findOrderForBatch(record);
  if (!order) return null;
  const entries = order.recorded_batches || [];
  let changed = false;
  const recorded_batches = entries.map((e) => {
    if (!sameRecordedBatch(e, record)) return e;
    const nextCartons = num(cartons);
    if (num(e.cartons) === nextCartons) return e;
    changed = true;
    return { ...e, cartons: nextCartons };
  });
  if (!changed) return order;
  const produced_cartons = recorded_batches.reduce((sum, e) => sum + num(e.cartons), 0);
  const updated = await base44.entities.ProductionOrder.update(order.id, { recorded_batches, produced_cartons });
  invalidateOrdersCache();
  return updated || { ...order, recorded_batches, produced_cartons };
};

// Removes a deleted batch from ProductionOrder.recorded_batches and recalculates produced_cartons.
export const removeBatchFromOrder = async ({ record }) => {
  const order = await findOrderForBatch(record);
  if (!order) return null;
  const entries = order.recorded_batches || [];
  const recorded_batches = entries.filter((e) => !sameRecordedBatch(e, record));
  if (recorded_batches.length === entries.length) return order;
  const produced_cartons = recorded_batches.reduce((sum, e) => sum + num(e.cartons), 0);
  const updated = await base44.entities.ProductionOrder.update(order.id, { recorded_batches, produced_cartons });
  invalidateOrdersCache();
  return updated || { ...order, recorded_batches, produced_cartons };
};

// Saving a batch marks it on the order and adds its cartons to the produced total.
export const recordBatchOnOrder = async ({ order, batchNumber, cartons, recordId, user }) => {
  if (!order) return null;
  const freshOrder = (await findOrderForBatch({ order_id: order.id, order_number: order.order_number })) || order;
  const entries = freshOrder.recorded_batches || [];
  if (
    recordId
      ? entries.some((e) => e.record_id && e.record_id === recordId)
      : entries.some((e) => upper(e.batch_number) === upper(batchNumber))
  ) {
    return freshOrder;
  }
  const recorded_batches = [
    ...entries,
    {
      batch_number: batchNumber,
      cartons: num(cartons),
      record_id: recordId || "",
      recorded_date: new Date().toISOString(),
      recorded_by: actingUserName(user),
    },
  ];
  const produced_cartons = recorded_batches.reduce((sum, e) => sum + num(e.cartons), 0);
  const updated = await base44.entities.ProductionOrder.update(freshOrder.id, { recorded_batches, produced_cartons });
  invalidateOrdersCache();
  return updated || { ...freshOrder, recorded_batches, produced_cartons };
};

// ---- loaders ---------------------------------------------------------------
export const loadDowntimes = async () => {
  const rows = await base44.entities.Downtime.list("-created_date", 1500).catch(() => []);
  return Array.isArray(rows) ? rows : [];
};

export const loadMovements = async () => {
  const rows = await base44.entities.PackagingMovement.list("-created_date", 2000).catch(() => []);
  return Array.isArray(rows) ? rows : [];
};

export { loadReceipts as loadLotReceipts };

// ---- downtime --------------------------------------------------------------
const stampOn = (dateStr, timeStr) => {
  const [y, m, d] = (dateStr || "").split("-").map(Number);
  const [hh, mm] = (timeStr || "00:00").split(":").map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d, hh || 0, mm || 0).getTime();
};

// Downtime on the same machine, inside the order's actual (or planned) window when
// that window falls on the batch production date, otherwise on the same day.
export const downtimeInBatchWindow = ({ record, order, downtimes = [] }) => {
  const machine = upper(record?.machine);
  const date = String(record?.production_date || "").slice(0, 10);
  if (!machine || !date) return [];
  const start = order?.actual_start ? new Date(order.actual_start) : order?.planned_start ? new Date(order.planned_start) : null;
  const end = order?.actual_end ? new Date(order.actual_end) : order?.planned_end ? new Date(order.planned_end) : null;
  const useWindow = !!start && !!end && !Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime()) && localDateStr(start) === date;

  return (downtimes || [])
    .filter((d) => {
      if (d.is_demo) return false;
      if (upper(d.production_line) !== machine) return false;
      const dDate = String(d.shift_date || "").slice(0, 10);
      if (!useWindow) return dDate === date;
      if (dDate !== date) return false;
      const from = stampOn(dDate, d.start_time || "00:00");
      const to = stampOn(dDate, d.end_time || d.start_time || "23:59");
      return from != null && to != null && from < end.getTime() && to > start.getTime();
    })
    .sort((a, b) => (a.start_time || "").localeCompare(b.start_time || ""));
};

// ---- lots ------------------------------------------------------------------
export const ingredientLotsForBatch = ({ record, movements = [], receipts = [] }) => {
  if (!record) return [];
  const orderNo = upper(record?.order_number);
  const batchNo = upper(record?.batch_number);
  const machine = upper(record?.machine);
  const date = String(record?.production_date || "").slice(0, 10);

  const rawMoves = (movements || []).filter((m) => {
    const kind = (m.type || "").toLowerCase();
    const isIssue = kind === "use" || (m.source || "").toLowerCase() === "goods issued";
    if (!isIssue || upper(m.category) !== "RAW MATERIAL") return false;
    if (batchNo && upper(m.batch_number) === batchNo) return true;
    if (orderNo && upper(m.production_order) === orderNo) return true;
    return !!machine && upper(m.production_line) === machine && String(m.movement_date || "").slice(0, 10) === date;
  });

  const byCode = new Map();
  rawMoves.forEach((m) => {
    const code = upper(m.item_code);
    if (!code) return;
    if (byCode.has(code)) {
      byCode.get(code).perBatch += num(m.quantity);
      return;
    }
    const movLot = upper(m.batch_number);
    const matchingReceipts = (receipts || []).filter(
      (r) => upper(r.item_code) === code && (!movLot || upper(r.batch_number) === movLot)
    );
    const sourceReceipts = matchingReceipts.length
      ? matchingReceipts
      : (receipts || []).filter((r) => upper(r.item_code) === code);
    const lots = sourceReceipts
      .map((r) => ({
        lot: r.batch_number || "—",
        supplier: r.supplier || "",
        quantity: num(r.quantity),
        unit: r.unit || m.unit || "",
        expiry_date: r.expiry_date || "",
        date_received: r.date_received || "",
        rack_location: r.rack_location || "",
      }))
      .sort((a, b) => (b.date_received || "").localeCompare(a.date_received || ""));
    byCode.set(code, {
      code: m.item_code || "",
      name: m.item_name || m.item_code || "Material",
      unit: m.unit || "",
      perBatch: num(m.quantity),
      lots,
    });
  });

  return Array.from(byCode.values());
};

export const packagingIssuedForBatch = ({ record, movements = [] }) => {
  const orderNo = upper(record?.order_number);
  const batchNo = upper(record?.batch_number);
  const machine = upper(record?.machine);
  const date = String(record?.production_date || "").slice(0, 10);

  const lines = (movements || []).filter((m) => {
    const kind = (m.type || "").toLowerCase();
    const isIssue = kind === "use" || (m.source || "").toLowerCase() === "goods issued";
    if (!isIssue || upper(m.category) === "RAW MATERIAL") return false;
    if (batchNo && upper(m.batch_number) === batchNo) return true;
    if (orderNo && upper(m.production_order) === orderNo) return true;
    const mDate = String(m.movement_date || "").slice(0, 10);
    return !!machine && upper(m.production_line) === machine && mDate === date;
  });

  const grouped = new Map();
  lines.forEach((m) => {
    const key = upper(m.item_code) || m.item_id || m.item_name;
    const entry = grouped.get(key) || {
      code: m.item_code || "",
      name: m.item_name || m.item_code || "Packaging",
      unit: m.unit || "",
      quantity: 0,
      lots: [],
    };
    entry.quantity += num(m.quantity);
    entry.lots.push({
      lot: m.batch_number || "—",
      rack_location: m.rack_location || "",
      movement_date: m.movement_date || "",
      production_order: m.production_order || "",
      source: m.source || "",
      quantity: num(m.quantity),
    });
    grouped.set(key, entry);
  });
  return Array.from(grouped.values()).sort((a, b) => (a.code || "").localeCompare(b.code || ""));
};

// Forward trace: which finished batches consumed a supplier lot (material/packaging lots from stock movements).
export const batchesUsingLot = ({ lot, records = [], movements = [] }) => {
  const target = upper(lot);
  if (!target) return [];
  const matchingMoves = (movements || []).filter((m) => upper(m.batch_number) === target);
  const orderNumbers = new Set(matchingMoves.map((m) => upper(m.production_order)).filter(Boolean));
  const lineDates = new Set(
    matchingMoves
      .filter((m) => m.production_line && m.movement_date)
      .map((m) => `${upper(m.production_line)}|${String(m.movement_date).slice(0, 10)}`)
  );

  return (records || [])
    .map((record) => {
      const reasons = [];
      if (upper(record.batch_number) === target) reasons.push("Direct batch match");
      if (orderNumbers.size && orderNumbers.has(upper(record.order_number))) reasons.push("Material / packaging issued to this order");
      const ldKey = record.machine && record.production_date ? `${upper(record.machine)}|${String(record.production_date).slice(0, 10)}` : "";
      if (ldKey && lineDates.has(ldKey)) reasons.push("Issued to same machine/date");
      return reasons.length ? { record, via: reasons.join(" · ") } : null;
    })
    .filter(Boolean)
    .sort((a, b) => (b.record.production_date || "").localeCompare(a.record.production_date || ""));
};

// Everything received and issued under one lot number, for the forward trace header.
export const lotDetails = ({ lot, receipts = [], movements = [] }) => {
  const target = upper(lot);
  return {
    receipts: (receipts || []).filter((r) => upper(r.batch_number) === target),
    movements: (movements || []).filter((m) => upper(m.batch_number) === target),
  };
};

// ---- today's schedule ------------------------------------------------------
export const todaysSchedule = ({ orders = [], machines = [], now = new Date() }) => {
  const today = todayStr(now);
  const scheduled = (orders || []).filter(
    (o) => !o.deleted && o.status !== "Cancelled" && localDateStr(o.planned_start) === today
  );
  const isLate = (o) => o.status !== "Completed" && new Date(o.planned_end || o.planned_start).getTime() < now.getTime();

  const planned = scheduled.filter((o) => o.status === "Planned" && !isLate(o)).length;
  const inProgress = scheduled.filter((o) => o.status === "In Progress" && !isLate(o)).length;
  const completed = scheduled.filter((o) => o.status === "Completed").length;
  const delayed = scheduled.filter(isLate).length;

  const busy = new Set(scheduled.map((o) => o.machine).filter(Boolean));
  const idle = (machines || [])
    .filter((m) => m.status !== "Under Maintenance" && !busy.has(m.name))
    .map((m) => m.name);

  return { total: scheduled.length, planned, inProgress, completed, delayed, idle };
};