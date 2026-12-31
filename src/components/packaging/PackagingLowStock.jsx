import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { Package, AlertTriangle, ArrowRight } from "lucide-react";
import { fmtQty, isLowStock } from "@/lib/packaging";

export default function PackagingLowStock() {
  const [low, setLow] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    let active = true;
    let timer = null;
    const load = async () => {
      const page = await base44.entities.PackagingItem.filter({ active: true }, { limit: 500, throwOnError: true });
      if (!active) return;
      setLow((page.items || []).filter(isLowStock).sort((a, b) => Number(a.quantity) - Number(b.quantity)));
      setLoadError("");
      setLoading(false);
    };
    const debouncedLoad = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (active) {
          load().catch((err) => {
            console.warn("[PackagingLowStock] Refresh failed:", err?.message || err);
          });
        }
      }, 300);
    };
    load().catch((err) => {
      if (active) {
        setLoadError(err?.message || "Could not load material stock.");
        setLoading(false);
      }
    });
    const unsubscribe = base44.entities.PackagingItem.subscribe(debouncedLoad);
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      if (typeof unsubscribe === "function") unsubscribe();
    };
  }, []);

  if (loading) return null;

  return (
    <div
      className={`rounded-2xl border p-4 shadow-sm ${
        loadError
          ? "border-rose-500/40 bg-rose-500/10"
          : low.length
            ? "border-[#ff9f43]/40 bg-[#ff9f43]/10"
            : "border-[#1e2740] bg-[#131926]"
      }`}
    >
      <div className="flex flex-wrap items-center gap-2.5">
        <div
          className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 ${
            loadError ? "bg-rose-500/20" : low.length ? "bg-[#ff9f43]/20" : "bg-[#00e5ff]/10"
          }`}
        >
          {loadError || low.length ? (
            <AlertTriangle className={`w-4 h-4 ${loadError ? "text-rose-400" : "text-[#ff9f43]"}`} />
          ) : (
            <Package className="w-4 h-4 text-[#00e5ff]" />
          )}
        </div>
        <h3 className="text-white text-sm font-semibold">Material Stock</h3>
        <p className={`text-xs ${loadError ? "text-rose-300" : low.length ? "text-[#ff9f43]" : "text-[#94a3b8]"}`}>
          {loadError ? "Unavailable" : low.length ? `${low.length} low` : "All stocked"}
        </p>
        <Link
          to="/"
          className="ml-auto text-xs text-[#00e5ff] hover:underline inline-flex items-center gap-1 font-medium py-1"
        >
          Overview <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>
      {low.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {low.slice(0, 6).map((item) => (
            <span
              key={item.id}
              className="text-[11px] rounded-full border border-[#ff9f43]/30 bg-[#0e131d] px-2.5 py-1 text-[#e2e8f0]"
            >
              {item.item_code} · {fmtQty(item.quantity)}/{fmtQty(item.min_level)} {item.unit || ""}
            </span>
          ))}
          {low.length > 6 && <span className="text-[11px] text-[#94a3b8] self-center">+{low.length - 6}</span>}
        </div>
      )}
    </div>
  );
}
