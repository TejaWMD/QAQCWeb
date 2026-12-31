import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/api/supabaseClient';
import { base44 } from '@/api/base44Client';
import {
  calculateShortageAndPriority,
  optimizeProductionSequence,
  PlanningCalculation,
} from '@/lib/planningCalc';
import {
  buildBatchCodes,
  invalidateOrdersCache,
  loadProductionSettings,
  localDateStr,
  logProductionAudit,
  nextOrderNumber,
} from '@/lib/production';
import { fetchAllRows } from '@/lib/supabasePagination';
import { todayStr } from '@/lib/warehouse';
import { useAuth } from '@/lib/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { toast } from 'sonner';
import { Factory, Sparkles, CheckCircle2, AlertTriangle, Plus, Pencil } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { TableScrollBox } from '@/components/ui/TableScrollBox';

const ForecastDialog = Dialog as React.ComponentType<any>;
const ForecastDialogContent = DialogContent as React.ComponentType<any>;
const ForecastDialogHeader = DialogHeader as React.ComponentType<any>;
const ForecastDialogTitle = DialogTitle as React.ComponentType<any>;
const ForecastDialogFooter = DialogFooter as React.ComponentType<any>;

export default function DemandPlanner() {
  const { user } = useAuth();
  const [rows, setRows] = useState<PlanningCalculation[]>([]);
  const [productsMap, setProductsMap] = useState<Map<string, any>>(new Map());
  const [machinesList, setMachinesList] = useState<any[]>([]);
  const [selectedQty, setSelectedQty] = useState<Record<string, number>>({});
  const [productionDate, setProductionDate] = useState(() => todayStr());
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [forecastOpen, setForecastOpen] = useState(false);
  const [savingForecast, setSavingForecast] = useState(false);
  const [forecastForm, setForecastForm] = useState({
    product_id: '',
    forecast_quantity: '100',
    reorder_level: '50',
    buffer_percentage: '1.1',
    available_stock_cartons: '',
  });

  const loadData = async () => {
    setLoading(true);
    try {
      const [prodRes, invRes, wmsRes, planRes, machRes] = await Promise.all([
        fetchAllRows((from, to) =>
          supabase.from('products').select('*').neq('deleted', true).order('id', { ascending: true }).range(from, to)
        ),
        fetchAllRows((from, to) =>
          supabase.from('finished_goods_inventory').select('*').neq('deleted', true).order('id', { ascending: true }).range(from, to)
        ),
        fetchAllRows((from, to) =>
          supabase.from('wms_stock_items').select('item_code, carton, quantity, pcs_per_carton, status').neq('deleted', true).order('id', { ascending: true }).range(from, to)
        ),
        fetchAllRows((from, to) =>
          supabase.from('sales_planning').select('*').neq('deleted', true).order('updated_at', { ascending: false }).range(from, to)
        ),
        fetchAllRows((from, to) =>
          supabase.from('machines').select('*').neq('deleted', true).order('name', { ascending: true }).range(from, to)
        ),
      ]);
      const firstErr = [prodRes, invRes, wmsRes, planRes, machRes].find((r) => r.error)?.error;
      if (firstErr) {
        toast.error(`Failed to load planner data: ${firstErr.message}`);
      }

      const activeProds = (prodRes.data || []).filter((p: any) => p.active !== false && p.status !== 'Inactive' && !p.hidden);
      const invByProd = new Map((invRes.data || []).map((i: any) => [i.product_id, i]));
      const planByProd = new Map<string, any>();
      (planRes.data || []).forEach((p: any) => {
        if (p.product_id && !planByProd.has(p.product_id)) planByProd.set(p.product_id, p);
      });
      setProductsMap(new Map(activeProds.map((p: any) => [p.id, p])));
      setMachinesList(machRes.data || []);

      // Live WMS finished-goods cartons summed by item_code (tracks any SKU ever tracked in WMS so depleted SKUs read 0 instead of stale fallback)
      const wmsTrackedCodes = new Set<string>();
      const wmsCartonsByCode = new Map<string, number>();
      (wmsRes.data || []).forEach((w: any) => {
        const code = String(w.item_code || '').trim().toUpperCase();
        if (!code) return;
        wmsTrackedCodes.add(code);
        if (w.status === 'shipped') return;
        const ctns = Number(w.carton) || (Number(w.pcs_per_carton) > 0 ? Math.floor((Number(w.quantity) || 0) / Number(w.pcs_per_carton)) : 0);
        wmsCartonsByCode.set(code, (wmsCartonsByCode.get(code) || 0) + ctns);
      });

      const calculated = activeProds.map((p: any) => {
        const inv: any = invByProd.get(p.id);
        const plan: any = planByProd.get(p.id);
        const codeUpper = String(p.product_code || '').trim().toUpperCase();
        const isWmsTracked = wmsTrackedCodes.has(codeUpper);
        const wmsCtns = isWmsTracked ? (wmsCartonsByCode.get(codeUpper) || 0) : null;

        const pcsPerCarton = Number(p.carton_size) || Number(p.pcs_per_carton) || 1;
        const netFilling = Number(p.net_filling_kg) || (Number(p.net_weight_kg) || 0.1) * pcsPerCarton;
        const batchOut = Number(p.batch_output_kg) || 200;
        const cookHr =
          Number(p.cooking_time_hr) ||
          (Number(p.cooking_time_min) ? Number(p.cooking_time_min) / 60 : 2);
        const buf = Number(plan?.buffer_percentage) > 0 ? Number(plan.buffer_percentage) : 1;

        return calculateShortageAndPriority({
          productId: p.id,
          productCode: p.product_code || '',
          productName: p.product_name || '',
          brand: p.brand || '',
          batchPrefix: p.batch_prefix || '',
          pcsPerCarton,
          netFillingKgPerCarton: netFilling,
          batchOutputKg: batchOut,
          cookingTimeHours: cookHr,
          currentStockCartons: wmsCtns !== null ? wmsCtns : Number(inv?.available_stock_cartons) || 0,
          reorderLevel: Number(plan?.reorder_level) || 0,
          forecastQty: Number(plan?.forecast_quantity) || 0,
          bufferMultiplier: buf,
          stockSource: isWmsTracked ? 'wms' : 'manual',
        });
      });

      calculated.sort((a, b) => b.priorityScore - a.priorityScore);
      setRows(calculated);
    } catch (err: any) {
      toast.error(err.message || 'Failed to load planning data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => loadData(), 400);
    };
    const unsubs = [
      base44.entities.Product.subscribe(schedule),
      base44.entities.FinishedGoodsInventory.subscribe(schedule),
      base44.entities.WmsStockItem.subscribe(schedule),
      base44.entities.SalesPlanning.subscribe(schedule),
      base44.entities.Machine.subscribe(schedule),
    ];
    return () => {
      if (timer) clearTimeout(timer);
      unsubs.forEach((u) => typeof u === 'function' && u());
    };
  }, []);

  const fillFromShortages = () => {
    const next: Record<string, number> = {};
    rows.forEach((r) => {
      if (r.shortageCartons > 0) next[r.productId] = r.shortageCartons;
    });
    setSelectedQty(next);
    toast.success(`Populated ${Object.keys(next).length} products with stock shortages.`);
  };

  const plannedOrders = useMemo(() => {
    const list = rows
      .filter((r) => (selectedQty[r.productId] || 0) > 0)
      .map((r) => {
        const cartons = selectedQty[r.productId];
        const kg = Number((cartons * r.netFillingKgPerCarton).toFixed(2));
        const batches = r.batchOutputKg > 0 ? Math.ceil(kg / r.batchOutputKg) : 1;
        const hours = Number((batches * r.cookingTimeHours).toFixed(2));
        return {
          id: r.productId,
          row: r,
          cartons,
          planned_kg: kg,
          batches,
          run_time_hours: hours,
          priority: r.priority,
        };
      });
    return optimizeProductionSequence(list);
  }, [rows, selectedQty]);

  const handleGenerateOrders = async () => {
    if (plannedOrders.ordered.length === 0) {
      toast.error('Enter cartons > 0 for at least one product.');
      return;
    }
    setSubmitting(true);
    try {
      const [{ data: existingOrders, error: existingOrdersErr }, prodSettings] = await Promise.all([
        supabase
          .from('production_orders')
          .select('id, order_number, batch_codes, planned_start, planned_end, machine, product_id, product_code, status, deleted')
          .order('created_at', { ascending: false })
          .limit(2000),
        loadProductionSettings(),
      ]);
      if (existingOrdersErr) throw new Error(existingOrdersErr.message);

      const orderPool: any[] = [...(existingOrders || [])];
      const priorityMap: Record<string, string> = {
        critical: 'Urgent',
        high: 'High',
        medium: 'Normal',
        low: 'Low',
      };
      let baseStartMs = new Date(`${productionDate}T08:00:00`).getTime();
      if (Number.isNaN(baseStartMs)) baseStartMs = Date.now();
      const activeMachines = machinesList.filter((m) => m.status !== 'Under Maintenance' && m.status !== 'Inactive');
      const fallbackMachine = activeMachines[0] || machinesList[0] || null;
      const nextStartByTank = new Map<string, number>();

      const inserts = plannedOrders.ordered.map((item) => {
        const orderNo = nextOrderNumber(orderPool);
        const prod = productsMap.get(item.row.productId);
        const machineName = prod?.default_machine || fallbackMachine?.name || '';
        const machineRec = machinesList.find(
          (m) => String(m.name || '').trim().toLowerCase() === String(machineName).trim().toLowerCase()
        );
        const tankKey = String(machineRec?.name || machineName || 'UNASSIGNED').trim().toLowerCase();
        let startMs = nextStartByTank.get(tankKey) ?? baseStartMs;
        // Avoid overlapping existing active orders on the same machine for this productionDate
        for (const ex of orderPool) {
          if (ex.deleted || ex.status === 'Cancelled') continue;
          if (String(ex.machine || '').trim().toLowerCase() !== tankKey) continue;
          if (localDateStr(ex.planned_start) !== productionDate) continue;
          const exEnd = ex.planned_end ? new Date(ex.planned_end).getTime() : 0;
          if (exEnd > startMs) startMs = exEnd;
        }
        const runMins = Math.max(30, Math.round((item.run_time_hours || 1) * 60));
        const startIso = new Date(startMs).toISOString();
        const endIso = new Date(startMs + runMins * 60000).toISOString();
        nextStartByTank.set(tankKey, startMs + runMins * 60000);
        const batchCodes = buildBatchCodes({
          pattern: prodSettings.batch_pattern,
          code: item.row.batchPrefix || item.row.productCode,
          plannedStart: startIso,
          count: item.batches,
          product: prod || {
            product_code: item.row.productCode,
            product_name: item.row.productName,
          },
          existingOrders: orderPool,
        });
        const batchCtns = item.row.netFillingKgPerCarton > 0
          ? Math.round(item.row.batchOutputKg / item.row.netFillingKgPerCarton)
          : item.cartons;

        const record = {
          order_number: orderNo,
          product_id: item.row.productId,
          product_code: item.row.productCode,
          product_name: item.row.productName,
          quantity_cartons: item.cartons,
          batch_cartons: batchCtns,
          batches: item.batches,
          batch_codes: batchCodes,
          machine: machineRec?.name || machineName,
          machine_id: machineRec?.id || '',
          capacity_cph: Number(machineRec?.capacity_cph) || Number(prodSettings.default_cph) || 300,
          priority: priorityMap[item.priority] || 'Normal',
          status: 'Planned',
          planned_start: startIso,
          planned_end: endIso,
          plan_changes: [],
          deleted: false,
        };
        orderPool.push(record);
        return record;
      });

      const { error } = await supabase.from('production_orders').insert(inserts);
      if (error) throw error;
      invalidateOrdersCache();

      await logProductionAudit({
        user,
        action: 'Created',
        recordId: inserts.map((i) => i.order_number).join(', '),
        details: `Generated ${inserts.length} production order(s) from Demand Planner for ${productionDate}`,
        newValue: 'Planned',
      }).catch(() => {});

      toast.success(`Generated ${inserts.length} sequenced production orders (ready on Production Schedule)!`);
      setSelectedQty({});
      await loadData();
    } catch (err: any) {
      toast.error(err.message || 'Failed to generate production orders');
    } finally {
      setSubmitting(false);
    }
  };

  const openForecastModal = (row?: PlanningCalculation) => {
    setForecastForm({
      product_id: row?.productId || '',
      forecast_quantity: row ? String(row.forecastQty || 0) : '',
      reorder_level: row ? String(row.reorderLevel || 0) : '',
      buffer_percentage: row?.bufferMultiplier ? String(row.bufferMultiplier) : '1.1',
      available_stock_cartons: row ? String(row.currentStockCartons || 0) : '',
    });
    setForecastOpen(true);
  };

  const handleSaveForecast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!forecastForm.product_id) return toast.error('Select a product.');
    const targetRow = rows.find((r) => r.productId === forecastForm.product_id);
    if (!targetRow) return toast.error('Product not found.');

    setSavingForecast(true);
    try {
      const fQty = Number(forecastForm.forecast_quantity) || 0;
      const buf = Number(forecastForm.buffer_percentage) || 1.1;
      const reorder = Number(forecastForm.reorder_level) || 0;

      const { data: existingPlans, error: planFetchErr } = await supabase
        .from('sales_planning')
        .select('id')
        .eq('product_id', targetRow.productId)
        .neq('deleted', true)
        .order('updated_at', { ascending: false })
        .limit(1);
      if (planFetchErr) throw planFetchErr;
      const existingPlan = existingPlans?.[0] || null;

      const planPayload = {
        product_id: targetRow.productId,
        product_code: targetRow.productCode,
        forecast_quantity: fQty,
        reorder_level: reorder,
        buffer_percentage: buf,
        target_stock: Math.round(fQty * buf),
        monthly_sales: fQty,
        average_daily_sales: Number((fQty / 30).toFixed(2)),
        updated_at: new Date().toISOString(),
        deleted: false,
      };

      const { error: planErr } = existingPlan?.id
        ? await supabase.from('sales_planning').update(planPayload).eq('id', existingPlan.id)
        : await supabase.from('sales_planning').insert(planPayload);
      if (planErr) throw planErr;

      if (forecastForm.available_stock_cartons !== '' && targetRow.stockSource !== 'wms') {
        const ctns = Math.max(0, Number(forecastForm.available_stock_cartons) || 0);
        const pcs = Math.round(ctns * (targetRow.pcsPerCarton || 1));
        const { error: invErr } = await supabase.from('finished_goods_inventory').upsert(
          {
            product_id: targetRow.productId,
            product_code: targetRow.productCode,
            available_stock_cartons: ctns,
            current_stock_pcs: pcs,
            last_updated: new Date().toISOString(),
            deleted: false,
          },
          { onConflict: 'product_id' }
        );
        if (invErr) throw invErr;
      }

      toast.success(`Forecast updated for ${targetRow.productCode}`);
      setForecastOpen(false);
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save forecast.');
    } finally {
      setSavingForecast(false);
    }
  };

  const priorityColor: Record<string, string> = {
    critical: 'bg-rose-100 text-rose-700 border-rose-200',
    high: 'bg-amber-100 text-amber-700 border-amber-200',
    medium: 'bg-blue-100 text-blue-700 border-blue-200',
    low: 'bg-slate-100 text-slate-600 border-slate-200',
  };

  return (
    <div className="min-h-screen bg-[#F6F8FC] p-4 sm:p-6 space-y-4 sm:space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <h2 className="text-[#0F294A] text-lg sm:text-xl font-semibold">Demand Planner</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap items-center gap-2.5 w-full lg:w-auto">
          <Input
            type="date"
            value={productionDate}
            onChange={(e) => setProductionDate(e.target.value)}
            className="w-full lg:w-40 min-h-[44px] sm:min-h-[40px] bg-white border-[#E2E8F0] text-[#0F294A]"
          />
          <Button variant="outline" onClick={() => openForecastModal()} className="w-full lg:w-auto min-h-[44px] sm:min-h-[40px] bg-white border-[#E2E8F0] text-[#0F294A]">
            <Plus className="w-4 h-4 mr-1.5" />
            Set Forecast
          </Button>
          <Button variant="outline" onClick={fillFromShortages} className="w-full lg:w-auto min-h-[44px] sm:min-h-[40px] bg-white border-[#E2E8F0] text-[#0F294A]">
            <AlertTriangle className="w-4 h-4 mr-1.5" />
            Fill Shortages
          </Button>
          <Button
            onClick={handleGenerateOrders}
            disabled={submitting || plannedOrders.ordered.length === 0}
            className="w-full lg:w-auto min-h-[44px] sm:min-h-[40px] bg-[#0F294A] hover:bg-[#193B68] text-white font-semibold"
          >
            <Factory className="w-4 h-4 mr-1.5" />
            Generate ({plannedOrders.ordered.length})
          </Button>
        </div>
      </div>

      {plannedOrders.ordered.length > 0 && (
        <Card className="border-indigo-200 bg-indigo-50/50">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-indigo-900 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-indigo-600 shrink-0" />
              Sequence Preview ({plannedOrders.totalCookingHours}h total)
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-indigo-800 space-y-1.5">
            <p>{plannedOrders.summary}</p>
            <div className="flex flex-wrap gap-2 pt-1">
              {plannedOrders.ordered.map((o, i) => (
                <Badge key={o.id} variant="outline" className="bg-white">
                  #{i + 1} {o.row.productCode} ({o.cartons} ctns · {o.run_time_hours}h · {o.priority})
                </Badge>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <Card className="overflow-hidden">
        <CardContent className="p-0 overflow-hidden">
          <TableScrollBox>
          <table className="w-full min-w-[780px] text-sm">
            <thead className="bg-slate-50 border-b text-slate-600 whitespace-nowrap">
              <tr>
                <th className="text-left p-3">Product</th>
                <th className="text-right p-3">Stock (Ctns)</th>
                <th className="text-right p-3">Reorder</th>
                <th className="text-right p-3">Forecast</th>
                <th className="text-right p-3">Shortage</th>
                <th className="text-center p-3">Priority</th>
                <th className="text-right p-3">Order Ctns</th>
                <th className="text-right p-3 w-12" />
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((r) => (
                <tr key={r.productId} className="hover:bg-slate-50/50">
                  <td className="p-3 min-w-[200px]">
                    <div className="font-medium text-slate-900">{r.productName}</div>
                    <div className="text-xs text-slate-500">
                      {r.productCode} · {r.pcsPerCarton} pcs/ctn · {r.cookingTimeHours}h/batch
                    </div>
                  </td>
                  <td className="p-3 text-right font-mono whitespace-nowrap">
                    {r.currentStockCartons}
                    {r.stockSource === 'wms' && (
                      <span className="ml-1 text-[10px] font-sans px-1 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                        WMS
                      </span>
                    )}
                  </td>
                  <td className="p-3 text-right font-mono whitespace-nowrap">{r.reorderLevel}</td>
                  <td className="p-3 text-right font-mono whitespace-nowrap">{r.forecastQty}</td>
                  <td className="p-3 text-right font-mono font-semibold text-rose-600 whitespace-nowrap">
                    {r.shortageCartons > 0 ? r.shortageCartons : <CheckCircle2 className="w-4 h-4 inline text-emerald-500" />}
                  </td>
                  <td className="p-3 text-center whitespace-nowrap">
                    <Badge variant="outline" className={priorityColor[r.priority]}>
                      {r.priority.toUpperCase()} ({r.priorityScore})
                    </Badge>
                  </td>
                  <td className="p-3 text-right whitespace-nowrap">
                    <Input
                      type="number"
                      min={0}
                      className="w-24 min-h-[40px] ml-auto text-right"
                      value={selectedQty[r.productId] ?? ''}
                      placeholder="0"
                      onChange={(e) => {
                        const raw = e.target.value;
                        setSelectedQty((prev) => {
                          const next = { ...prev };
                          if (raw === '') {
                            delete next[r.productId];
                          } else {
                            next[r.productId] = Math.max(0, Number(raw));
                          }
                          return next;
                        });
                      }}
                    />
                  </td>
                  <td className="p-3 text-right whitespace-nowrap">
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-10 w-10 sm:h-9 sm:w-9 text-slate-500 hover:text-[#0F294A]"
                      title="Edit forecast & reorder"
                      onClick={() => openForecastModal(r)}
                    >
                      <Pencil className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                    </Button>
                  </td>
                </tr>
              ))}
              {!loading && rows.length === 0 && (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-slate-500">
                    No active products in Product Master.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          </TableScrollBox>
        </CardContent>
      </Card>

      <ForecastDialog open={forecastOpen} onOpenChange={(v: boolean) => !v && !savingForecast && setForecastOpen(false)}>
        <ForecastDialogContent className="sm:max-w-md bg-white border-[#E2E8F0] text-[#0F294A] max-h-[90dvh] overflow-y-auto p-4 sm:p-6">
          <ForecastDialogHeader>
            <ForecastDialogTitle>Set Forecast &amp; Reorder</ForecastDialogTitle>
          </ForecastDialogHeader>
          <form onSubmit={handleSaveForecast} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-600">Product *</label>
              <SearchableSelect
                value={forecastForm.product_id}
                onValueChange={(v) => {
                  const found = rows.find((r) => r.productId === v);
                  setForecastForm({
                    product_id: v,
                    forecast_quantity: found ? String(found.forecastQty || 0) : '100',
                    reorder_level: found ? String(found.reorderLevel || 0) : '50',
                    buffer_percentage: found?.bufferMultiplier ? String(found.bufferMultiplier) : '1.1',
                    available_stock_cartons: found ? String(found.currentStockCartons || 0) : '',
                  });
                }}
                options={rows.map((r) => ({ value: r.productId, label: `${r.productCode} — ${r.productName}` }))}
                placeholder="Select product..."
                searchPlaceholder="Search code or name..."
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-600">Forecast (Ctns)</label>
                <Input
                  type="number"
                  min="0"
                  className="min-h-[44px] sm:min-h-[40px]"
                  value={forecastForm.forecast_quantity}
                  onChange={(e) => setForecastForm({ ...forecastForm, forecast_quantity: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-600">Reorder Level</label>
                <Input
                  type="number"
                  min="0"
                  className="min-h-[44px] sm:min-h-[40px]"
                  value={forecastForm.reorder_level}
                  onChange={(e) => setForecastForm({ ...forecastForm, reorder_level: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-600">Buffer Multiplier</label>
                <Input
                  type="number"
                  step="0.05"
                  min="1"
                  className="min-h-[44px] sm:min-h-[40px]"
                  value={forecastForm.buffer_percentage}
                  onChange={(e) => setForecastForm({ ...forecastForm, buffer_percentage: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-600">
                  Stock (Ctns){rows.find((r) => r.productId === forecastForm.product_id)?.stockSource === 'wms' ? ' (WMS)' : ''}
                </label>
                <Input
                  type="number"
                  min="0"
                  placeholder="Optional"
                  className="min-h-[44px] sm:min-h-[40px]"
                  disabled={rows.find((r) => r.productId === forecastForm.product_id)?.stockSource === 'wms'}
                  value={forecastForm.available_stock_cartons}
                  onChange={(e) => setForecastForm({ ...forecastForm, available_stock_cartons: e.target.value })}
                />
              </div>
            </div>
            <ForecastDialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setForecastOpen(false)} disabled={savingForecast} className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px]">
                Cancel
              </Button>
              <Button type="submit" disabled={savingForecast} className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] bg-[#0F294A] hover:bg-[#193B68] text-white font-semibold">
                {savingForecast ? 'Saving...' : 'Save'}
              </Button>
            </ForecastDialogFooter>
          </form>
        </ForecastDialogContent>
      </ForecastDialog>
    </div>
  );
}
