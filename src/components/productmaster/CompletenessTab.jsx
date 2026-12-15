import React, { useMemo, useState } from "react";
import { productService } from "@/services/productService";
import { useToast } from "@/components/ui/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertTriangle, Check, Download } from "lucide-react";
import InlineCell from "@/components/productmaster/InlineCell";
import {
  auditFieldChanges, canEditProductField, downloadCsv, isBarcodeOnlyProductEditor, num, productCompleteness, productDisplayName, productPayload, productStatus, productToForm,
} from "@/lib/productMaster";
import { inputClass, selectClass, subtleButton, panelClass } from "@/components/planning/styles";
import { TableScrollBox } from "@/components/ui/TableScrollBox";

const Cell = ({ filled, children }) => (
  <span className={filled ? "text-[#64748B]" : "text-amber-700"}>{children}</span>
);

// Finds what is still missing on each product and lets it be fixed in place.
export default function CompletenessTab({ products = [], brands = [], user, onReload }) {
  const { toast } = useToast();
  const [search, setSearch] = useState("");
  const [brand, setBrand] = useState("all");
  const [status, setStatus] = useState("all");
  // Show all products by default so Data Completeness matches Datasheet 1-to-1;
  // users can toggle "Gaps only" to filter down to incomplete items.
  const [onlyGaps, setOnlyGaps] = useState(false);

  const brandNames = useMemo(
    () => [...new Set([...brands, ...products.map((p) => p.brand).filter(Boolean)])].sort(),
    [brands, products]
  );

  const saveField = async (product, field, value) => {
    if (!canEditProductField(user, field)) return;
    try {
      const form = { ...productToForm(product), [field]: value };
      const payload = productPayload(form);
      await productService.updateProduct(product.id, payload);
      await auditFieldChanges({ user, recordId: product.product_code, before: product, after: payload });
      toast({ title: "Saved", description: `${product.product_code} updated` });
      await onReload?.();
    } catch (e) {
      toast({
        variant: "destructive",
        title: "Save failed",
        description: e?.message || `Could not update ${product?.product_code || "product"}`,
      });
    }
  };

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return products
      .filter((p) => brand === "all" || (p.brand || "") === brand)
      .filter((p) => status === "all" || productStatus(p) === status)
      .filter((p) => (onlyGaps ? productCompleteness(p).incomplete : true))
      .filter((p) => !needle || `${p.product_code} ${productDisplayName(p)} ${p.product_name} ${p.brand} ${p.batch_prefix}`.toLowerCase().includes(needle));
  }, [products, search, brand, status, onlyGaps]);

  const exportGaps = () =>
    downloadCsv(
      "product-data-gaps.csv",
      ["Item Code", "Product Name", "Carton Description", "Brand", "Missing"],
      filtered.map((p) => [p.product_code || "", productDisplayName(p), p.product_name || "", p.brand || "", productCompleteness(p).core.join("; ")])
    );

  return (
    <div className="space-y-4">
      <div className={`${panelClass} p-3.5 sm:p-4`}>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3">
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search code or name..." className={`${inputClass} min-h-[44px] sm:min-h-[40px] w-full xl:col-span-2`} />
          <Select value={brand} onValueChange={setBrand}>
            <SelectTrigger className={`${selectClass} min-h-[44px] sm:min-h-[40px] w-full`}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All brands</SelectItem>
              {brandNames.map((b) => <SelectItem key={b} value={b}>{b}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className={`${selectClass} min-h-[44px] sm:min-h-[40px] w-full`}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="Active">Active</SelectItem>
              <SelectItem value="Pending">Pending</SelectItem>
              <SelectItem value="Inactive">Inactive</SelectItem>
            </SelectContent>
          </Select>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setOnlyGaps((v) => !v)} className={`${subtleButton} min-h-[44px] sm:min-h-[40px] flex-1 ${onlyGaps ? "text-amber-700 border-amber-300" : ""}`}>
              <AlertTriangle className="w-4 h-4 mr-1.5 shrink-0" /> {onlyGaps ? "Gaps only" : "All rows"}
            </Button>
            <Button variant="outline" onClick={exportGaps} className={`${subtleButton} min-h-[44px] sm:min-h-[40px] px-3.5 shrink-0`} title="Export gaps" aria-label="Export gaps CSV">
              <Download className="w-4 h-4" />
            </Button>
          </div>
        </div>
      </div>

      <div className={`${panelClass} overflow-hidden`}>
        <TableScrollBox>
        <table className="w-full min-w-[1260px] text-sm">
          <thead>
            <tr className="text-[11px] uppercase tracking-wider text-[#64748B] border-b border-[#E2E8F0]">
              <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">Item Code</th>
              <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">Product Name</th>
              <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">Carton Description</th>
              <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">Batch Code</th>
              <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">Shelf Life</th>
              <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">Batch Output (kg)</th>
              <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">Net Wt (kg)</th>
              <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">SKU Barcode</th>
              <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">Carton Barcode</th>
              <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">Line Type</th>
              <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">Customer</th>
              <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">Missing</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr><td colSpan={12} className="px-3 py-8 text-center text-[#64748B]">No products found.</td></tr>
            ) : filtered.map((p) => {
              const completeness = productCompleteness(p);
              return (
                <tr key={p.id} className="border-b border-[#E2E8F0] hover:bg-[#F1F5F9]">
                  <td className="px-3 py-2 text-[#0F294A] font-semibold whitespace-nowrap">{p.product_code}</td>
                  <td className="px-3 py-2 text-[#0F294A] max-w-[220px] truncate" title={productDisplayName(p)}>{productDisplayName(p) || "—"}</td>
                  <td className="px-3 py-2 text-[#64748B] max-w-[240px] truncate" title={p.product_name}>{p.product_name}</td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <Cell filled={!!p.batch_prefix}>
                      <InlineCell value={p.batch_prefix || ""} onSave={(v) => saveField(p, "batch_prefix", v)} canEdit={canEditProductField(user, "batch_prefix")} />
                    </Cell>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <Cell filled={num(p.shelf_life_months) > 0 || num(p.shelf_life_days) > 0}>
                      <InlineCell type="number" value={num(p.shelf_life_months)} onSave={(v) => saveField(p, "shelf_life_months", v)} canEdit={canEditProductField(user, "shelf_life_months")} />
                    </Cell>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <Cell filled={num(p.batch_output_kg) > 0}>
                      <InlineCell type="number" value={num(p.batch_output_kg)} onSave={(v) => saveField(p, "batch_output_kg", v)} canEdit={canEditProductField(user, "batch_output_kg")} />
                    </Cell>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <Cell filled={num(p.net_weight_kg) > 0}>
                      <InlineCell type="number" value={num(p.net_weight_kg)} onSave={(v) => saveField(p, "net_weight_kg", v)} canEdit={canEditProductField(user, "net_weight_kg")} />
                    </Cell>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <Cell filled={!!p.barcode}>
                      <InlineCell value={p.barcode || ""} onSave={(v) => saveField(p, "barcode", v)} canEdit={canEditProductField(user, "barcode")} />
                    </Cell>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <Cell filled={!!p.carton_barcode}>
                      <InlineCell value={p.carton_barcode || ""} onSave={(v) => saveField(p, "carton_barcode", v)} canEdit={canEditProductField(user, "carton_barcode")} />
                    </Cell>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <Cell filled={!!p.line_type}>
                      <InlineCell value={p.line_type || ""} onSave={(v) => saveField(p, "line_type", v)} canEdit={canEditProductField(user, "line_type")} />
                    </Cell>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <Cell filled={!!p.customer}>
                      <InlineCell value={p.customer || ""} onSave={(v) => saveField(p, "customer", v)} canEdit={canEditProductField(user, "customer")} />
                    </Cell>
                  </td>
                  <td className="px-3 py-2 min-w-[140px]">
                    {completeness.incomplete ? (
                      <span className="text-amber-700 text-xs">{completeness.core.join(", ")}</span>
                    ) : completeness.allMissing.length > 0 ? (
                      <span className="text-[#64748B] text-xs">{completeness.allMissing.join(", ")}</span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-emerald-700 text-xs whitespace-nowrap"><Check className="w-3.5 h-3.5" /> Ready</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </TableScrollBox>
      </div>

      <p className="text-xs text-[#64748B]">
        {filtered.length} / {products.length} products ·{" "}
        {isBarcodeOnlyProductEditor(user)
          ? "Barcodes editable only."
          : "QA edits shelf life & barcodes; Admin edits all."}
      </p>
    </div>
  );
}