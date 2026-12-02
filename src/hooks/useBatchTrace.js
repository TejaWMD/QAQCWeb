import { useEffect, useState } from "react";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import { supabase } from "@/api/supabaseClient";
import { loadOrders } from "@/lib/production";
import { loadBatchRecords } from "@/lib/labels";
import {
  batchesUsingLot, downtimeInBatchWindow, ingredientLotsForBatch, loadDowntimes, loadLotReceipts, loadMovements,
  lotDetails, packagingIssuedForBatch,
} from "@/lib/batchTrace";

const upper = (v) => (v || "").trim().toUpperCase();

const EMPTY = {
  loading: false,
  record: null,
  order: null,
  downtimes: [],
  lots: [],
  packaging: [],
  holds: [],
  defects: [],
  wmsStock: [],
  plDispatches: [],
  lotMatches: [],
  lotInfo: { receipts: [], movements: [] },
};

// Loads trace data scoped to the requested batch or supplier lot.
export default function useBatchTrace(batch, lot) {
  const [data, setData] = useState({ ...EMPTY, loading: !!(batch || lot) });

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!batch && !lot) {
        setData(EMPTY);
        return;
      }
      setData((prev) => ({ ...prev, loading: true }));
      try {
        // When tracing a single batch without a lot parameter, look up only the targeted records.
        if (batch && !lot) {
          const [matchedBatches, holdsRes, defectsRes, wmsRes, plRes] = await Promise.all([
            base44.entities.BatchRecord.filter({ batch_number: batch }, { limit: 20 }).catch(() => []),
            base44.entities.ProductHold.filter({ batch_number: batch }, { limit: 50 }).catch(() => []),
            base44.entities.QualityDefect.filter({ batch_number: batch }, { limit: 50 }).catch(() => []),
            supabase.from("wms_stock_items").select("*").ilike("batch_number", batch).eq("deleted", false).then((r) => { if (r.error) throw r.error; return r.data || []; }).catch(() => []),
            supabase.from("pl_out_items").select("*").ilike("batch_number", batch).eq("deleted", false).then((r) => { if (r.error) throw r.error; return r.data || []; }).catch(() => []),
          ]);
          const batchList = Array.isArray(matchedBatches) ? matchedBatches : matchedBatches?.items || [];
          const record = batchList.find((r) => upper(r.batch_number) === upper(batch)) || batchList[0] || null;

          if (!record) {
            if (!active) return;
            setData({
              ...EMPTY,
              holds: Array.isArray(holdsRes) ? holdsRes : holdsRes?.items || [],
              defects: Array.isArray(defectsRes) ? defectsRes : defectsRes?.items || [],
              wmsStock: Array.isArray(wmsRes) ? wmsRes : [],
              plDispatches: Array.isArray(plRes) ? plRes : [],
            });
            return;
          }

          const prodDate = String(record.production_date || "").slice(0, 10);
          const [ordersRes, downtimesRes, movementsByOrder, movementsByDate, receipts] = await Promise.all([
            record.order_id
              ? base44.entities.ProductionOrder.filter({ id: record.order_id }, { limit: 5 }).catch(() => [])
              : record.order_number
              ? base44.entities.ProductionOrder.filter({ order_number: record.order_number }, { limit: 5 }).catch(() => [])
              : loadOrders(),
            prodDate
              ? base44.entities.Downtime.filter({ shift_date: prodDate }, { limit: 300 }).catch(() => [])
              : loadDowntimes(),
            record.order_number
              ? base44.entities.PackagingMovement.filter({ production_order: record.order_number }, { limit: 300 }).catch(() => [])
              : Promise.resolve([]),
            prodDate
              ? base44.entities.PackagingMovement.filter({ movement_date: prodDate }, { limit: 300 }).catch(() => [])
              : Promise.resolve([]),
            loadLotReceipts(),
          ]);
          if (!active) return;

          const orders = Array.isArray(ordersRes) ? ordersRes : ordersRes?.items || [];
          const order =
            orders.find((o) => (record.order_id && o.id === record.order_id) || (o.batch_codes || []).includes(record.batch_number)) ||
            orders[0] ||
            null;
          const downtimes = Array.isArray(downtimesRes) ? downtimesRes : downtimesRes?.items || [];
          const seenMov = new Set();
          const movements = [...(movementsByOrder?.items || movementsByOrder || []), ...(movementsByDate?.items || movementsByDate || [])].filter((m) => {
            if (!m?.id || seenMov.has(m.id)) return false;
            seenMov.add(m.id);
            return true;
          });

          setData({
            loading: false,
            record,
            order,
            downtimes: downtimeInBatchWindow({ record, order, downtimes }),
            lots: ingredientLotsForBatch({ record, movements, receipts }),
            packaging: packagingIssuedForBatch({ record, movements }),
            holds: Array.isArray(holdsRes) ? holdsRes : holdsRes?.items || [],
            defects: Array.isArray(defectsRes) ? defectsRes : defectsRes?.items || [],
            wmsStock: Array.isArray(wmsRes) ? wmsRes : [],
            plDispatches: Array.isArray(plRes) ? plRes : [],
            lotMatches: [],
            lotInfo: { receipts: [], movements: [] },
          });
          return;
        }

        const [records, orders, receipts, movements, downtimes, holdsRes, defectsRes, wmsRes, plRes] = await Promise.all([
          loadBatchRecords(),
          loadOrders(),
          loadLotReceipts(),
          loadMovements(),
          loadDowntimes(),
          batch ? base44.entities.ProductHold.filter({ batch_number: batch }, { limit: 50 }).catch(() => []) : Promise.resolve([]),
          batch ? base44.entities.QualityDefect.filter({ batch_number: batch }, { limit: 50 }).catch(() => []) : Promise.resolve([]),
          batch ? supabase.from("wms_stock_items").select("*").ilike("batch_number", batch).eq("deleted", false).then((r) => r.data || []).catch(() => []) : Promise.resolve([]),
          batch ? supabase.from("pl_out_items").select("*").ilike("batch_number", batch).eq("deleted", false).then((r) => r.data || []).catch(() => []) : Promise.resolve([]),
        ]);
        if (!active) return;

        const record = batch
          ? records.find((r) => upper(r.batch_number) === upper(batch)) || null
          : null;
        const order = record
          ? orders.find((o) => (record.order_id && o.id === record.order_id) || (o.batch_codes || []).includes(record.batch_number)) || null
          : null;

        setData({
          loading: false,
          record,
          order,
          downtimes: record ? downtimeInBatchWindow({ record, order, downtimes }) : [],
          lots: record ? ingredientLotsForBatch({ record, movements, receipts }) : [],
          packaging: record ? packagingIssuedForBatch({ record, movements }) : [],
          holds: Array.isArray(holdsRes) ? holdsRes : holdsRes?.items || [],
          defects: Array.isArray(defectsRes) ? defectsRes : defectsRes?.items || [],
          wmsStock: Array.isArray(wmsRes) ? wmsRes : [],
          plDispatches: Array.isArray(plRes) ? plRes : [],
          lotMatches: lot ? batchesUsingLot({ lot, records, receipts, movements }) : [],
          lotInfo: lot ? lotDetails({ lot, receipts, movements }) : { receipts: [], movements: [] },
        });
      } catch (err) {
        if (active) {
          toast.error(err?.message || "Failed to load traceability data.");
          setData(EMPTY);
        }
      }
    };
    load();
    return () => { active = false; };
  }, [batch, lot]);

  return data;
}