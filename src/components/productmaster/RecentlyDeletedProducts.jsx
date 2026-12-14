import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { RotateCcw } from "lucide-react";
import { restoreProduct } from "@/lib/productLifecycle";
import { productDisplayName } from "@/lib/productMaster";
import { subtleButton, panelClass } from "@/components/planning/styles";
import { useToast } from "@/components/ui/use-toast";
import { TableScrollBox } from "@/components/ui/TableScrollBox";

const when = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
};

// Deleted products wait here; nothing is ever removed for good.
export default function RecentlyDeletedProducts({ products = [], user, onReload }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState("");

  const restore = async (product) => {
    setBusy(product.id);
    try {
      await restoreProduct({ product, user });
      toast({ title: "Product restored", description: `${product.product_code} restored.` });
      await onReload?.();
    } catch (e) {
      toast({ title: "Could not restore", description: e?.message || "Please try again.", variant: "destructive" });
    } finally {
      setBusy("");
    }
  };

  return (
    <div className={`${panelClass} overflow-hidden`}>
      <TableScrollBox>
        <table className="w-full min-w-[780px] text-sm">
          <thead>
            <tr className="text-[11px] uppercase tracking-wider text-[#64748B] border-b border-[#E2E8F0]">
              <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">Item Code</th>
              <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">Product Name</th>
              <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">Carton Description</th>
              <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">Brand</th>
              <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">Deleted by</th>
              <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">Deleted</th>
              <th className="px-3 py-2.5 whitespace-nowrap" />
            </tr>
          </thead>
          <tbody>
            {products.length === 0 ? (
              <tr><td colSpan={7} className="px-3 py-8 text-center text-[#64748B]">No deleted products.</td></tr>
            ) : products.map((p) => (
              <tr key={p.id} className="border-b border-[#E2E8F0] hover:bg-[#F1F5F9]">
                <td className="px-3 py-2 text-[#0F294A] font-semibold whitespace-nowrap">{p.product_code}</td>
                <td className="px-3 py-2 text-[#0F294A] max-w-[220px] truncate" title={productDisplayName(p)}>{productDisplayName(p) || "—"}</td>
                <td className="px-3 py-2 text-[#64748B] max-w-[260px] truncate" title={p.product_name}>{p.product_name}</td>
                <td className="px-3 py-2 text-[#64748B] whitespace-nowrap">{p.brand || "—"}</td>
                <td className="px-3 py-2 text-[#64748B] whitespace-nowrap">{p.deleted_by || "—"}</td>
                <td className="px-3 py-2 text-[#64748B] whitespace-nowrap">{when(p.deleted_at || p.deleted_date)}</td>
                <td className="px-3 py-2 text-right whitespace-nowrap">
                  <Button type="button" variant="outline" onClick={() => restore(p)} disabled={busy === p.id} className={`${subtleButton} min-h-[40px] sm:min-h-[36px] whitespace-nowrap`}>
                    <RotateCcw className="w-3.5 h-3.5 mr-1.5" /> Restore
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableScrollBox>
    </div>
  );
}