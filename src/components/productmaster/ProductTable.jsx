import React, { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Download, Pencil, Trash2 } from "lucide-react";
import InlineCell from "@/components/productmaster/InlineCell";
import {
  PRODUCT_CSV_HEADERS, downloadCsv, num, productDisplayName, productExportRow, productStatus,
} from "@/lib/productMaster";
import { inputClass, selectClass, subtleButton, panelClass } from "@/components/planning/styles";
import { TableScrollBox } from "@/components/ui/TableScrollBox";

const STATUS_STYLE = {
  Active: "bg-emerald-50 text-emerald-700 border-emerald-300",
  Pending: "bg-amber-50 text-amber-700 border-amber-300",
  Inactive: "bg-[#3a4560]/20 text-[#64748B] border-[#3a4560]",
};

const dash = (value) => (Number(value) > 0 ? value : "—");
const cookingTimeHr = (p) =>
  num(p.cooking_time_hr) || (num(p.cooking_time_min) ? Math.round((num(p.cooking_time_min) / 60) * 100) / 100 : 0);

// The master datasheet: one row per Item Code.
export default function ProductTable({
  products = [],
  brands = [],
  customers = [],
  canEdit,
  canEditBarcodesOnly = false,
  onEdit,
  onQuickUpdate,
  onToggleStatus,
  onDelete,
}) {
  const [search, setSearch] = useState("");
  const [brand, setBrand] = useState("all");
  const [customer, setCustomer] = useState("all");
  const [status, setStatus] = useState("all");

  const brandNames = useMemo(
    () => [...new Set([...brands, ...products.map((p) => p.brand).filter(Boolean)])].sort(),
    [brands, products]
  );

  const customerNames = useMemo(
    () => [...new Set([...customers, ...products.map((p) => p.customer).filter(Boolean)])].sort(),
    [customers, products]
  );

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return products
      .filter((p) => brand === "all" || (p.brand || "") === brand)
      .filter((p) => customer === "all" || (p.customer || "") === customer)
      .filter((p) => status === "all" || productStatus(p) === status)
      .filter((p) => !needle || `${p.brand} ${p.product_code} ${productDisplayName(p)} ${p.product_name} ${p.recipe_name} ${p.default_machine} ${p.line_type} ${p.batch_prefix} ${p.barcode} ${p.carton_barcode} ${p.remarks}`.toLowerCase().includes(needle));
  }, [products, search, brand, customer, status]);

  const exportCsv = () =>
    downloadCsv("product-master.csv", PRODUCT_CSV_HEADERS, filtered.map(productExportRow));

  return (
    <div className="space-y-4">
      <div className={`${panelClass} p-3.5 sm:p-4`}>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3">
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search code, name, or barcode..." className={`${inputClass} min-h-[44px] sm:min-h-[40px] w-full xl:col-span-2`} />
          <Select value={brand} onValueChange={setBrand}>
            <SelectTrigger className={`${selectClass} min-h-[44px] sm:min-h-[40px] w-full`}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All brands</SelectItem>
              {brandNames.map((b) => <SelectItem key={b} value={b}>{b}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={customer} onValueChange={setCustomer}>
            <SelectTrigger className={`${selectClass} min-h-[44px] sm:min-h-[40px] w-full`}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All customers</SelectItem>
              {customerNames.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
            </SelectContent>
          </Select>
          <div className="flex gap-2">
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger className={`${selectClass} min-h-[44px] sm:min-h-[40px] w-full`}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                <SelectItem value="Active">Active</SelectItem>
                <SelectItem value="Pending">Pending</SelectItem>
                <SelectItem value="Inactive">Inactive</SelectItem>
              </SelectContent>
            </Select>
            <Button type="button" variant="outline" onClick={exportCsv} className={`${subtleButton} min-h-[44px] sm:min-h-[40px] px-3.5 shrink-0`} title="Export CSV" aria-label="Export CSV">
              <Download className="w-4 h-4" />
            </Button>
          </div>
        </div>
      </div>

      <div className={`${panelClass} overflow-hidden`}>
        <TableScrollBox>
        <table className="w-full min-w-[2100px] text-sm">
          <thead>
            <tr className="text-[11px] uppercase tracking-wider text-[#64748B] border-b border-[#E2E8F0]">
              <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">Brand</th>
              <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">Item Code</th>
              <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">Product Name</th>
              <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">Carton Description</th>
              <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">Recipe Name</th>
              <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">Machine (Tank)</th>
              <th className="text-right font-semibold px-3 py-2.5 whitespace-nowrap">Cooking Time (hr)</th>
              <th className="text-right font-semibold px-3 py-2.5 whitespace-nowrap">Batch Output (kg)</th>
              <th className="text-right font-semibold px-3 py-2.5 whitespace-nowrap">Pcs/Ctn</th>
              <th className="text-right font-semibold px-3 py-2.5 whitespace-nowrap">Net Wt (kg)</th>
              <th className="text-right font-semibold px-3 py-2.5 whitespace-nowrap">Net Fill</th>
              <th className="text-right font-semibold px-3 py-2.5 whitespace-nowrap">Ctn/Batch</th>
              <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">Packaging Line</th>
              <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">Batch Code</th>
              <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">Shelf Life</th>
              <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">SKU Barcode</th>
              <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">Carton Barcode</th>
              <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">Customer</th>
              <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">Remarks</th>
              <th className="text-left font-semibold px-3 py-2.5 whitespace-nowrap">Status</th>
              <th className="px-3 py-2.5 whitespace-nowrap" />
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={21} className="px-3 py-8 text-center text-[#64748B]">
                  {products.length === 0 ? "No products yet." : "No matching products."}
                </td>
              </tr>
            ) : (
              filtered.map((p) => (
                <tr key={p.id} className="border-b border-[#E2E8F0] hover:bg-[#F1F5F9]">
                  <td className="px-3 py-2 text-[#64748B] whitespace-nowrap">{p.brand || "—"}</td>
                  <td className="px-3 py-2 text-[#0F294A] font-semibold whitespace-nowrap">{p.product_code}</td>
                  <td className="px-3 py-2 text-[#0F294A] font-medium max-w-[240px] truncate" title={productDisplayName(p)}>{productDisplayName(p) || "—"}</td>
                  <td className="px-3 py-2 text-[#64748B] max-w-[260px] truncate" title={p.product_name}>{p.product_name}</td>
                  <td className="px-3 py-2 text-[#64748B] max-w-[220px] truncate" title={p.recipe_name || ""}>{p.recipe_name || "—"}</td>
                  <td className="px-3 py-2 text-[#64748B] whitespace-nowrap">{p.default_machine || "—"}</td>
                  <td className="px-3 py-2 text-right text-[#64748B] whitespace-nowrap">{dash(cookingTimeHr(p))}</td>
                  <td className="px-3 py-2 text-right text-[#0F294A] font-medium whitespace-nowrap">
                    {canEdit && onQuickUpdate ? (
                      <div className="inline-flex justify-end">
                        <InlineCell
                          type="number"
                          value={num(p.batch_output_kg) || ""}
                          display={dash(num(p.batch_output_kg))}
                          canEdit={canEdit}
                          onSave={(v) => onQuickUpdate(p, "batch_output_kg", v)}
                        />
                      </div>
                    ) : (
                      dash(num(p.batch_output_kg))
                    )}
                  </td>
                  <td className="px-3 py-2 text-right text-[#64748B] whitespace-nowrap">{dash(num(p.carton_size))}</td>
                  <td className="px-3 py-2 text-right text-[#64748B] whitespace-nowrap">{dash(num(p.net_weight_kg))}</td>
                  <td className="px-3 py-2 text-right text-[#64748B] whitespace-nowrap">{dash(num(p.net_filling_kg))}</td>
                  <td className="px-3 py-2 text-right text-[#64748B] whitespace-nowrap">{dash(num(p.cartons_per_batch))}</td>
                  <td className="px-3 py-2 text-[#64748B] whitespace-nowrap">{p.line_type || "—"}</td>
                  <td className="px-3 py-2 text-[#64748B] whitespace-nowrap">{p.batch_prefix || "—"}</td>
                  <td className="px-3 py-2 text-[#64748B] whitespace-nowrap">{num(p.shelf_life_months) ? `${num(p.shelf_life_months)} mo` : "—"}</td>
                  <td className="px-3 py-2 text-[#64748B] font-mono text-xs whitespace-nowrap">{p.barcode || "—"}</td>
                  <td className="px-3 py-2 text-[#64748B] font-mono text-xs whitespace-nowrap">{p.carton_barcode || "—"}</td>
                  <td className="px-3 py-2 text-[#64748B] whitespace-nowrap">{p.customer || "—"}</td>
                  <td className="px-3 py-2 max-w-[200px] truncate" title={p.remarks?.trim() || ""}>
                    {p.remarks?.trim() ? (
                      <span className="text-[#334155] text-xs">{p.remarks.trim()}</span>
                    ) : (
                      <span className="text-[#94A3B8] text-xs">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <button
                      type="button"
                      disabled={!canEdit}
                      onClick={() => onToggleStatus?.(p)}
                      title={canEdit ? "Switch Active / Inactive" : undefined}
                      className={`text-[11px] font-semibold px-2.5 py-0.5 min-h-[28px] rounded-full border whitespace-nowrap ${STATUS_STYLE[productStatus(p)]} ${canEdit ? "cursor-pointer" : "cursor-default"}`}
                    >
                      {productStatus(p)}
                    </button>
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    {(canEdit || canEditBarcodesOnly) && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => onEdit?.(p)}
                        className="h-10 w-10 sm:h-9 sm:w-9 text-[#64748B] hover:text-[#1D4ED8] hover:bg-[#EBF3FF]"
                        title={canEdit ? "Edit" : "Edit barcodes"}
                        aria-label={canEdit ? "Edit product" : "Edit barcodes"}
                      >
                        <Pencil className="w-4 h-4" />
                      </Button>
                    )}
                    {canEdit && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => onDelete?.(p)}
                        className="h-10 w-10 sm:h-9 sm:w-9 text-[#64748B] hover:text-rose-600 hover:bg-rose-600/10"
                        title="Delete"
                        aria-label="Delete product"
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        </TableScrollBox>
      </div>

      <p className="text-xs text-[#64748B]">{filtered.length} / {products.length} products</p>
    </div>
  );
}