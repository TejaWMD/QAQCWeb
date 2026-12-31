import { toast } from "sonner";
import { supabase } from "@/api/supabaseClient";
import { productService } from "@/services/productService";
import { productionLines } from "@/lib/shiftLogConstants";
import { DEFAULT_UNITS } from "@/lib/warehouse";
import { DEFAULT_CATEGORIES } from "@/lib/packaging";
import { fetchAllRows } from "@/lib/supabasePagination";

const optionErrorToastTimestamps = new Map();
function notifyOptionReadError(label, message) {
  const now = Date.now();
  if (now - (optionErrorToastTimestamps.get(label) || 0) < 10_000) return;
  optionErrorToastTimestamps.set(label, now);
  toast.error(`Failed to load ${label}: ${message || "Database error"}`);
}

const safeRows = async (promise, label = "options", { silentToast = false } = {}) => {
  try {
    const { data, error } = await promise;
    if (error) {
      console.warn(`[masterOptions] Failed to load ${label}:`, error.message || error);
      if (!silentToast) notifyOptionReadError(label, error.message);
      return [];
    }
    return Array.isArray(data) ? data : [];
  } catch (err) {
    const msg = err?.message || String(err || "Unknown error");
    console.warn(`[masterOptions] Error loading ${label}:`, msg);
    if (!silentToast) notifyOptionReadError(label, msg);
    return [];
  }
};

export async function loadUserOptions() {
  const rows = await safeRows(
    supabase
      .from("users")
      .select("id, name, email, role_label, dept, status")
      .neq("deleted", true)
      .order("name", { ascending: true }),
    "users"
  );
  return rows
    .filter((u) => u.status !== "suspended" && (u.name || u.email))
    .map((u) => {
      const label = u.name || u.email;
      const meta = [u.role_label, u.dept].filter(Boolean).join(" · ");
      return { value: label, label, sublabel: meta || u.email };
    });
}

export async function loadMachineOptions() {
  const rows = await productService.getMachines();
  const active = (rows || []).filter((m) => m.name && m.status !== "Inactive");
  if (active.length > 0) {
    return active.map((m) => ({
      value: m.name,
      label: m.name,
      sublabel: [m.location, m.status].filter(Boolean).join(" · ") || undefined,
    }));
  }
  return productionLines.map((name) => ({ value: name, label: name }));
}

export async function loadMachineLocationOptions() {
  const rows = await productService.getMachines();
  const locs = [...new Set((rows || []).map((m) => m.location).filter(Boolean))];
  return locs.map((l) => ({ value: l, label: l }));
}

export async function loadProductOptions() {
  const rows = await productService.getActiveProducts();
  return (rows || []).map((p) => ({
    ...p,
    value: p.product_code || p.product_name,
    label: p.product_code ? `${p.product_code} — ${p.product_name}` : p.product_name,
    sublabel: [p.display_name, p.brand, p.default_machine, p.carton_size ? `${p.carton_size} pcs/ctn` : ""]
      .filter(Boolean)
      .join(" · "),
  }));
}

export async function loadSupplierOptions() {
  const rows = await safeRows(
    supabase
      .from("suppliers")
      .select("id, name, category, contact_person, status")
      .neq("deleted", true)
      .order("name", { ascending: true }),
    "suppliers"
  );
  return rows
    .filter((s) => s.name && s.status !== "Inactive")
    .map((s) => ({
      value: s.name,
      label: s.name,
      sublabel: [s.category, s.contact_person].filter(Boolean).join(" · ") || undefined,
    }));
}

export async function loadPurchaseOrderOptions() {
  const rows = await safeRows(
    supabase
      .from("purchase_orders")
      .select("id, po_number, supplier_name, status")
      .neq("deleted", true)
      .order("created_at", { ascending: false })
      .limit(300),
    "purchase orders"
  );
  return rows
    .filter((po) => po.po_number)
    .map((po) => ({
      value: po.po_number,
      label: po.po_number,
      sublabel: [po.supplier_name, po.status].filter(Boolean).join(" · ") || undefined,
    }));
}

export async function loadProductionOrderOptions() {
  const rows = await safeRows(
    supabase
      .from("production_orders")
      .select("id, order_number, product_code, product_name, machine, batch_codes, status, planned_start")
      .neq("deleted", true)
      .order("planned_start", { ascending: false })
      .limit(300),
    "production orders"
  );
  return rows
    .filter((o) => o.order_number)
    .map((o) => ({
      ...o,
      value: o.order_number,
      label: o.order_number,
      sublabel: [o.product_code || o.product_name, o.machine, o.status].filter(Boolean).join(" · "),
    }));
}

export async function loadBatchOptions() {
  const rows = await safeRows(
    supabase
      .from("batch_records")
      .select("id, batch_number, product_id, product_code, product_name, machine, production_date")
      .neq("deleted", true)
      .order("production_date", { ascending: false })
      .limit(500),
    "batch records"
  );
  return rows
    .filter((b) => b.batch_number)
    .map((b) => ({
      ...b,
      production_date: b.production_date ? String(b.production_date).slice(0, 10) : "",
      value: b.batch_number,
      label: b.batch_number,
      sublabel: [b.product_code || b.product_name, b.production_date ? String(b.production_date).slice(0, 10) : ""].filter(Boolean).join(" · "),
    }));
}

const extractBatchCodes = (raw) => {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        // fall through to comma split
      }
    }
    return trimmed.split(/[,\n;]+/);
  }
  return [];
};

export async function loadGeneratedBatchOptions() {
  const [batchRows, orderRows] = await Promise.all([
    safeRows(
      supabase
        .from("batch_records")
        .select("id, batch_number, product_id, product_code, product_name, machine, production_date, created_at")
        .neq("deleted", true)
        .order("production_date", { ascending: false })
        .limit(500),
      "batch records"
    ),
    safeRows(
      supabase
        .from("production_orders")
        .select("id, order_number, product_id, product_code, product_name, machine, batch_codes, status, planned_start, created_at")
        .neq("deleted", true)
        .order("planned_start", { ascending: false })
        .limit(500),
      "production orders"
    ),
  ]);

  const byCode = new Map();
  const upsert = (rawCode, entry) => {
    const code = String(rawCode || "").trim().toUpperCase();
    if (!code) return;
    const existing = byCode.get(code);
    if (!existing) {
      byCode.set(code, {
        code,
        product_id: entry.product_id || "",
        product_code: entry.product_code || "",
        product_name: entry.product_name || "",
        machine: entry.machine || "",
        date: entry.date || "",
        order_number: entry.order_number || "",
        sources: new Set(entry.source ? [entry.source] : []),
      });
      return;
    }
    if (entry.source) existing.sources.add(entry.source);
    if (!existing.product_id && entry.product_id) existing.product_id = entry.product_id;
    if (!existing.product_code && entry.product_code) existing.product_code = entry.product_code;
    if (!existing.product_name && entry.product_name) existing.product_name = entry.product_name;
    if (!existing.machine && entry.machine) existing.machine = entry.machine;
    if (!existing.order_number && entry.order_number) existing.order_number = entry.order_number;
    if (entry.date && (!existing.date || entry.date > existing.date)) {
      existing.date = entry.date;
    }
  };

  for (const b of batchRows) {
    const date = b.production_date
      ? String(b.production_date).slice(0, 10)
      : b.created_at
        ? String(b.created_at).slice(0, 10)
        : "";
    upsert(b.batch_number, {
      product_id: b.product_id,
      product_code: b.product_code,
      product_name: b.product_name,
      machine: b.machine,
      date,
      source: "Label Generator",
    });
  }

  for (const o of orderRows) {
    if (String(o.status || "").trim().toLowerCase() === "cancelled") continue;
    const date = o.planned_start
      ? String(o.planned_start).slice(0, 10)
      : o.created_at
        ? String(o.created_at).slice(0, 10)
        : "";
    const codes = extractBatchCodes(o.batch_codes);
    for (const code of codes) {
      upsert(code, {
        product_id: o.product_id,
        product_code: o.product_code,
        product_name: o.product_name,
        machine: o.machine,
        date,
        order_number: o.order_number,
        source: "Production Schedule",
      });
    }
  }

  return Array.from(byCode.values())
    .sort((a, b) => {
      if (a.date !== b.date) return (b.date || "").localeCompare(a.date || "");
      return a.code.localeCompare(b.code);
    })
    .map((item) => {
      const sourceList = Array.from(item.sources);
      const sourceLabel =
        sourceList.length === 2
          ? "Schedule & Label"
          : sourceList[0] || "";
      return {
        value: item.code,
        label: item.code,
        sublabel: [item.product_name || item.product_code, item.date, sourceLabel]
          .filter(Boolean)
          .join(" · "),
        product_id: item.product_id,
        product_code: item.product_code,
        product_name: item.product_name,
        date: item.date,
        sources: sourceList,
      };
    });
}

export async function loadMaterialAndPackagingOptions() {
  const [pkg, wh] = await Promise.all([
    productService.getPackagingItems(),
    safeRows(
      fetchAllRows((from, to) =>
        supabase.from("warehouse_items").select("id, item_code, description, unit, category").neq("deleted", true).order("item_code").range(from, to)
      ),
      "warehouse items"
    ),
  ]);
  const out = [];
  for (const p of pkg || []) {
    const label = p.description ? `${p.item_code} — ${p.description}` : p.item_code;
    out.push({
      id: p.id,
      item_code: p.item_code,
      description: p.description || p.item_code,
      source: "packaging",
      unit: p.unit || "PCS",
      value: p.item_code ? `${p.item_code} — ${p.description || ""}`.replace(/\s—\s$/, "") : (p.description || p.id),
      label,
      sublabel: [p.category, p.unit].filter(Boolean).join(" · "),
    });
  }
  for (const w of wh || []) {
    const label = w.description ? `${w.item_code} — ${w.description}` : w.item_code;
    out.push({
      id: w.id,
      item_code: w.item_code,
      description: w.description || w.item_code,
      source: "warehouse",
      unit: w.unit || "kg",
      value: w.item_code ? `${w.item_code} — ${w.description || ""}`.replace(/\s—\s$/, "") : (w.description || w.id),
      label,
      sublabel: [w.category, w.unit].filter(Boolean).join(" · "),
    });
  }
  return out;
}

export async function loadUnitOptions() {
  const rows = await safeRows(
    supabase.from("warehouse_settings").select("units").eq("key", "warehouse").limit(1),
    "unit options",
    { silentToast: true }
  );
  const units = Array.isArray(rows[0]?.units) && rows[0].units.length ? rows[0].units : DEFAULT_UNITS;
  return units.map((u) => ({ value: u, label: u }));
}

export async function loadPackagingCategoryOptions() {
  const rows = await safeRows(
    supabase.from("packaging_settings").select("categories").eq("key", "packaging_stock").limit(1),
    "packaging categories",
    { silentToast: true }
  );
  const cats =
    Array.isArray(rows[0]?.categories) && rows[0].categories.length
      ? rows[0].categories
      : DEFAULT_CATEGORIES;
  return cats.map((c) => ({ value: c, label: c }));
}

export async function loadProductSettingsOptions() {
  const s = await productService.getProductSettings();
  const brands = (s?.brands || [])
    .filter((b) => b && b.active !== false)
    .map((b) => (typeof b === "string" ? b : b.name))
    .filter(Boolean);
  const channels = (s?.channels || [])
    .filter((c) => c && c.active !== false)
    .map((c) => (typeof c === "string" ? c : c.name))
    .filter(Boolean);
  return {
    brands: brands.map((name) => ({ value: name, label: name })),
    channels: channels.map((name) => ({ value: name, label: name })),
  };
}

export async function loadProductHoldOptions() {
  const rows = await safeRows(
    supabase
      .from("product_holds")
      .select("id, batch_number, product_name, hold_reason, status")
      .neq("deleted", true)
      .order("created_at", { ascending: false })
      .limit(200),
    "product holds"
  );
  return rows.map((h) => ({
    value: h.batch_number ? `${h.batch_number}${h.product_name ? ` — ${h.product_name}` : ""}` : h.id,
    label: h.batch_number ? `${h.batch_number} (${h.status || "Open"})` : h.id,
    sublabel: [h.product_name, h.hold_reason].filter(Boolean).join(" · "),
  }));
}

export async function loadLineTypeOptions() {
  const [prodRows, baseRows] = await Promise.all([
    safeRows(
      fetchAllRows((from, to) =>
        supabase.from("products").select("line_type").neq("deleted", true).order("id", { ascending: true }).range(from, to)
      ),
      "product line types"
    ),
    safeRows(
      fetchAllRows((from, to) =>
        supabase.from("baseline_capacitys").select("packing_line_code").neq("deleted", true).order("id", { ascending: true }).range(from, to)
      ),
      "baseline line codes"
    ),
  ]);
  const vals = new Set();
  for (const r of prodRows) if (r.line_type) vals.add(String(r.line_type).trim());
  for (const r of baseRows) if (r.packing_line_code) vals.add(String(r.packing_line_code).trim());
  return [...vals].sort().map((v) => ({ value: v, label: v }));
}
