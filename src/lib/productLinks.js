// Shared product linking for the batch, warehouse and QA modules: every one of
// them reads finished goods from the Product Master instead of keeping its own
// copy of the product name.
import { loadBatchRecords } from "@/lib/labels";
import { loadProducts } from "@/lib/planning";

// The three fields stored on any record that points at a Product Master item.
export const productLink = (product) => ({
  product_id: product?.id || "",
  product_code: product?.product_code || "",
  product_name: product?.product_name || "",
});

export const productText = (record) =>
  record?.product_code
    ? `${record.product_code}${record.product_name ? ` · ${record.product_name}` : ""}`
    : record?.product_name || "—";

// Batch numbers already recorded for one product, used by the batch pickers.
export const batchesForProduct = (records = [], productId) =>
  !productId
    ? []
    : Array.from(
        new Set(
          records
            .filter((r) => r.product_id === productId)
            .map((r) => r.batch_number)
            .filter(Boolean)
        )
      ).sort();

export const loadProductLinkData = async () => {
  const [products, records] = await Promise.all([loadProducts(), loadBatchRecords()]);
  return { products, records };
};