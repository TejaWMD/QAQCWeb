import React, { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TableScrollBox } from "@/components/ui/TableScrollBox";
import { Download, RotateCcw } from "lucide-react";
import { MOVEMENT_CSV_COLUMNS, MOVEMENT_TYPES, fmtQty, loadPackagingSettings } from "@/lib/packaging";
import { downloadCsv, todayStr } from "@/lib/warehouse";
import { fmtDay } from "@/lib/labels";

const FIELD = "w-full min-h-[44px] sm:min-h-[40px] bg-white border-[#E2E8F0] text-[#0F294A]";
const EMPTY = { from: "", to: "", item: "all", category: "all", type: "all", user: "all" };

const TYPE_STYLES = {
  In: "text-emerald-700",
  Use: "text-[#1D4ED8]",
  Adjustment: "text-amber-700",
};

const buildQuery = (f) => {
  const query = {};
  const range = {};
  if (f.from) range.$gte = f.from;
  if (f.to) range.$lte = f.to;
  if (Object.keys(range).length) query.movement_date = range;
  if (f.item !== "all") query.item_id = f.item;
  if (f.category !== "all") query.category = f.category;
  if (f.type !== "all") query.type = f.type;
  if (f.user !== "all") query.user_name = f.user;
  return query;
};

export default function PackagingMovements({ embedded = false }) {
  const [filters, setFilters] = useState(EMPTY);
  const [rows, setRows] = useState([]);
  const [items, setItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [users, setUsers] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const lastFilterKeyRef = useRef("");

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [itemRows, settings] = await Promise.all([
          base44.entities.PackagingItem.list({ sort: "item_code", limit: 500, throwOnError: true }),
          loadPackagingSettings(),
        ]);
        if (!mounted) return;
        setItems(Array.isArray(itemRows) ? itemRows : []);
        setCategories(settings.categories);
        const distinct = await base44.entities.PackagingMovement.list({ distinct: "user_name", throwOnError: true });
        if (mounted) setUsers((distinct.items || []).filter(Boolean));
      } catch (err) {
        if (mounted) {
          setUsers([]);
          toast.error(err?.message || "Could not load movement filter options.");
        }
      }
    })();
    let timer = null;
    const unsub = base44.entities.PackagingMovement.subscribe?.(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        setRefreshTick((t) => t + 1);
      }, 300);
    });
    return () => {
      mounted = false;
      if (timer) clearTimeout(timer);
      if (typeof unsub === "function") unsub();
    };
  }, []);

  useEffect(() => {
    let alive = true;
    const filterKey = JSON.stringify(filters);
    const filterChanged = lastFilterKeyRef.current !== filterKey;
    lastFilterKeyRef.current = filterKey;
    if (filterChanged) setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const page = await base44.entities.PackagingMovement.filter(buildQuery(filters), { sort: "-created_date", limit: 100, throwOnError: true });
        if (!alive) return;
        setRows(page.items || []);
        setCursor(page.next_cursor || null);
        setHasMore(!!page.has_more);
      } catch (e) {
        if (alive && filterChanged) toast.error(e?.message || "Could not load stock movements.");
      } finally {
        if (alive) setLoading(false);
      }
    }, 250);
    return () => { alive = false; clearTimeout(timer); };
  }, [filters, refreshTick]);

  const loadMore = async () => {
    if (!cursor) return;
    setLoadingMore(true);
    try {
      const page = await base44.entities.PackagingMovement.filter(buildQuery(filters), { sort: "-created_date", limit: 100, cursor, throwOnError: true });
      setRows((prev) => [...prev, ...(page.items || [])]);
      setCursor(page.next_cursor || null);
      setHasMore(!!page.has_more);
    } catch (e) {
      toast.error(e?.message || "Could not load more movements.");
    } finally {
      setLoadingMore(false);
    }
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      const page = await base44.entities.PackagingMovement.filter(buildQuery(filters), { sort: "-created_date", limit: 1000, throwOnError: true });
      downloadCsv(`stock-movements-${todayStr()}.csv`, MOVEMENT_CSV_COLUMNS, page.items || []);
    } catch (e) {
      toast.error(e?.message || "Could not export stock movements.");
    } finally {
      setExporting(false);
    }
  };

  const set = (key, value) => setFilters((f) => ({ ...f, [key]: value }));
  const hasFilters = Object.entries(filters).some(([k, v]) => v !== EMPTY[k]);

  return (
    <div className={embedded ? "space-y-4 sm:space-y-5" : "min-h-screen bg-[#F6F8FC] p-4 sm:p-6 space-y-4 sm:space-y-5"}>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        {!embedded ? (
          <h2 className="text-[#0F294A] text-xl sm:text-2xl font-bold tracking-tight">Stock Movements</h2>
        ) : (
          <p className="text-xs text-[#64748B]">{loading ? "Loading…" : `${rows.length} movements`}</p>
        )}
        <div className="flex items-center gap-2 w-full sm:w-auto">
          {hasFilters && (
            <Button onClick={() => setFilters(EMPTY)} size="sm" variant="ghost" className="min-h-[44px] sm:min-h-[40px] flex-1 sm:flex-none text-[#64748B] hover:text-[#0F294A]">
              <RotateCcw className="w-4 h-4 mr-1.5" /> Clear
            </Button>
          )}
          <Button onClick={exportCsv} disabled={exporting} size="sm" variant="outline" className="min-h-[44px] sm:min-h-[40px] flex-1 sm:flex-none border-[#E2E8F0] bg-white text-[#0F294A] hover:bg-[#F1F5F9]">
            <Download className="w-4 h-4 mr-1.5" /> {exporting ? "Exporting..." : "Export CSV"}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        <Input type="date" aria-label="From date" title="From date" value={filters.from} onChange={(e) => set("from", e.target.value)} className={FIELD} />
        <Input type="date" aria-label="To date" title="To date" value={filters.to} onChange={(e) => set("to", e.target.value)} className={FIELD} />
        <Select value={filters.item} onValueChange={(v) => set("item", v)}>
          <SelectTrigger className={FIELD}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All items</SelectItem>
            {items.map((i) => <SelectItem key={i.id} value={i.id}>{i.item_code}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={filters.category} onValueChange={(v) => set("category", v)}>
          <SelectTrigger className={FIELD}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All categories</SelectItem>
            {categories.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={filters.type} onValueChange={(v) => set("type", v)}>
          <SelectTrigger className={FIELD}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All types</SelectItem>
            {MOVEMENT_TYPES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={filters.user} onValueChange={(v) => set("user", v)}>
          <SelectTrigger className={FIELD}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All users</SelectItem>
            {users.map((u) => <SelectItem key={u} value={u}>{u}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      <div className="rounded-xl border border-[#E2E8F0] bg-white overflow-hidden">
        <TableScrollBox>
          <Table className="min-w-[840px]">
            <TableHeader>
              <TableRow className="border-[#E2E8F0] hover:bg-transparent">
                <TableHead className="text-[#64748B] whitespace-nowrap">Date</TableHead>
                <TableHead className="text-[#64748B] whitespace-nowrap">Item</TableHead>
                <TableHead className="text-[#64748B] whitespace-nowrap">Type</TableHead>
                <TableHead className="text-[#64748B] text-right whitespace-nowrap">Qty</TableHead>
                <TableHead className="text-[#64748B] whitespace-nowrap">Batch</TableHead>
                <TableHead className="text-[#64748B] whitespace-nowrap">Rack</TableHead>
                <TableHead className="text-[#64748B] whitespace-nowrap">Order</TableHead>
                <TableHead className="text-[#64748B] whitespace-nowrap">User</TableHead>
                <TableHead className="text-[#64748B] whitespace-nowrap">Remarks</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {!loading && rows.length === 0 && (
                <TableRow><TableCell colSpan={9} className="text-[#64748B] text-center py-8">No movements.</TableCell></TableRow>
              )}
              {rows.map((m) => (
                <TableRow key={m.id} className="border-[#E2E8F0] hover:bg-[#F1F5F9]">
                  <TableCell className="text-[#64748B] whitespace-nowrap">{fmtDay(m.movement_date || m.created_date)}</TableCell>
                  <TableCell className="text-[#0F294A] font-medium whitespace-nowrap">{m.item_code}</TableCell>
                  <TableCell className={`font-medium whitespace-nowrap ${TYPE_STYLES[m.type] || "text-[#64748B]"}`}>{m.type}</TableCell>
                  <TableCell className="text-right text-[#0F294A] whitespace-nowrap">
                    {m.type === "Adjustment" && Number(m.quantity) > 0 ? "+" : ""}
                    {fmtQty(m.quantity)} <span className="text-[#64748B]">{m.unit}</span>
                  </TableCell>
                  <TableCell className="text-[#64748B] whitespace-nowrap">{m.batch_number || "—"}</TableCell>
                  <TableCell className="text-[#64748B] whitespace-nowrap">{m.rack_location || "—"}</TableCell>
                  <TableCell className="text-[#64748B] whitespace-nowrap">{m.production_order || "—"}</TableCell>
                  <TableCell className="text-[#64748B] whitespace-nowrap">{m.user_name || "—"}</TableCell>
                  <TableCell className="text-[#64748B] max-w-[240px] truncate" title={m.remarks}>{m.remarks || "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableScrollBox>
        {hasMore && (
          <div className="p-3 border-t border-[#E2E8F0] text-center">
            <Button variant="outline" onClick={loadMore} disabled={loadingMore} className="min-h-[44px] sm:min-h-[40px] w-full sm:w-auto border-[#E2E8F0] bg-transparent text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F294A]">
              {loadingMore ? "Loading…" : "Load more"}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
