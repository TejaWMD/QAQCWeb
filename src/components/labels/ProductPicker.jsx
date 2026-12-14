import React, { useEffect, useMemo, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { Check, ChevronDown, Search } from "lucide-react";
import { inputClass } from "@/components/planning/styles";

// Searchable product dropdown over the Product Master.
export default function ProductPicker({ products = [], value, onChange, disabled }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef(null);
  const selected = products.find((p) => p.id === value) || null;

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const { matches, totalMatches } = useMemo(() => {
    const term = query.trim().toLowerCase();
    const all = products.filter(
      (p) => !term || `${p.product_name} ${p.display_name || ""} ${p.product_code} ${p.carton_barcode || ""}`.toLowerCase().includes(term)
    );
    return { matches: all.slice(0, 60), totalMatches: all.length };
  }, [products, query]);

  const pick = (product) => {
    onChange(product);
    setOpen(false);
    setQuery("");
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        className={`w-full min-h-[42px] flex items-center justify-between gap-2 rounded-md border border-[#E2E8F0] bg-[#F6F8FC] px-3 py-2 text-sm text-left disabled:opacity-50 ${selected ? "text-[#0F294A]" : "text-[#64748B]"}`}
      >
        <span className="truncate">
          {selected ? `${selected.product_name}` : "Select product"}
          {selected?.product_code ? <span className="text-[#64748B]"> · {selected.product_code}</span> : null}
        </span>
        <ChevronDown className="w-4 h-4 opacity-60 shrink-0" />
      </button>

      {open && (
        <div className="absolute z-30 mt-1 w-full rounded-lg border border-[#E2E8F0] bg-white shadow-xl">
          <div className="flex items-center gap-2 border-b border-[#E2E8F0] px-2.5 py-1.5">
            <Search className="w-4 h-4 text-[#64748B] shrink-0" />
            <Input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name or code..."
              className={`${inputClass} h-9 border-0 shadow-none focus-visible:ring-0 text-sm`}
            />
          </div>
          <div className="max-h-64 overflow-y-auto py-1">
            {matches.length === 0 ? (
              <p className="px-3 py-2.5 text-xs text-[#64748B]">No matching products.</p>
            ) : (
              matches.map((product) => (
                <button
                  key={product.id}
                  type="button"
                  onClick={() => pick(product)}
                  className="w-full min-h-[40px] sm:min-h-[34px] flex items-center justify-between gap-2 px-3 py-2 text-sm text-left text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F294A]"
                >
                  <span className="truncate">
                    {product.product_name}
                    <span className="text-[11px] text-[#64748B] ml-1.5">{product.product_code}</span>
                  </span>
                  {product.id === value && <Check className="w-4 h-4 text-[#1D4ED8] shrink-0" />}
                </button>
              ))
            )}
            {totalMatches > matches.length && (
              <p className="px-3 py-1.5 text-[11px] text-[#64748B] border-t border-[#E2E8F0]">
                Showing {matches.length} of {totalMatches} — type to filter.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}