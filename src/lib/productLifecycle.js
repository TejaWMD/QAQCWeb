// Product Master lifecycle: what uses a product, status changes and the
// soft delete that only moves a product to Recently Deleted.
import { productService } from "@/services/productService";
import { base44 } from "@/api/base44Client";
import { supabase } from "@/api/supabaseClient";
import { actingUserName } from "@/lib/permissions";
import { logProductAudit, productStatus } from "@/lib/productMaster";

const REFERENCING = [
  ["ProductionOrder", "production order(s)"],
  ["BatchRecord", "batch record(s)"],
  ["BatchYield", "batch yield(s)"],
  ["FillCheck", "fill check(s)"],
  ["ReworkRecord", "rework record(s)"],
  ["ProductHold", "product hold(s)"],
  ["QualityDefect", "quality defect(s)"],
];

// Records that point at this product, by id or by Item Code.
export const productUsage = async (product) => {
  const results = await Promise.all(
    REFERENCING.map(async ([entity, label]) => {
      const [byId, byCode] = await Promise.all([
        product.id ? base44.entities[entity].count({ product_id: product.id, deleted: { $ne: true } }, { throwOnError: true }) : 0,
        product.product_code ? base44.entities[entity].count({ product_code: product.product_code, deleted: { $ne: true } }, { throwOnError: true }) : 0,
      ]);
      return { entity, label, count: Math.max(byId || 0, byCode || 0) };
    })
  );
  const wmsCount = product.product_code
    ? await base44.entities.WmsStockItem.count({
        item_code: product.product_code,
        status: { $ne: "shipped" },
        deleted: { $ne: true },
      }, { throwOnError: true })
    : 0;
  if (wmsCount > 0) {
    results.push({ entity: "WmsStockItem", label: "active WMS stock batch(es)", count: wmsCount });
  }
  return results.filter((row) => row.count > 0);
};

export const usageSummary = (rows = []) => rows.map((row) => `${row.count} ${row.label}`).join(", ");

export const setProductStatus = async ({ product, status, user }) => {
  await productService.updateProduct(product.id, { status });
  await logProductAudit({
    user,
    action: status === "Active" ? "Activated" : "Deactivated",
    recordId: product.product_code,
    details: `${product.product_code} set to ${status}`,
    oldValue: productStatus(product),
    newValue: status,
  });
};

// A product used anywhere can only be set to Inactive; an unused one may be deleted.
export const deleteProduct = async ({ product, user }) => {
  const usage = await productUsage(product);
  if (usage.length) return { blocked: true, usage };
  const now = new Date().toISOString();
  const [salesRes, invRes] = await Promise.all([
    supabase.from("sales_planning").update({ deleted: true, updated_at: now }).eq("product_id", product.id),
    supabase.from("finished_goods_inventory").update({ deleted: true, updated_at: now }).eq("product_id", product.id),
  ]);
  if (salesRes.error) throw new Error(`Failed to archive sales planning links: ${salesRes.error.message}`);
  if (invRes.error) throw new Error(`Failed to archive inventory links: ${invRes.error.message}`);
  await productService.softDeleteProduct(product.id, actingUserName(user));
  await logProductAudit({
    user,
    action: "Deleted",
    recordId: product.product_code,
    details: `${product.product_code} moved to Recently Deleted`,
    oldValue: productStatus(product),
    newValue: "Deleted",
  });
  return { blocked: false, usage };
};

export const restoreProduct = async ({ product, user }) => {
  await productService.restoreProduct(product.id);
  const now = new Date().toISOString();
  const [salesRes, invRes] = await Promise.all([
    supabase.from("sales_planning").update({ deleted: false, updated_at: now }).eq("product_id", product.id),
    supabase.from("finished_goods_inventory").update({ deleted: false, updated_at: now }).eq("product_id", product.id),
  ]);
  if (salesRes.error) throw new Error(`Failed to restore sales planning links: ${salesRes.error.message}`);
  if (invRes.error) throw new Error(`Failed to restore inventory links: ${invRes.error.message}`);
  await logProductAudit({
    user,
    action: "Restored",
    recordId: product.product_code,
    details: `${product.product_code} restored from Recently Deleted`,
    oldValue: "Deleted",
    newValue: "Active",
  });
};