import { base44 } from "@/api/base44Client";
import { supabase } from "@/api/supabaseClient";
import { productUsage, usageSummary } from "@/lib/productLifecycle";
import { productService } from "@/services/productService";

/**
 * Deletes a record by entity name and cleans up any cross-table references
 * so no stale foreign IDs remain in linked modules.
 */
export async function deleteEntityWithCleanup(entity, id) {
  if (!entity || !id) return;

  if (entity === "CAPA") {
    await base44.entities.FillCheck.updateMany({ capa_id: id }, { capa_id: "" });
  }

  if (["HACCPCheck", "ProductHold", "FillCheck", "QualityDefect", "Downtime", "Request"].includes(entity)) {
    await base44.entities.CAPA.updateMany({ source_record_id: id }, { source_record_id: null });
  }

  await base44.entities[entity].delete(id);
}

/**
 * Deletes a warehouse rack if unused, or deactivates it if inventory items
 * or packaging items still reference its rack_code.
 */
export async function deleteWarehouseRackSafely(rack) {
  if (!rack?.id) return { action: "none" };
  const code = rack.rack_code;

  const [whCount, pkgCount, pkgMovCount, wmsCount] = await Promise.all([
    code ? base44.entities.GoodsReceipt.count({ rack_location: code, deleted: { $ne: true } }, { throwOnError: true }) : 0,
    code ? base44.entities.PackagingItem.count({ default_rack: code, deleted: { $ne: true } }, { throwOnError: true }) : 0,
    code ? base44.entities.PackagingMovement.count({ rack_location: code, deleted: { $ne: true } }, { throwOnError: true }) : 0,
    code ? base44.entities.WmsStockItem.count({ rack: code, deleted: { $ne: true }, status: { $ne: "shipped" } }, { throwOnError: true }) : 0,
  ]);

  const refCount = (whCount || 0) + (pkgCount || 0) + (pkgMovCount || 0) + (wmsCount || 0);
  if (refCount > 0) {
    await base44.entities.WarehouseRack.update(rack.id, { status: "Inactive" });
    return { action: "deactivated", refCount };
  }

  await base44.entities.WarehouseRack.delete(rack.id);
  return { action: "deleted", refCount: 0 };
}

/**
 * Soft-deletes a product only after verifying it is not referenced by active
 * production orders, batch records, yields, fill checks, or rework.
 */
export async function archiveProductSafely(product, deletedBy = "Admin") {
  if (!product?.id) return;
  const usage = await productUsage({
    id: product.id,
    product_code: product.product_code,
  });
  if (usage.length > 0) {
    throw new Error(`Cannot delete ${product.product_code}: still used by ${usageSummary(usage)}.`);
  }
  const now = new Date().toISOString();
  const [salesRes, invRes] = await Promise.all([
    supabase.from("sales_planning").update({ deleted: true, updated_at: now }).eq("product_id", product.id),
    supabase.from("finished_goods_inventory").update({ deleted: true, updated_at: now }).eq("product_id", product.id),
  ]);
  if (salesRes.error) throw new Error(`Failed to archive sales planning links: ${salesRes.error.message}`);
  if (invRes.error) throw new Error(`Failed to archive inventory links: ${invRes.error.message}`);
  await productService.softDeleteProduct(product.id, deletedBy);
}

/**
 * Archives a machine only if no active (Planned / In Progress) production
 * orders are currently scheduled on it.
 */
export async function archiveMachineSafely(machineId, machineName) {
  if (!machineId) return;
  if (machineName) {
    const { data: activeOrders, error: ordersErr } = await supabase
      .from("production_orders")
      .select("id, order_number, status")
      .eq("machine", machineName)
      .neq("deleted", true)
      .in("status", ["Planned", "In Progress"])
      .limit(5);
    if (ordersErr) throw new Error(ordersErr.message);

    if (activeOrders && activeOrders.length > 0) {
      const nums = activeOrders.map((o) => o.order_number || o.id).join(", ");
      throw new Error(`Cannot remove "${machineName}": active order(s) ${nums} are assigned to it.`);
    }
  }

  const now = new Date().toISOString();
  if (machineName) {
    const { error: prodErr } = await supabase
      .from("products")
      .update({ default_machine: "", updated_at: now })
      .eq("default_machine", machineName);
    if (prodErr) throw new Error(prodErr.message);
  }

  const { error } = await supabase
    .from("machines")
    .update({ deleted: true, updated_at: now })
    .eq("id", machineId);
  if (error) {
    throw new Error(error.message);
  }
}
