// Shared logic for the Planning section: product master and machines.
import { base44 } from "@/api/base44Client";
import { actingUserName, appRoleOf, canAccess, isAdminUser } from "@/lib/permissions";
import { eventStamp } from "@/lib/warehouse";

import { productService } from "@/services/productService";
import { supabase } from "@/api/supabaseClient";
import { fetchAllRows } from "@/lib/supabasePagination";

export const PRODUCT_CATEGORIES = ["Sauce", "Paste", "Seasoning", "Honey", "Beverage", "Powder Mix", "OEM", "Other"];
export const MACHINE_STATUSES = ["Active", "Under Maintenance"];
export const INGREDIENT_UNITS = ["kg", "g", "L", "ml", "PCS", "pack", "box"];

// Products and machines are editable by admins, assigned roles, or anyone granted the module.
export const canEditProducts = (user) =>
  isAdminUser(user) || canAccess(user, "product_master") || ["manager", "supervisor", "qa_officer"].includes(appRoleOf(user));
export const canEditMachines = (user) =>
  isAdminUser(user) || canAccess(user, "production_schedule") || canAccess(user, "product_master") || ["manager", "supervisor"].includes(appRoleOf(user));

export const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
export const fmtQty = (v) => num(v).toLocaleString("en-US", { maximumFractionDigits: 3 });

export const loadMachines = async () => {
  return await productService.getMachines();
};

export const loadProducts = async ({ force = false } = {}) => {
  return await productService.getActiveProducts(force);
};

export const loadPackagingItems = async () => {
  return await productService.getPackagingItems();
};

// Warehouse materials (empty when the warehouse list is unused).
export const loadMaterials = async () => {
  try {
    const { data, error } = await fetchAllRows((from, to) =>
      supabase.from('warehouse_items').select('*').not('deleted', 'is', true).order('item_code').range(from, to)
    );
    if (error) {
      console.warn('Could not load warehouse items:', error.message);
      return [];
    }
    return Array.isArray(data) ? data : [];
  } catch (err) {
    console.warn('Could not load warehouse items:', err);
    return [];
  }
};

const upper = (s) => (s || "").trim().toUpperCase();

export const codeExists = (code, products, ignoreId) =>
  products.some((p) => p.id !== ignoreId && upper(p.product_code) === upper(code));

export const logPlanningAudit = async ({ user, module, action, recordId, details, oldValue = "", newValue = "" }) => {
  try {
    await base44.entities.AuditLog.create({
      event_time: new Date().toISOString(),
      event_stamp: eventStamp(),
      user_name: actingUserName(user),
      module,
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