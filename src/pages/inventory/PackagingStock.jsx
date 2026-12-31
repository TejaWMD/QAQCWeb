import React, { Suspense, lazy, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { useToast } from "@/components/ui/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertTriangle, ArrowLeftRight, Boxes, Download, Package, Plus, Search, ShieldCheck, Tag } from "lucide-react";
import ItemCard from "@/components/packaging/ItemCard";
import ItemDialog from "@/components/packaging/ItemDialog";
import StockInDialog from "@/components/packaging/StockInDialog";
import StockUseDialog from "@/components/packaging/StockUseDialog";
import StockCheckDialog from "@/components/packaging/StockCheckDialog";
import ItemDetailDialog from "@/components/packaging/ItemDetailDialog";
import PackagingSettingsDialog from "@/components/packaging/PackagingSettingsDialog";
const PackagingMovements = lazy(() => import("@/pages/inventory/PackagingMovements"));
const PackagingApprovals = lazy(() => import("@/pages/inventory/PackagingApprovals"));
import { actingUserName } from "@/lib/permissions";
import { downloadCsv, eventStamp, todayStr } from "@/lib/warehouse";
import { loadUnitOptions } from "@/lib/masterOptions";
import {
  DEFAULT_UNITS,
  canApproveStock,
  canManagePackaging,
  fmtQty,
  isLowStock,
  isPackagingStaff,
  itemStatus,
  loadPackagingSettings,
} from "@/lib/packaging";

const ITEM_CSV_COLUMNS = [
  { label: "Item Code", key: "item_code" },
  { label: "Description", key: "description" },
  { label: "Category", key: "category" },
  { label: "Quantity", key: "quantity" },
  { label: "Unit", key: "unit" },
  { label: "Minimum Level", key: "min_level" },
  { label: "Qty per Unit", key: "qty_per_unit" },
  { label: "Order Status", key: "order_status" },
];

export default function PackagingStock() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get("tab");
  const activeTab = rawTab === "movements" ? "movements" : rawTab === "approvals" ? "approvals" : "stock";

  const [items, setItems] = useState([]);
  const [pendingIds, setPendingIds] = useState(() => new Set());
  const [pendingCount, setPendingCount] = useState(0);
  const [settings, setSettings] = useState({ id: "", categories: [], threshold: 0 });
  const [units, setUnits] = useState(DEFAULT_UNITS);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [mode, setMode] = useState("all");
  const [itemDialog, setItemDialog] = useState({ open: false, item: null });
  const [inItem, setInItem] = useState(null);
  const [useItem, setUseItem] = useState(null);
  const [checkItem, setCheckItem] = useState(null);
  const [detailItem, setDetailItem] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [itemRows, settingsRes, approvalRes] = await Promise.all([
        base44.entities.PackagingItem.list({ sort: "-created_date", limit: 2000, throwOnError: true }),
        loadPackagingSettings()
          .then((data) => ({ data, error: null }))
          .catch((err) => ({ data: null, error: err })),
        base44.entities.PackagingApproval.filter({ status: "Pending" }, { limit: 500, throwOnError: true })
          .then((data) => ({ data, error: null }))
          .catch((err) => ({ data: null, error: err })),
      ]);
      const allItems = Array.isArray(itemRows) ? itemRows : itemRows?.items || [];
      setItems(allItems.filter((i) => i.active !== false && !i.deleted));
      if (settingsRes.data) {
        setSettings(settingsRes.data);
      } else if (!silent && settingsRes.error) {
        toast({
          title: "Packaging settings unavailable",
          description: settingsRes.error?.message || "Using previously loaded settings.",
          variant: "destructive",
        });
      }
      if (approvalRes.data) {
        const pendingList = Array.isArray(approvalRes.data) ? approvalRes.data : approvalRes.data?.items || [];
        setPendingIds(new Set(pendingList.map((a) => a.item_id).filter(Boolean)));
        setPendingCount(pendingList.length);
      } else if (!silent && approvalRes.error) {
        toast({
          title: "Pending approvals unavailable",
          description: approvalRes.error?.message || "Could not load pending approval count.",
          variant: "destructive",
        });
      }
    } catch (e) {
      if (!silent) toast({ title: "Could not load stock", description: e?.message || "Please try again.", variant: "destructive" });
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    load();
    loadUnitOptions().then((opts) => { if (active) setUnits(opts.map((o) => o.value)); }).catch(() => {});
    let timer = null;
    const safeReload = () => {
      if (!active) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (active) load(true);
      }, 300);
    };
    const unsubItem = base44.entities.PackagingItem.subscribe?.(safeReload);
    const unsubApproval = base44.entities.PackagingApproval.subscribe?.(safeReload);
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      if (typeof unsubItem === "function") unsubItem();
      if (typeof unsubApproval === "function") unsubApproval();
    };
  }, []);

  const audit = async (action, recordId, details) => {
    try {
      await base44.entities.AuditLog.create({
        event_time: new Date().toISOString(),
        event_stamp: eventStamp(),
        user_name: actingUserName(user),
        module: "Material Stock",
        action,
        record_id: recordId,
        details,
      });
    } catch {
      // ignore audit failure
    }
  };

  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      const [history, approvals] = await Promise.all([
        base44.entities.PackagingMovement.filter({ item_id: deleting.id }, { limit: 1, throwOnError: true }),
        base44.entities.PackagingApproval.filter({ item_id: deleting.id }, { limit: 1, throwOnError: true }),
      ]);
      if ((history.items || []).length || (approvals.items || []).length) {
        await base44.entities.PackagingItem.update(deleting.id, { active: false });
        toast({ title: "Item removed", description: `${deleting.description || deleting.item_code} deactivated.` });
        await audit("Updated", deleting.id, `Deactivated ${deleting.item_code}`);
      } else {
        await base44.entities.PackagingItem.delete(deleting.id);
        toast({ title: "Item deleted", description: `${deleting.description || deleting.item_code} removed.` });
        await audit("Deleted", deleting.id, `Deleted ${deleting.item_code}`);
      }
      setDeleting(null);
      await load();
    } catch (e) {
      toast({ title: "Could not remove item", description: e?.message || "Please try again.", variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const allCategories = [...new Set([...(settings.categories || []), ...items.map((i) => i.category).filter(Boolean)])];

  const visible = items.filter((item) => {
    if (mode === "low" && !isLowStock(item)) return false;
    if (category !== "all" && item.category !== category) return false;
    const term = search.trim().toLowerCase();
    if (term && ![item.item_code, item.description, item.name, item.category, item.supplier].some((v) => (v || "").toLowerCase().includes(term))) return false;
    return true;
  });

  const lowCount = items.filter(isLowStock).length;
  const totalUnits = items.reduce((sum, i) => sum + (Number(i.quantity) || 0), 0);

  const onTabChange = (next) => {
    if (next === "movements" || next === "approvals") {
      setSearchParams({ tab: next }, { replace: true });
    } else {
      setSearchParams({}, { replace: true });
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F8FC] p-4 sm:p-6 space-y-4 sm:space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <h2 className="text-[#0F294A] text-xl sm:text-2xl font-bold tracking-tight">Material Stock</h2>
        {activeTab === "stock" && (
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            {isPackagingStaff(user) && (
              <Button
                size="sm"
                onClick={() => setItemDialog({ open: true, item: null })}
                className="min-h-[44px] sm:min-h-[40px] flex-1 sm:flex-none bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs"
              >
                <Plus className="w-4 h-4 mr-1" /> Add Item
              </Button>
            )}
            {canManagePackaging(user) && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setSettingsOpen(true)}
                className="min-h-[44px] sm:min-h-[40px] flex-1 sm:flex-none border-[#E2E8F0] bg-white text-[#0F294A] hover:bg-[#F1F5F9] text-xs"
              >
                <Tag className="w-4 h-4 mr-1" /> Settings
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              onClick={() => downloadCsv(`material-stock-${todayStr()}.csv`, ITEM_CSV_COLUMNS, visible)}
              className="min-h-[44px] sm:min-h-[40px] flex-1 sm:flex-none border-[#E2E8F0] bg-white text-[#0F294A] hover:bg-[#F1F5F9] text-xs"
            >
              <Download className="w-4 h-4 mr-1" /> Export
            </Button>
          </div>
        )}
      </div>

      <Tabs value={activeTab} onValueChange={onTabChange} className="w-full space-y-4">
        <TabsList className="bg-[#F1F5F9] border border-[#E2E8F0] h-auto p-1 flex w-full sm:inline-flex sm:w-auto overflow-x-auto gap-1">
          <TabsTrigger
            value="stock"
            className="min-h-[40px] flex-1 sm:flex-none whitespace-nowrap rounded-full px-3.5 sm:px-4 py-1.5 text-xs sm:text-sm text-[#64748B] hover:text-[#0F294A] data-[state=active]:bg-[#0F294A] data-[state=active]:text-white data-[state=active]:font-semibold"
          >
            <Boxes className="w-3.5 h-3.5 mr-1.5" /> Stock
          </TabsTrigger>
          <TabsTrigger
            value="movements"
            className="min-h-[40px] flex-1 sm:flex-none whitespace-nowrap rounded-full px-3.5 sm:px-4 py-1.5 text-xs sm:text-sm text-[#64748B] hover:text-[#0F294A] data-[state=active]:bg-[#0F294A] data-[state=active]:text-white data-[state=active]:font-semibold"
          >
            <ArrowLeftRight className="w-3.5 h-3.5 mr-1.5" /> Movements
          </TabsTrigger>
          <TabsTrigger
            value="approvals"
            className="min-h-[40px] flex-1 sm:flex-none whitespace-nowrap rounded-full px-3.5 sm:px-4 py-1.5 text-xs sm:text-sm text-[#64748B] hover:text-[#0F294A] data-[state=active]:bg-[#0F294A] data-[state=active]:text-white data-[state=active]:font-semibold"
          >
            <ShieldCheck className="w-3.5 h-3.5 mr-1.5" /> Approvals{pendingCount > 0 ? ` (${pendingCount})` : ""}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="stock" className="mt-0 space-y-4 sm:space-y-5 focus-visible:outline-none">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
            <div className="rounded-2xl border border-[#E2E8F0] bg-white px-4 py-3.5 sm:px-5 sm:py-4 flex items-center gap-3.5 shadow-sm">
              <div className="w-11 h-11 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                <Boxes className="w-5 h-5" />
              </div>
              <div>
                <p className="text-2xl text-[#0F294A] font-bold leading-none">{items.length}</p>
                <p className="text-xs text-[#64748B] mt-1">Total Items</p>
              </div>
            </div>
            <div className="rounded-2xl border border-[#E2E8F0] bg-white px-4 py-3.5 sm:px-5 sm:py-4 flex items-center gap-3.5 shadow-sm">
              <div className="w-11 h-11 rounded-xl bg-rose-50 text-rose-500 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <p className="text-2xl text-[#0F294A] font-bold leading-none">{lowCount}</p>
                <p className="text-xs text-[#64748B] mt-1">Low Stock</p>
              </div>
            </div>
            <div className="rounded-2xl border border-[#E2E8F0] bg-white px-4 py-3.5 sm:px-5 sm:py-4 flex items-center gap-3.5 shadow-sm">
              <div className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                <Package className="w-5 h-5" />
              </div>
              <div>
                <p className="text-2xl text-[#0F294A] font-bold leading-none">{fmtQty(totalUnits)}</p>
                <p className="text-xs text-[#64748B] mt-1">Total Units</p>
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="relative flex-1 w-full">
              <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search items..."
                className="pl-9 w-full min-h-[44px] sm:min-h-[40px] bg-white border-[#E2E8F0] text-[#0F294A]"
              />
            </div>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger className="w-full sm:w-44 min-h-[44px] sm:min-h-[40px] bg-white border-[#E2E8F0] text-[#0F294A]">
                <SelectValue placeholder="All Categories" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Categories</SelectItem>
                {allCategories.map((c) => (
                  <SelectItem key={c} value={c}>{c}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full sm:w-auto">
              <Button
                size="sm"
                variant={mode === "all" ? "default" : "outline"}
                onClick={() => setMode("all")}
                className={
                  mode === "all"
                    ? "min-h-[44px] sm:min-h-[40px] px-4 bg-slate-900 hover:bg-slate-800 text-white font-semibold"
                    : "min-h-[44px] sm:min-h-[40px] px-4 border-[#E2E8F0] bg-white text-[#0F294A] hover:bg-[#F1F5F9]"
                }
              >
                All
              </Button>
              <Button
                size="sm"
                variant={mode === "low" ? "default" : "outline"}
                onClick={() => setMode("low")}
                className={
                  mode === "low"
                    ? "min-h-[44px] sm:min-h-[40px] px-4 bg-slate-900 hover:bg-slate-800 text-white font-semibold"
                    : "min-h-[44px] sm:min-h-[40px] px-4 border-[#E2E8F0] bg-white text-[#0F294A] hover:bg-[#F1F5F9]"
                }
              >
                <AlertTriangle className="w-3.5 h-3.5 mr-1.5" /> Low Stock
              </Button>
            </div>
          </div>

          {loading ? (
            <div className="flex justify-center py-12">
              <div className="w-8 h-8 border-4 border-[#E2E8F0] border-t-[#0F294A] rounded-full animate-spin" />
            </div>
          ) : visible.length === 0 ? (
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-10 text-center">
              <Boxes className="w-8 h-8 text-[#3a465c] mx-auto" />
              <p className="text-[#64748B] text-sm mt-3">
                {items.length === 0 ? "No items yet." : "No matching items."}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-4">
              {visible.map((item) => (
                <ItemCard
                  key={item.id}
                  item={item}
                  status={itemStatus(item, pendingIds.has(item.id))}
                  canOperate={isPackagingStaff(user)}
                  canEdit={isPackagingStaff(user)}
                  canDelete={canApproveStock(user) || isPackagingStaff(user)}
                  onIn={() => setInItem(item)}
                  onUse={() => setUseItem(item)}
                  onCheck={() => setCheckItem(item)}
                  onEdit={() => setItemDialog({ open: true, item })}
                  onDelete={() => setDeleting(item)}
                  onDetail={() => setDetailItem(item)}
                />
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="movements" className="mt-0 focus-visible:outline-none">
          <Suspense fallback={<div className="p-8 text-center text-sm text-[#64748B]">Loading…</div>}>
            <PackagingMovements embedded />
          </Suspense>
        </TabsContent>

        <TabsContent value="approvals" className="mt-0 focus-visible:outline-none">
          <Suspense fallback={<div className="p-8 text-center text-sm text-[#64748B]">Loading…</div>}>
            <PackagingApprovals embedded onChanged={() => load(true)} />
          </Suspense>
        </TabsContent>
      </Tabs>

      <ItemDialog
        open={itemDialog.open}
        item={itemDialog.item}
        user={user}
        categories={allCategories}
        units={units}
        onClose={() => setItemDialog({ open: false, item: null })}
        onSaved={(saved) => {
          const wasEdit = !!itemDialog.item;
          if (saved?.id) {
            setItems((prev) => {
              const filtered = prev.filter((row) => row.id !== saved.id);
              return saved.active !== false && !saved.deleted ? [saved, ...filtered] : filtered;
            });
            toast({ title: wasEdit ? "Item updated" : "Item added" });
          }
          load(true);
        }}
      />
      <StockInDialog
        open={!!inItem}
        item={inItem}
        items={items}
        user={user}
        onClose={() => setInItem(null)}
        onSaved={() => {
          toast({ title: "Stock received", description: "Stock-in recorded." });
          load(true);
        }}
      />
      <StockUseDialog
        open={!!useItem}
        item={useItem}
        user={user}
        threshold={settings.threshold || 0}
        onClose={() => setUseItem(null)}
        onSaved={(result) => {
          toast({
            title: result?.approval ? "Sent for approval" : "Stock issued",
            description: result?.approval
              ? "Exceeds threshold; awaiting supervisor approval."
              : "Stock-out recorded.",
          });
          load(true);
        }}
      />
      <StockCheckDialog
        open={!!checkItem}
        item={checkItem}
        user={user}
        onClose={() => setCheckItem(null)}
        onSaved={() => {
          toast({ title: "Adjustment requested", description: "Submitted for supervisor approval." });
          load(true);
        }}
      />
      <ItemDetailDialog open={!!detailItem} item={detailItem} onClose={() => setDetailItem(null)} />
      <PackagingSettingsDialog
        open={settingsOpen}
        updatedBy={actingUserName(user)}
        onClose={() => setSettingsOpen(false)}
        onSaved={load}
      />

      <Dialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <DialogContent className="bg-white border-[#E2E8F0] text-[#0F294A] max-h-[90dvh] sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-[#0F294A]">Remove {deleting?.description || deleting?.item_code}?</DialogTitle>
            <DialogDescription className="text-[#64748B] text-sm">
              Items with history are deactivated instead of deleted.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={() => setDeleting(null)} className="min-h-[44px] sm:min-h-[40px] w-full sm:w-auto border-[#E2E8F0] text-[#0F294A] hover:bg-[#F1F5F9]">Cancel</Button>
            <Button type="button" onClick={remove} disabled={busy} className="min-h-[44px] sm:min-h-[40px] w-full sm:w-auto bg-rose-600 hover:bg-rose-700 text-white font-semibold">
              {busy ? "Removing..." : "Remove"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
