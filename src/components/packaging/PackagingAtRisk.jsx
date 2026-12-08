import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { AlertTriangle } from "lucide-react";
import { fmtQty } from "@/lib/packaging";
import { productService } from "@/services/productService";

// Upcoming active Production Orders versus packaging stock on hand, using Product Master
// packaging_per_carton recipes (and falling back to item.linked_product if configured).
export default function PackagingAtRisk() {
  const [risks, setRisks] = useState([]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      const [orders, products, itemsPage] = await Promise.all([
        base44.entities.ProductionOrder.list("-created_date", 500).catch(() => []),
        productService.getActiveProducts().catch(() => []),
        base44.entities.PackagingItem.filter({ active: true }, { limit: 1000 }).catch(() => ({ items: [] })),
      ]);
      if (!active) return;

      const activeOrders = (Array.isArray(orders) ? orders : []).filter(
        (o) => !o?.deleted && ["Planned", "Scheduled", "In Progress"].includes(o?.status)
      );
      const items = (itemsPage?.items || []).filter((i) => i.active !== false && !i.deleted);
      if (!activeOrders.length || !items.length) {
        setRisks([]);
        return;
      }

      const prodById = new Map();
      const prodByCode = new Map();
      const prodByName = new Map();
      (products || []).forEach((p) => {
        if (p.id) prodById.set(p.id, p);
        if (p.product_code) prodByCode.set(String(p.product_code).trim().toLowerCase(), p);
        if (p.product_name) prodByName.set(String(p.product_name).trim().toLowerCase(), p);
      });

      const itemByCode = new Map();
      const itemById = new Map();
      items.forEach((it) => {
        if (it.id) itemById.set(it.id, it);
        if (it.item_code) itemByCode.set(String(it.item_code).trim().toLowerCase(), it);
      });

      // Accumulate required packaging quantity per PackagingItem ID from Product.packaging_per_carton
      const requiredByItemId = new Map();
      activeOrders.forEach((order) => {
        const remainingCartons = Math.max(
          0,
          (Number(order.quantity_cartons) || 0) - (Number(order.produced_cartons) || 0)
        );
        if (remainingCartons <= 0) return;

        const prod =
          (order.product_id && prodById.get(order.product_id)) ||
          (order.product_code && prodByCode.get(String(order.product_code).trim().toLowerCase())) ||
          (order.product_name && prodByName.get(String(order.product_name).trim().toLowerCase())) ||
          null;

        const recipe = Array.isArray(prod?.packaging_per_carton) ? prod.packaging_per_carton : [];
        recipe.forEach((line) => {
          const perCtn = Number(line?.quantity ?? line?.qty_per_carton ?? line?.qty ?? 0);
          if (perCtn <= 0) return;
          const codeKey = String(line?.item_code || "").trim().toLowerCase();
          const matchedItem = (line?.item_id && itemById.get(line.item_id)) || (codeKey && itemByCode.get(codeKey));
          if (!matchedItem) return;
          requiredByItemId.set(matchedItem.id, (requiredByItemId.get(matchedItem.id) || 0) + remainingCartons * perCtn);
        });
      });

      // Fallback for legacy items with linked_product + qty_per_unit
      items
        .filter((i) => i.linked_product && Number(i.qty_per_unit) > 0 && !requiredByItemId.has(i.id))
        .forEach((item) => {
          const needle = item.linked_product.trim().toLowerCase();
          const plannedCartons = activeOrders
            .filter((o) => String(o.product_name || "").toLowerCase().includes(needle))
            .reduce((sum, o) => sum + Math.max(0, (Number(o.quantity_cartons) || 0) - (Number(o.produced_cartons) || 0)), 0);
          if (plannedCartons > 0) {
            requiredByItemId.set(item.id, plannedCartons * Number(item.qty_per_unit));
          }
        });

      const next = [];
      requiredByItemId.forEach((required, itemId) => {
        const item = itemById.get(itemId);
        if (!item) return;
        const onHand = Number(item.quantity || 0);
        if (required > onHand) {
          next.push({ item, required, shortfall: required - onHand });
        }
      });
      next.sort((a, b) => b.shortfall - a.shortfall);
      setRisks(next);
    };
    load().catch(() => { if (active) setRisks([]); });
    return () => { active = false; };
  }, []);

  if (!risks.length) return null;

  return (
    <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 mb-6">
      <div className="flex flex-wrap items-center gap-2">
        <AlertTriangle className="w-5 h-5 text-amber-600" />
        <h3 className="text-sm font-semibold text-amber-800">Packaging at risk</h3>
        <Link to="/packaging-stock" className="ml-auto text-xs font-medium text-amber-700 hover:underline">Material Stock</Link>
      </div>
      <ul className="mt-2 space-y-1">
        {risks.map(({ item, required, shortfall }) => (
          <li key={item.id} className="text-xs text-amber-800">
            <span className="font-semibold">{item.item_code}</span> · upcoming orders need {fmtQty(required)} {item.unit || ""},
            only {fmtQty(item.quantity)} in stock (short {fmtQty(shortfall)})
          </li>
        ))}
      </ul>
    </div>
  );
}