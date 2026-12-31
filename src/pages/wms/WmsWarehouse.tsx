import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '@/api/supabaseClient';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { actingUserName } from '@/lib/permissions';
import { matchParsedQrToProduct, parseQRPayload } from '@/lib/qrParser';
import { verifyQrAgainstDatasheet, type QrDatasheetVerification } from '@/lib/positiveReleaseCheck';
import { computePickUpdate, formatQtyBreakdown } from '@/lib/pickStock';
import { buildRackLayout, DEFAULT_STAGING_AREA } from '@/lib/rackLayout';
import { useHardwareScanner } from '@/hooks/useHardwareScanner';
import { playScanBeep } from '@/lib/scanFeedback';
import { exportToXlsx } from '@/lib/excelUtils';
import { CameraQRScanner } from '@/components/warehouse/QRScanner';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { TableScrollBox } from '@/components/ui/TableScrollBox';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { toast } from 'sonner';
import { Download, Pencil, Trash2, ArrowUpFromLine, ShieldAlert, AlertTriangle, Search } from 'lucide-react';
import { fmtDay } from '@/lib/labels';
import { eventStamp, todayStr } from '@/lib/warehouse';
import { productDisplayName } from '@/lib/productMaster';
import { DEFAULT_POSITIVE_RELEASES, loadQaSection } from '@/lib/qaHaccpStore';
import { productService } from '@/services/productService';
import { fetchAllRows } from '@/lib/supabasePagination';

const EMPTY_SCAN_FORM = {
  item_code: '',
  item_name: '',
  batch_number: '',
  production_date: '',
  expiry_date: '',
  barcode: '',
  carton: '',
  pcs_per_carton: '24',
  loose_pcs: '',
  rack: DEFAULT_STAGING_AREA,
  goods_status: 'good',
};

const normUpper = (v: unknown) => String(v || '').trim().toUpperCase();

export default function WmsWarehouse() {
  const { user } = useAuth();
  const [stockItems, setStockItems] = useState<any[]>([]);
  const [rackLines, setRackLines] = useState<any[]>([]);
  const [stagingAreas, setStagingAreas] = useState<any[]>([]);
  const [warehouseRacks, setWarehouseRacks] = useState<string[]>([]);
  const [activeHolds, setActiveHolds] = useState<any[]>([]);
  const [positiveReleases, setPositiveReleases] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);

  const [searchTerm, setSearchTerm] = useState('');
  const [rackFilter, setRackFilter] = useState('all');

  const [qrInput, setQrInput] = useState('');
  const [decodedSummary, setDecodedSummary] = useState<any | null>(null);
  const [verification, setVerification] = useState<QrDatasheetVerification | null>(null);
  const [scanForm, setScanForm] = useState(EMPTY_SCAN_FORM);

  const [issueTarget, setIssueTarget] = useState<any | null>(null);
  const [issueCartons, setIssueCartons] = useState('');
  const [issueLoose, setIssueLoose] = useState('');
  const [issueRef, setIssueRef] = useState('');

  const [editTarget, setEditTarget] = useState<any | null>(null);
  const [editForm, setEditForm] = useState({ carton: '', loose_pcs: '', rack: DEFAULT_STAGING_AREA });

  const [opts, setOpts] = useState<{ products: any[]; batches: any[]; batchRecords: any[] }>({
    products: [],
    batches: [],
    batchRecords: [],
  });

  const actor = actingUserName(user) || user?.email || 'Warehouse';

  const logWmsAudit = async (action: string, recordId: string, details: string) => {
    try {
      await base44.entities.AuditLog.create({
        event_time: new Date().toISOString(),
        event_stamp: eventStamp(),
        user_name: actor,
        module: 'Finished Goods WMS',
        action,
        record_id: recordId,
        details,
      });
    } catch {
      // Non-blocking audit
    }
  };

  // Sync aggregate WMS balance into finished_goods_inventory for DemandPlanner alignment
  const syncFinishedGoodsInventory = async (itemCode: string, productsList: any[]) => {
    const cleanCode = normUpper(itemCode);
    if (!cleanCode) return;
    const prod = productsList.find((p) => normUpper(p.product_code) === cleanCode);
    if (!prod?.id) return;
    try {
      const { data: liveRows, error: liveErr } = await fetchAllRows((from, to) =>
        supabase
          .from('wms_stock_items')
          .select('quantity, pcs_per_carton, batch_number, expiry_date, rack')
          .neq('deleted', true)
          .neq('status', 'shipped')
          .ilike('item_code', cleanCode)
          .order('id', { ascending: true })
          .range(from, to)
      );
      if (liveErr) {
        console.warn('[WMS] syncFinishedGoodsInventory read failed:', liveErr.message);
        return;
      }
      const rows = liveRows || [];
      const totalPcs = rows.reduce((s, r) => s + (Number(r.quantity) || 0), 0);
      const ppc = Math.max(Number(prod.carton_size) || Number(rows[0]?.pcs_per_carton) || 1, 1);
      const totalCartons = Math.round((totalPcs / ppc) * 100) / 100;
      const latest = rows[0] || null;
      const { error: upsertErr } = await supabase.from('finished_goods_inventory').upsert(
        {
          product_id: prod.id,
          product_code: prod.product_code,
          current_stock_pcs: totalPcs,
          available_stock_cartons: totalCartons,
          batch_number: latest?.batch_number || null,
          expiry_date: latest?.expiry_date || null,
          warehouse_location: latest?.rack || null,
          last_updated: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          deleted: false,
        },
        { onConflict: 'product_id' }
      );
      if (upsertErr) {
        console.warn('[WMS] syncFinishedGoodsInventory upsert failed:', upsertErr.message);
      }
    } catch (syncErr: any) {
      console.warn('[WMS] syncFinishedGoodsInventory failed:', syncErr?.message || syncErr);
    }
  };

  const loadWms = useCallback(async (stockOnly = false) => {
    try {
      if (stockOnly) {
        const [sRes, holdsRes, prData] = await Promise.all([
          fetchAllRows((from, to) =>
            supabase
              .from('wms_stock_items')
              .select('*')
              .neq('deleted', true)
              .neq('status', 'shipped')
              .order('scanned_at', { ascending: false })
              .order('id', { ascending: true })
              .range(from, to)
          ),
          fetchAllRows((from, to) =>
            supabase
              .from('product_holds')
              .select('id, batch_number, hold_reason, status')
              .neq('deleted', true)
              .order('id', { ascending: true })
              .range(from, to)
          ),
          loadQaSection('positive_releases', DEFAULT_POSITIVE_RELEASES, {
            onRemoteError: (err: any) => toast.error(`Failed to load QA Positive Release alerts: ${err?.message || 'Database error'}`),
          }),
        ]);
        if (sRes.error) {
          console.error('[WMS] Failed to load wms_stock_items:', sRes.error.message);
          toast.error(`Failed to load WMS stock: ${sRes.error.message}`);
        } else {
          setStockItems(sRes.data || []);
        }
        if (holdsRes.error) {
          toast.error(`Failed to load WMS holds: ${holdsRes.error.message}`);
        } else {
          setActiveHolds(
            (holdsRes.data || []).filter((h: any) => !['Released', 'Completed', 'Verified'].includes(h.status))
          );
        }
        setPositiveReleases(Array.isArray(prData) ? prData : []);
        return;
      }

      const [sRes, lRes, stRes, wrRes, prodsList, batchRowsList, holdsRes, prData] = await Promise.all([
        fetchAllRows((from, to) =>
          supabase
            .from('wms_stock_items')
            .select('*')
            .neq('deleted', true)
            .neq('status', 'shipped')
            .order('scanned_at', { ascending: false })
            .order('id', { ascending: true })
            .range(from, to)
        ),
        fetchAllRows((from, to) =>
          supabase.from('rack_lines').select('*').neq('deleted', true).order('sort_order').range(from, to)
        ),
        fetchAllRows((from, to) =>
          supabase.from('staging_areas').select('*').neq('deleted', true).order('sort_order').range(from, to)
        ),
        fetchAllRows((from, to) =>
          supabase.from('warehouse_racks').select('rack_code').neq('deleted', true).eq('status', 'Active').order('rack_code').range(from, to)
        ),
        productService.getActiveProducts(),
        base44.entities.BatchRecord.list({ sort: '-production_date', limit: 2000, throwOnError: true }),
        fetchAllRows((from, to) =>
          supabase.from('product_holds').select('id, batch_number, hold_reason, status').neq('deleted', true).order('id', { ascending: true }).range(from, to)
        ),
        loadQaSection('positive_releases', DEFAULT_POSITIVE_RELEASES, {
          onRemoteError: (err: any) => toast.error(`Failed to load QA Positive Release alerts: ${err?.message || 'Database error'}`),
        }),
      ]);
      if (sRes.error) {
        console.error('[WMS] Failed to load wms_stock_items:', sRes.error.message);
        toast.error(`Failed to load WMS stock: ${sRes.error.message}`);
      }
      const auxErr = lRes.error || stRes.error || wrRes.error || holdsRes.error;
      if (auxErr) {
        toast.error(`Failed to load WMS reference data: ${auxErr.message}`);
      }
      setStockItems(sRes.data || []);
      setRackLines(lRes.data || []);
      setStagingAreas(stRes.data || []);
      setWarehouseRacks((wrRes.data || []).map((r: any) => r.rack_code).filter(Boolean));
      setActiveHolds(
        (holdsRes.data || []).filter((h: any) => !['Released', 'Completed', 'Verified'].includes(h.status))
      );
      setPositiveReleases(Array.isArray(prData) ? prData : []);
      const batchRows = Array.isArray(batchRowsList) ? batchRowsList : [];
      const batchOptions = batchRows
        .filter((b: any) => b.batch_number)
        .map((b: any) => {
          const prodDate = b.production_date ? String(b.production_date).slice(0, 10) : '';
          return {
            ...b,
            production_date: prodDate,
            value: b.batch_number,
            label: b.batch_number,
            sublabel: [b.product_code || b.product_name, prodDate].filter(Boolean).join(' · '),
          };
        });
      setOpts({
        products: (prodsList || []).filter((p: any) => p.active !== false && p.status !== 'Inactive' && !p.hidden),
        batches: batchOptions,
        batchRecords: batchRows,
      });
    } catch (err: any) {
      toast.error(err?.message || 'Failed to load WMS warehouse data.');
    }
  }, []);

  useEffect(() => {
    loadWms(false);
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = (full = false) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => loadWms(!full), 350);
    };
    const unsubs = [
      base44.entities.WmsStockItem.subscribe(() => schedule(false), 350),
      base44.entities.ProductHold.subscribe(() => schedule(false), 350),
      base44.entities.FormConfig.subscribe((payload) => {
        const key = payload?.new?.key || payload?.old?.key;
        if (!key || key === 'wmg_qa_haccp_positive_releases') schedule(false);
      }, 0),
      base44.entities.WarehouseRack.subscribe(() => schedule(true), 350),
      base44.entities.RackLine.subscribe(() => schedule(true), 350),
      base44.entities.StagingArea.subscribe(() => schedule(true), 350),
    ];
    return () => {
      if (timer) clearTimeout(timer);
      unsubs.forEach((u) => u?.());
    };
  }, [loadWms]);

  const productCodeOptions = useMemo(
    () =>
      opts.products.map((p: any) => ({
        value: p.product_code,
        label: `${p.product_code} — ${productDisplayName(p) || p.product_name}`,
      })),
    [opts.products]
  );

  const productNameOptions = useMemo(
    () =>
      opts.products.map((p: any) => ({
        value: p.product_name,
        label: productDisplayName(p) || p.product_name,
        sublabel: p.product_code,
      })),
    [opts.products]
  );

  const layout = useMemo(() => buildRackLayout(rackLines), [rackLines]);

  const stagingNameSet = useMemo(() => {
    const set = new Set<string>([normUpper(DEFAULT_STAGING_AREA), 'STAGING AREA']);
    stagingAreas.forEach((a) => {
      if (a?.name) set.add(normUpper(a.name));
    });
    return set;
  }, [stagingAreas]);

  const isStagingRack = (rack: string) => stagingNameSet.has(normUpper(rack || DEFAULT_STAGING_AREA));

  const rackOptions = useMemo(() => {
    const slotCodes = layout.flatMap((line) =>
      line.racks.flatMap((r) => r.slots.map((s) => s.code))
    );
    const areaNames = [DEFAULT_STAGING_AREA, 'Staging Area', ...stagingAreas.map((a) => a.name).filter(Boolean)];
    const activeStockRacks = stockItems.map((s) => s.rack).filter(Boolean);
    return [...new Set([...areaNames, ...warehouseRacks, ...slotCodes, ...activeStockRacks])];
  }, [layout, stagingAreas, warehouseRacks, stockItems]);

  const holdByBatch = useMemo(() => {
    const map = new Map<string, any>();
    activeHolds.forEach((h) => {
      const k = normUpper(h.batch_number);
      if (k && !map.has(k)) map.set(k, h);
    });
    return map;
  }, [activeHolds]);

  const prByBatch = useMemo(() => {
    const map = new Map<string, any>();
    positiveReleases.forEach((pr) => {
      const k = normUpper(pr.batch_number);
      if (k && !map.has(k)) map.set(k, pr);
    });
    return map;
  }, [positiveReleases]);

  const currentBatchHold = scanForm.batch_number ? holdByBatch.get(normUpper(scanForm.batch_number)) || null : null;
  const currentBatchPr = scanForm.batch_number ? prByBatch.get(normUpper(scanForm.batch_number)) || null : null;
  const currentBatchNotInControl = currentBatchPr && currentBatchPr.all_parameters_in_control === false;

  const handleQrDecode = (raw: string) => {
    const res = parseQRPayload(raw);
    if (res.ok === false) {
      playScanBeep(false);
      toast.error(res.error);
      return;
    }

    const matchedBatch = res.data.batch_number
      ? opts.batchRecords.find(
          (b) => normUpper(b.batch_number) === normUpper(res.data.batch_number)
        )
      : null;

    const check = verifyQrAgainstDatasheet(res.data, opts.products, matchedBatch);
    setVerification(check);

    const matchedProd = check.datasheetProduct || matchParsedQrToProduct(res.data, opts.products);
    const holdHit = res.data.batch_number ? holdByBatch.get(normUpper(res.data.batch_number)) : null;
    const prHit = res.data.batch_number ? prByBatch.get(normUpper(res.data.batch_number)) : null;
    const qaFlagged = Boolean(holdHit || (prHit && prHit.all_parameters_in_control === false));

    playScanBeep(check.status === 'Matched' && !qaFlagged);

    const resolvedCode =
      matchedProd?.product_code ||
      matchedBatch?.product_code ||
      res.data.item_code ||
      '';
    const resolvedName =
      matchedProd?.product_name ||
      matchedBatch?.product_name ||
      res.data.item_name ||
      '';
    const resolvedPcsPerCarton =
      Number(matchedProd?.carton_size) ||
      Number(matchedBatch?.pcs_per_carton) ||
      24;
    const resolvedProdDate =
      res.data.manufacturing_date ||
      (matchedBatch?.production_date ? String(matchedBatch.production_date).slice(0, 10) : '');
    const resolvedExpDate =
      res.data.expiry_date ||
      (matchedBatch?.expiry_date ? String(matchedBatch.expiry_date).slice(0, 10) : '');
    const resolvedBarcode =
      res.data.gtin || matchedProd?.carton_barcode || matchedProd?.barcode || matchedBatch?.carton_barcode || '';

    setDecodedSummary({
      batch_number: res.data.batch_number,
      barcode: resolvedBarcode,
      production_date: resolvedProdDate,
      expiry_date: resolvedExpDate,
      product_name: matchedProd ? productDisplayName(matchedProd) : resolvedName,
      item_code: resolvedCode,
    });

    setScanForm((prev) => ({
      ...EMPTY_SCAN_FORM,
      rack: prev.rack || DEFAULT_STAGING_AREA,
      item_code: resolvedCode,
      item_name: resolvedName,
      batch_number: res.data.batch_number || '',
      production_date: resolvedProdDate,
      expiry_date: resolvedExpDate,
      barcode: resolvedBarcode,
      pcs_per_carton: String(resolvedPcsPerCarton),
      carton: matchedBatch?.quantity_cartons ? String(matchedBatch.quantity_cartons) : '',
    }));

    if (holdHit) {
      toast.error(`QA HOLD ALERT: Batch ${res.data.batch_number} is on active QA Hold (${holdHit.hold_reason || 'Quarantine'}).`);
    } else if (prHit && prHit.all_parameters_in_control === false) {
      toast.error(`QA ALERT: Batch ${res.data.batch_number} failed Positive Release (Not In Control).`);
    } else if (check.status === 'Mismatch') {
      toast.warning(`Datasheet mismatch: ${check.mismatches[0] || 'Review details before receiving.'}`);
    } else {
      toast.success(resolvedName ? `${resolvedName} (${resolvedCode})` : res.data.batch_number);
    }
  };

  useHardwareScanner((val) => {
    setQrInput(val);
    handleQrDecode(val);
  }, true);

  const handleSaveScanIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!scanForm.item_code || !scanForm.batch_number || !scanForm.expiry_date) {
      return toast.error('Item code, batch number, and expiry date are required.');
    }
    const cartonNum = Number(scanForm.carton) || 0;
    const pcsPerCartonNum = Math.floor(Number(scanForm.pcs_per_carton) || 0);
    const loosePcsNum = Number(scanForm.loose_pcs) || 0;
    if (
      !Number.isInteger(cartonNum) ||
      cartonNum < 0 ||
      !Number.isInteger(loosePcsNum) ||
      loosePcsNum < 0 ||
      pcsPerCartonNum < 1
    ) {
      return toast.error('Cartons and loose pcs must be non-negative whole numbers, and pcs/carton must be at least 1.');
    }
    const totalQty = cartonNum * pcsPerCartonNum + loosePcsNum;
    if (totalQty <= 0) {
      return toast.error('Enter cartons or loose pcs.');
    }

    const resolvedBatch = scanForm.batch_number.trim().toUpperCase();
    const batchHold = holdByBatch.get(resolvedBatch);
    if (batchHold) {
      const proceed = window.confirm(
        `Batch ${resolvedBatch} is currently on active QA Hold ("${batchHold.hold_reason || 'Quarantine'}"). Receive into quarantine anyway?`
      );
      if (!proceed) return;
    }

    setBusy(true);
    try {
      const targetRack = (scanForm.rack || DEFAULT_STAGING_AREA).trim() || DEFAULT_STAGING_AREA;
      const nowIso = new Date().toISOString();
      const resolvedItemCode = scanForm.item_code.trim();
      const resolvedItemName = scanForm.item_name.trim() || resolvedItemCode;

      const formatWmsError = (msg: string) =>
        /row-level security policy/i.test(msg)
          ? `${msg}. Run supabase/2026_complete_health_patch.sql in the Supabase SQL Editor to grant WMS table permissions.`
          : msg;

      // Re-fetch live active row for (item_code, batch_number, rack) to prevent stale merges
      const { data: liveCandidates, error: candErr } = await supabase
        .from('wms_stock_items')
        .select('*')
        .neq('deleted', true)
        .neq('status', 'shipped')
        .ilike('item_code', resolvedItemCode)
        .ilike('batch_number', resolvedBatch);
      if (candErr) return toast.error(formatWmsError(candErr.message));

      const existing = (liveCandidates || []).find(
        (s: any) => normUpper(s.rack || DEFAULT_STAGING_AREA) === normUpper(targetRack)
      );

      let savedId = '';
      if (existing) {
        const ppc = Math.max(Number(existing.pcs_per_carton) || pcsPerCartonNum, 1);
        const nextQty = (Number(existing.quantity) || 0) + totalQty;
        const nextCarton = Math.floor(nextQty / ppc);
        const nextLoose = nextQty % ppc;
        const { data: updated, error } = await supabase
          .from('wms_stock_items')
          .update({
            carton: nextCarton,
            loose_pcs: nextLoose,
            quantity: nextQty,
            scanned_at: nowIso,
            updated_at: nowIso,
          })
          .eq('id', existing.id)
          .select()
          .single();
        if (error) return toast.error(formatWmsError(error.message));
        savedId = updated.id;
      } else {
        const normCarton = Math.floor(totalQty / pcsPerCartonNum);
        const normLoose = totalQty % pcsPerCartonNum;
        const payload = {
          item_code: resolvedItemCode,
          item_name: resolvedItemName,
          batch_number: resolvedBatch,
          manufacturing_date: scanForm.production_date || null,
          gtin: scanForm.barcode || null,
          expiry_date: scanForm.expiry_date,
          rack: targetRack,
          carton: normCarton,
          pcs_per_carton: pcsPerCartonNum,
          loose_pcs: normLoose,
          quantity: totalQty,
          goods_status: scanForm.goods_status,
          status: isStagingRack(targetRack) ? 'received' : 'stored',
          scanned_at: nowIso,
        };
        const { data: inserted, error } = await supabase.from('wms_stock_items').insert(payload).select().single();
        if (error) return toast.error(formatWmsError(error.message));
        savedId = inserted.id;
      }

      const { error: logErr } = await supabase.from('wms_stock_in_logs').insert({
        stock_item_id: savedId,
        item_code: resolvedItemCode,
        item_name: resolvedItemName,
        batch_number: resolvedBatch,
        manufacturing_date: scanForm.production_date || null,
        gtin: scanForm.barcode || null,
        carton: Math.floor(totalQty / pcsPerCartonNum),
        pcs_per_carton: pcsPerCartonNum,
        loose_pcs: totalQty % pcsPerCartonNum,
        quantity: totalQty,
        rack: targetRack,
        created_by: actor,
        scanned_at: nowIso,
      });
      if (logErr) {
        console.warn('[WMS] wms_stock_in_logs insert failed:', logErr.message);
      }

      await Promise.all([
        syncFinishedGoodsInventory(resolvedItemCode, opts.products),
        logWmsAudit('Created', savedId, `Received ${formatQtyBreakdown(totalQty, pcsPerCartonNum)} of ${resolvedItemCode} (Batch ${resolvedBatch}) → ${targetRack}`),
      ]);

      toast.success(`Received ${formatQtyBreakdown(totalQty, pcsPerCartonNum)} → ${targetRack}`);
      setQrInput('');
      setDecodedSummary(null);
      setVerification(null);
      setScanForm({ ...EMPTY_SCAN_FORM, rack: targetRack });
      loadWms(true);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save stock-in.');
    } finally {
      setBusy(false);
    }
  };

  const handleIssueStock = async () => {
    if (!issueTarget || busy) return;
    const ctnOut = Number(issueCartons) || 0;
    const looseOut = Number(issueLoose) || 0;
    if (!Number.isInteger(ctnOut) || ctnOut < 0 || !Number.isInteger(looseOut) || looseOut < 0) {
      return toast.error('Cartons and loose pcs must be non-negative whole numbers.');
    }
    if (ctnOut === 0 && looseOut === 0) return toast.error('Enter quantity to issue.');

    const batchHold = holdByBatch.get(normUpper(issueTarget.batch_number));
    if (batchHold) {
      toast.error(`Blocked: Batch ${issueTarget.batch_number} is on active QA Hold (${batchHold.hold_reason || 'Quarantine'}). Release the hold in QA & HACCP first.`);
      return;
    }

    setBusy(true);
    try {
      // Re-fetch live stock row to prevent stale over-issuing
      const { data: live, error: fetchErr } = await supabase
        .from('wms_stock_items')
        .select('*')
        .eq('id', issueTarget.id)
        .single();
      if (fetchErr || !live || live.deleted) {
        return toast.error('Stock row no longer exists. Refreshing...');
      }

      const pcsPerCtn = Math.max(Number(live.pcs_per_carton) || 24, 1);
      const liveQty = Number(live.quantity) || 0;
      const pickable = {
        id: live.id,
        carton: Math.floor(liveQty / pcsPerCtn),
        pcs_per_carton: pcsPerCtn,
        loose_pcs: liveQty % pcsPerCtn,
        quantity: liveQty,
      };

      let result;
      try {
        result = computePickUpdate(pickable, ctnOut, looseOut);
      } catch (err: any) {
        return toast.error(err?.message || 'Exceeds available stock.');
      }

      const nowIso = new Date().toISOString();
      const { error } = await supabase
        .from('wms_stock_items')
        .update({
          carton: result.carton,
          loose_pcs: result.loose_pcs,
          quantity: result.quantity,
          rack: result.rack_cleared ? null : live.rack,
          status: result.status === 'shipped' ? 'shipped' : live.status,
          updated_at: nowIso,
        })
        .eq('id', live.id);

      if (error) return toast.error(error.message);

      // Record dispatch in pl_outs / pl_out_items so Batch Traceability Dispatch History populates
      const plNum = issueRef.trim() || `PL-${todayStr().replace(/-/g, '')}-${String(Date.now()).slice(-4)}`;
      try {
        const { data: plHeader, error: plErr } = await supabase
          .from('pl_outs')
          .insert({
            pl_number: plNum,
            date: todayStr(),
            status: 'completed',
            created_by: actor,
            deleted: false,
          })
          .select()
          .single();
        if (plErr) {
          console.warn('[WMS] pl_outs insert failed:', plErr.message);
          toast.warning(`Stock issued, but dispatch log failed to record (${plErr.message}).`);
        } else {
          const { error: plItemErr } = await supabase.from('pl_out_items').insert({
            pl_out_id: plHeader?.id || null,
            pl_number: plNum,
            stock_item_id: live.id,
            item_code: live.item_code,
            item_name: live.item_name,
            batch_number: live.batch_number,
            rack: live.rack || DEFAULT_STAGING_AREA,
            cartons: Math.floor(result.picked_total_pcs / pcsPerCtn),
            pcs_per_carton: pcsPerCtn,
            loose_pcs: result.picked_total_pcs % pcsPerCtn,
            total_pcs: result.picked_total_pcs,
            deleted: false,
          });
          if (plItemErr) {
            console.warn('[WMS] pl_out_items insert failed:', plItemErr.message);
            toast.warning(`Stock issued, but dispatch line item failed to log (${plItemErr.message}).`);
          }
        }
      } catch (dispatchErr: any) {
        console.warn('[WMS] Non-blocking dispatch log error:', dispatchErr?.message || dispatchErr);
        toast.warning(`Stock issued, but dispatch history could not be saved (${dispatchErr?.message || 'database error'}).`);
      }

      await Promise.all([
        syncFinishedGoodsInventory(live.item_code, opts.products),
        logWmsAudit('Updated', live.id, `Issued ${formatQtyBreakdown(result.picked_total_pcs, pcsPerCtn)} of ${live.item_code} (Batch ${live.batch_number}, Ref ${plNum})`),
      ]);

      toast.success(`Issued ${formatQtyBreakdown(result.picked_total_pcs, pcsPerCtn)} (${plNum})`);
      setIssueTarget(null);
      setIssueCartons('');
      setIssueLoose('');
      setIssueRef('');
      loadWms(true);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to issue stock.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEditStock = async () => {
    if (!editTarget || busy) return;
    const nextCtnRaw = Number(editForm.carton) || 0;
    const nextLooseRaw = Number(editForm.loose_pcs) || 0;
    if (!Number.isInteger(nextCtnRaw) || nextCtnRaw < 0 || !Number.isInteger(nextLooseRaw) || nextLooseRaw < 0) {
      return toast.error('Cartons and loose pcs must be non-negative whole numbers.');
    }
    const pcsPerCtn = Math.max(Number(editTarget.pcs_per_carton) || 24, 1);
    const nextQty = nextCtnRaw * pcsPerCtn + nextLooseRaw;
    const nextCarton = Math.floor(nextQty / pcsPerCtn);
    const nextLoose = nextQty % pcsPerCtn;
    const nextRack = (editForm.rack || DEFAULT_STAGING_AREA).trim() || DEFAULT_STAGING_AREA;
    const nowIso = new Date().toISOString();

    setBusy(true);
    try {
      // Check if another active row already exists at the destination rack for the same item + batch
      const { data: sameBatchRows, error: sameBatchErr } = await supabase
        .from('wms_stock_items')
        .select('*')
        .neq('deleted', true)
        .neq('status', 'shipped')
        .ilike('item_code', editTarget.item_code)
        .ilike('batch_number', editTarget.batch_number);
      if (sameBatchErr) return toast.error(sameBatchErr.message);

      const destCollision = (sameBatchRows || []).find(
        (r: any) => r.id !== editTarget.id && normUpper(r.rack || DEFAULT_STAGING_AREA) === normUpper(nextRack)
      );

      if (destCollision && nextQty > 0) {
        const mergedQty = (Number(destCollision.quantity) || 0) + nextQty;
        const { error: mergeErr } = await supabase
          .from('wms_stock_items')
          .update({
            carton: Math.floor(mergedQty / pcsPerCtn),
            loose_pcs: mergedQty % pcsPerCtn,
            quantity: mergedQty,
            status: isStagingRack(nextRack) ? 'received' : 'stored',
            updated_at: nowIso,
          })
          .eq('id', destCollision.id);
        if (mergeErr) return toast.error(mergeErr.message);

        const { error: mergeDelErr } = await supabase
          .from('wms_stock_items')
          .update({ deleted: true, updated_at: nowIso })
          .eq('id', editTarget.id);
        if (mergeDelErr) return toast.error(`Merged quantity, but failed to archive old row: ${mergeDelErr.message}`);

        await Promise.all([
          syncFinishedGoodsInventory(editTarget.item_code, opts.products),
          logWmsAudit('Updated', destCollision.id, `Moved & merged ${editTarget.item_code} (${editTarget.batch_number}) into rack ${nextRack} — new total ${formatQtyBreakdown(mergedQty, pcsPerCtn)}`),
        ]);
        toast.success(`Merged into existing row at ${nextRack}`);
      } else {
        const { error } = await supabase
          .from('wms_stock_items')
          .update({
            carton: nextCarton,
            loose_pcs: nextLoose,
            quantity: nextQty,
            rack: nextQty <= 0 ? null : nextRack,
            status: nextQty <= 0 ? 'shipped' : isStagingRack(nextRack) ? 'received' : 'stored',
            updated_at: nowIso,
          })
          .eq('id', editTarget.id);
        if (error) return toast.error(error.message);

        await Promise.all([
          syncFinishedGoodsInventory(editTarget.item_code, opts.products),
          logWmsAudit('Updated', editTarget.id, `Updated ${editTarget.item_code} (${editTarget.batch_number}) → ${formatQtyBreakdown(nextQty, pcsPerCtn)} at ${nextRack}`),
        ]);
        toast.success(`Updated ${editTarget.batch_number}`);
      }

      setEditTarget(null);
      loadWms(true);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save stock changes.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteStock = async (item: any) => {
    if (busy) return;
    if (!window.confirm(`Delete "${item.item_name}" (${item.batch_number})?`)) return;
    setBusy(true);
    try {
      const { error } = await supabase
        .from('wms_stock_items')
        .update({ deleted: true, updated_at: new Date().toISOString() })
        .eq('id', item.id);
      if (error) return toast.error(error.message);
      await Promise.all([
        syncFinishedGoodsInventory(item.item_code, opts.products),
        logWmsAudit('Deleted', item.id, `Deleted WMS stock row ${item.item_code} (${item.batch_number}) at ${item.rack || DEFAULT_STAGING_AREA}`),
      ]);
      toast.success('Deleted.');
      loadWms(true);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to delete stock row.');
    } finally {
      setBusy(false);
    }
  };

  const filteredStock = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return stockItems.filter((item) => {
      if (rackFilter !== 'all' && (item.rack || DEFAULT_STAGING_AREA) !== rackFilter) return false;
      if (!q) return true;
      return [item.item_name, item.item_code, item.batch_number, item.rack, item.gtin]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [stockItems, searchTerm, rackFilter]);

  const activeRacksInStock = useMemo(
    () => [...new Set(stockItems.map((s) => s.rack || DEFAULT_STAGING_AREA))].sort(),
    [stockItems]
  );

  return (
    <div className="min-h-screen bg-[#F6F8FC] p-4 sm:p-6 w-full space-y-4 sm:space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h2 className="text-[#0F294A] text-lg sm:text-xl font-semibold">Finished Goods WMS</h2>
        <Button
          variant="outline"
          className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] bg-white border-[#E2E8F0] text-[#0F294A]"
          onClick={async () => {
            try {
              await exportToXlsx(
                `wms_stock_${todayStr()}.xlsx`,
                'WMS Stock',
                filteredStock.map((s) => ({
                  Item_Code: s.item_code || '',
                  Product_Name: s.item_name || '',
                  Batch_Number: s.batch_number || '',
                  Manufacturing_Date: s.manufacturing_date || '',
                  Expiry_Date: s.expiry_date || '',
                  Rack: s.rack || DEFAULT_STAGING_AREA,
                  Status: s.status || '',
                  Cartons: Number(s.carton) || 0,
                  Pcs_Per_Carton: Number(s.pcs_per_carton) || 0,
                  Loose_Pcs: Number(s.loose_pcs) || 0,
                  Total_Pcs: Number(s.quantity) || 0,
                  Barcode_GTIN: s.gtin || '',
                  Scanned_At: s.scanned_at || '',
                }))
              );
            } catch (err: any) {
              toast.error(err?.message || 'Failed to export WMS stock.');
            }
          }}
        >
          <Download className="w-4 h-4 mr-1.5" /> Export
        </Button>
      </div>

      <Card>
        <CardHeader className="p-4 sm:p-6 pb-3 sm:pb-4">
          <CardTitle className="text-base">Scan Carton QR</CardTitle>
        </CardHeader>
        <CardContent className="p-4 sm:p-6 pt-0 space-y-4">
          <CameraQRScanner
            onDecode={(decoded) => {
              setQrInput(decoded);
              handleQrDecode(decoded);
            }}
          />
          <div className="flex flex-col sm:flex-row gap-2">
            <Input
              placeholder="Paste or scan QR payload"
              value={qrInput}
              onChange={(e) => setQrInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleQrDecode(qrInput);
                }
              }}
              className="w-full sm:flex-1 min-h-[44px] sm:min-h-[40px] font-mono text-xs"
            />
            <Button type="button" variant="secondary" onClick={() => handleQrDecode(qrInput)} className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] shrink-0">
              Decode
            </Button>
          </div>

          {(currentBatchHold || currentBatchNotInControl) && (
            <div className="rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-rose-800">
              <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div className="space-y-0.5 min-w-0">
                {currentBatchHold && (
                  <p className="font-semibold break-words">
                    QA Hold on {scanForm.batch_number}: {currentBatchHold.hold_reason || 'Quarantine'}.
                  </p>
                )}
                {currentBatchNotInControl && (
                  <p className="font-semibold break-words">
                    Positive Release &ldquo;Not In Control&rdquo;: {currentBatchPr?.remarks || 'Review before releasing.'}
                  </p>
                )}
              </div>
            </div>
          )}

          {verification && verification.status === 'Mismatch' && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-amber-800">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="font-semibold">Datasheet Mismatch ({verification.mismatches.length})</p>
                <p className="break-words">{verification.mismatches.join(' · ')}</p>
              </div>
            </div>
          )}

          {decodedSummary && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              <div className="col-span-2 sm:col-span-1 min-w-0">
                <span className="text-slate-500 block">Product</span>
                <span className="font-semibold text-[#0F294A] break-words">{decodedSummary.product_name || '—'}</span>
              </div>
              <div className="min-w-0">
                <span className="text-slate-500 block">Item Code</span>
                <span className="font-mono font-semibold text-[#0F294A] break-all">{decodedSummary.item_code || '—'}</span>
              </div>
              <div className="min-w-0">
                <span className="text-slate-500 block">Batch</span>
                <span className="font-mono font-semibold text-[#1D4ED8] break-all">{decodedSummary.batch_number || '—'}</span>
              </div>
              <div className="min-w-0">
                <span className="text-slate-500 block">Barcode</span>
                <span className="font-mono break-all">{decodedSummary.barcode || '—'}</span>
              </div>
              <div className="col-span-2 sm:col-span-1 min-w-0">
                <span className="text-slate-500 block">Prod / Exp</span>
                <span className="whitespace-nowrap">{decodedSummary.production_date ? `${fmtDay(decodedSummary.production_date)} → ` : ''}{decodedSummary.expiry_date ? fmtDay(decodedSummary.expiry_date) : '—'}</span>
              </div>
            </div>
          )}

          <form onSubmit={handleSaveScanIn} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-500">Item Code</label>
              <SearchableSelect
                value={scanForm.item_code}
                onValueChange={(v) => {
                  setVerification(null);
                  const match = opts.products.find((p) => p.product_code === v);
                  setScanForm({
                    ...scanForm,
                    item_code: v,
                    batch_number: '',
                    production_date: '',
                    expiry_date: '',
                    barcode: match ? (match.carton_barcode || match.barcode || '') : '',
                    ...(match ? { item_name: match.product_name, pcs_per_carton: String(Number(match.carton_size) || 24) } : {}),
                  });
                }}
                options={productCodeOptions}
                placeholder="Item Code"
                searchPlaceholder="Search code..."
                className="min-h-[44px] sm:min-h-[40px]"
                allowCustom
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-500">Product Name</label>
              <SearchableSelect
                value={scanForm.item_name}
                onValueChange={(v) => {
                  setVerification(null);
                  const match = opts.products.find((p) => p.product_name === v);
                  setScanForm({
                    ...scanForm,
                    item_name: v,
                    ...(match
                      ? {
                          item_code: match.product_code,
                          barcode: match.carton_barcode || match.barcode || '',
                          pcs_per_carton: String(Number(match.carton_size) || 24),
                        }
                      : {}),
                  });
                }}
                options={productNameOptions}
                placeholder="Product Name"
                searchPlaceholder="Search product..."
                className="min-h-[44px] sm:min-h-[40px]"
                allowCustom
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-500">Batch #</label>
              <SearchableSelect
                value={scanForm.batch_number}
                onValueChange={(v) => {
                  setVerification(null);
                  const bMatch = opts.batchRecords.find(
                    (b) => normUpper(b.batch_number) === normUpper(v)
                  );
                  const pMatch = bMatch
                    ? opts.products.find((p) => p.product_code === bMatch.product_code || p.product_name === bMatch.product_name)
                    : null;
                  setScanForm({
                    ...scanForm,
                    batch_number: v,
                    ...(bMatch
                      ? {
                          item_code: bMatch.product_code || pMatch?.product_code || scanForm.item_code,
                          item_name: bMatch.product_name || pMatch?.product_name || scanForm.item_name,
                          production_date: bMatch.production_date ? String(bMatch.production_date).slice(0, 10) : '',
                          expiry_date: bMatch.expiry_date ? String(bMatch.expiry_date).slice(0, 10) : scanForm.expiry_date,
                          barcode: bMatch.carton_barcode || pMatch?.carton_barcode || pMatch?.barcode || '',
                          pcs_per_carton: String(Number(bMatch.pcs_per_carton) || Number(pMatch?.carton_size) || scanForm.pcs_per_carton),
                          carton: scanForm.carton || (bMatch.quantity_cartons ? String(bMatch.quantity_cartons) : ''),
                        }
                      : {}),
                  });
                }}
                options={opts.batches}
                placeholder="Batch #"
                searchPlaceholder="Search batch..."
                className="min-h-[44px] sm:min-h-[40px]"
                allowCustom
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-500">Expiry Date</label>
              <Input type="date" title="Expiry Date" value={scanForm.expiry_date} onChange={(e) => setScanForm({ ...scanForm, expiry_date: e.target.value })} className="min-h-[44px] sm:min-h-[40px]" />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-500">Cartons</label>
              <Input type="number" min={0} step={1} placeholder="Cartons" value={scanForm.carton} onChange={(e) => setScanForm({ ...scanForm, carton: e.target.value })} className="min-h-[44px] sm:min-h-[40px]" />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-500">Pcs / Carton</label>
              <Input type="number" min={1} step={1} placeholder="Pcs / Carton" value={scanForm.pcs_per_carton} onChange={(e) => setScanForm({ ...scanForm, pcs_per_carton: e.target.value })} className="min-h-[44px] sm:min-h-[40px]" />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-500">Loose Pcs</label>
              <Input type="number" min={0} step={1} placeholder="Loose Pcs" value={scanForm.loose_pcs} onChange={(e) => setScanForm({ ...scanForm, loose_pcs: e.target.value })} className="min-h-[44px] sm:min-h-[40px]" />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-500">Rack</label>
              <SearchableSelect
                value={scanForm.rack}
                onValueChange={(v) => setScanForm({ ...scanForm, rack: v })}
                options={rackOptions}
                placeholder="Rack"
                searchPlaceholder="Search rack..."
                className="min-h-[44px] sm:min-h-[40px]"
                allowCustom
              />
            </div>
            <Button type="submit" disabled={busy} className="sm:col-span-2 lg:col-span-4 min-h-[46px] bg-[#0F294A] hover:bg-[#193B68] text-white font-semibold mt-1">
              {busy ? 'Saving...' : 'Receive Stock-In'}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="p-4 sm:p-6 pb-3 sm:pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <CardTitle className="text-base">Warehouse Stock ({filteredStock.length})</CardTitle>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full sm:w-auto">
            <div className="relative w-full sm:w-60">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search product, code, batch..."
                className="pl-9 min-h-[44px] sm:min-h-[36px] sm:h-9 w-full text-sm sm:text-xs"
              />
            </div>
            <select
              value={rackFilter}
              onChange={(e) => setRackFilter(e.target.value)}
              className="min-h-[44px] sm:min-h-[36px] sm:h-9 w-full sm:w-auto sm:min-w-[140px] rounded-md border border-[#E2E8F0] bg-white px-3 text-sm sm:text-xs text-[#0F294A]"
            >
              <option value="all">All racks</option>
              {activeRacksInStock.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </div>
        </CardHeader>
        <CardContent className="p-0 overflow-hidden">
          <TableScrollBox>
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b text-xs text-slate-500">
              <tr>
                <th className="text-left p-3 whitespace-nowrap">Product</th>
                <th className="text-left p-3 whitespace-nowrap">Item Code</th>
                <th className="text-left p-3 whitespace-nowrap">Batch #</th>
                <th className="text-left p-3 whitespace-nowrap">Expiry</th>
                <th className="text-left p-3 whitespace-nowrap">Rack</th>
                <th className="text-right p-3 whitespace-nowrap">Balance</th>
                <th className="text-right p-3 whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filteredStock.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-6 text-center text-slate-500">
                    {stockItems.length === 0 ? 'No stock items.' : 'No matching stock items.'}
                  </td>
                </tr>
              ) : (
                filteredStock.map((item) => {
                  const rowHold = holdByBatch.get(normUpper(item.batch_number));
                  return (
                    <tr key={item.id} className="hover:bg-slate-50">
                      <td className="p-3 font-medium text-[#0F294A] min-w-[160px]">
                        {item.item_name || '—'}
                        {rowHold && (
                          <Badge className="ml-2 bg-rose-100 text-rose-700 border border-rose-200 hover:bg-rose-100 text-[10px] whitespace-nowrap">
                            QA HOLD
                          </Badge>
                        )}
                      </td>
                      <td className="p-3 font-mono text-xs text-slate-600 whitespace-nowrap">{item.item_code}</td>
                      <td className="p-3 font-mono font-semibold text-[#1D4ED8] whitespace-nowrap">
                        <Link to={`/traceability?batch=${encodeURIComponent(item.batch_number)}`} className="hover:underline">
                          {item.batch_number}
                        </Link>
                      </td>
                      <td className="p-3 text-slate-600 whitespace-nowrap">{item.expiry_date ? fmtDay(item.expiry_date) : '—'}</td>
                      <td className="p-3 whitespace-nowrap"><Badge variant="outline">{item.rack || DEFAULT_STAGING_AREA}</Badge></td>
                      <td className="p-3 text-right font-mono font-medium whitespace-nowrap tabular-nums">
                        {formatQtyBreakdown(Number(item.quantity) || 0, Number(item.pcs_per_carton) || 24)}
                      </td>
                      <td className="p-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={!!rowHold}
                            title={rowHold ? `On QA Hold: ${rowHold.hold_reason || 'Quarantine'}` : 'Issue / dispatch stock'}
                            onClick={() => {
                              setIssueTarget(item);
                              setIssueCartons('');
                              setIssueLoose('');
                              setIssueRef('');
                            }}
                            className="h-9 sm:h-8 px-2.5 text-xs"
                          >
                            <ArrowUpFromLine className="w-3.5 h-3.5 mr-1" /> Issue
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label="Edit stock"
                            disabled={busy}
                            className="h-9 w-9 sm:h-8 sm:w-8 text-slate-500 hover:text-[#1D4ED8]"
                            onClick={() => {
                              setEditTarget(item);
                              const ppc = Math.max(Number(item.pcs_per_carton) || 24, 1);
                              const q = Number(item.quantity) || 0;
                              setEditForm({
                                carton: String(Math.floor(q / ppc)),
                                loose_pcs: String(q % ppc),
                                rack: item.rack || DEFAULT_STAGING_AREA,
                              });
                            }}
                          >
                            <Pencil className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label="Delete stock"
                            disabled={busy}
                            className="h-9 w-9 sm:h-8 sm:w-8 text-rose-500 hover:text-rose-700"
                            onClick={() => handleDeleteStock(item)}
                          >
                            <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
          </TableScrollBox>
        </CardContent>
      </Card>

      <Dialog open={!!issueTarget} onOpenChange={(o) => !o && setIssueTarget(null)}>
        <DialogContent className="bg-white border-[#E2E8F0] text-[#0F294A] w-[calc(100%-2rem)] sm:max-w-md max-h-[90dvh] overflow-y-auto p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle>Issue · {issueTarget?.batch_number}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3.5 text-sm">
            <p className="text-xs text-slate-500 break-words">
              {issueTarget?.item_name} ({issueTarget?.item_code}) · Available:{' '}
              {formatQtyBreakdown(Number(issueTarget?.quantity) || 0, Number(issueTarget?.pcs_per_carton) || 24)}
            </p>
            <div className="space-y-1.5">
              <label className="text-xs text-slate-500">Dispatch Ref (optional)</label>
              <Input value={issueRef} onChange={(e) => setIssueRef(e.target.value)} placeholder="Auto-generated if blank" className="min-h-[44px] sm:min-h-[40px]" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs text-slate-500">Cartons</label>
                <Input type="number" min={0} step={1} value={issueCartons} onChange={(e) => setIssueCartons(e.target.value)} placeholder="0" className="min-h-[44px] sm:min-h-[40px]" />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs text-slate-500">Loose Pcs</label>
                <Input type="number" min={0} step={1} value={issueLoose} onChange={(e) => setIssueLoose(e.target.value)} placeholder="0" className="min-h-[44px] sm:min-h-[40px]" />
              </div>
            </div>
          </div>
          <DialogFooter className="pt-2 flex flex-col-reverse sm:flex-row gap-2 sm:justify-end">
            <Button type="button" variant="outline" onClick={() => setIssueTarget(null)} className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] border-[#E2E8F0] text-[#0F294A] hover:bg-[#F1F5F9]">Cancel</Button>
            <Button type="button" disabled={busy} onClick={handleIssueStock} className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] bg-[#0F294A] hover:bg-[#193B68] text-white font-semibold">{busy ? 'Saving...' : 'Confirm'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!editTarget} onOpenChange={(o) => !o && setEditTarget(null)}>
        <DialogContent className="bg-white border-[#E2E8F0] text-[#0F294A] w-[calc(100%-2rem)] sm:max-w-md max-h-[90dvh] overflow-y-auto p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle>Edit · {editTarget?.batch_number}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3.5 text-sm">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs text-slate-500">Cartons</label>
                <Input type="number" min={0} step={1} value={editForm.carton} onChange={(e) => setEditForm({ ...editForm, carton: e.target.value })} className="min-h-[44px] sm:min-h-[40px]" />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs text-slate-500">Loose Pcs</label>
                <Input type="number" min={0} step={1} value={editForm.loose_pcs} onChange={(e) => setEditForm({ ...editForm, loose_pcs: e.target.value })} className="min-h-[44px] sm:min-h-[40px]" />
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs text-slate-500">Rack</label>
              <SearchableSelect
                value={editForm.rack}
                onValueChange={(v) => setEditForm({ ...editForm, rack: v })}
                options={rackOptions}
                placeholder="Rack"
                className="min-h-[44px] sm:min-h-[40px]"
                allowCustom
              />
            </div>
          </div>
          <DialogFooter className="pt-2 flex flex-col-reverse sm:flex-row gap-2 sm:justify-end">
            <Button type="button" variant="outline" onClick={() => setEditTarget(null)} className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] border-[#E2E8F0] text-[#0F294A] hover:bg-[#F1F5F9]">Cancel</Button>
            <Button type="button" disabled={busy} onClick={handleSaveEditStock} className="w-full sm:w-auto min-h-[44px] sm:min-h-[40px] bg-[#0F294A] hover:bg-[#193B68] text-white font-semibold">{busy ? 'Saving...' : 'Save'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
