import { useEffect, useState } from "react";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import { supabase } from "@/api/supabaseClient";
import { fetchAllRows } from "@/lib/supabasePagination";
import { loadOrders } from "@/lib/production";
import { loadBatchRecords } from "@/lib/labels";
import { loadQaSection } from "@/lib/qaHaccpStore";
import {
  batchesUsingLot, downtimeInBatchWindow, ingredientLotsForBatch, loadDowntimes, loadLotReceipts, loadMovements,
  lotDetails, packagingIssuedForBatch,
} from "@/lib/batchTrace";

const upper = (v) => (v || "").trim().toUpperCase();

const EMPTY = {
  loading: false,
  error: "",
  record: null,
  order: null,
  downtimes: [],
  lots: [],
  packaging: [],
  holds: [],
  defects: [],
  positiveReleases: [],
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
      setData((prev) => ({ ...prev, loading: true, error: "" }));
      const queryErrors = [];
      const captureQuery = (label, promise) =>
        promise
          .then((res) => {
            if (res && typeof res === "object" && "error" in res) {
              if (res.error) {
                queryErrors.push(`${label}: ${res.error.message || "Database error"}`);
                return [];
              }
              return Array.isArray(res.data) ? res.data : [];
            }
            return res;
          })
          .catch((err) => {
            queryErrors.push(`${label}: ${err?.message || "Database error"}`);
            return [];
          });

      try {
        const batchNorm = upper(batch);
        // When tracing a single batch without a lot parameter, look up only the targeted records.
        if (batch && !lot) {
          const [matchedBatches, holdsRes, defectsRes, wmsRes, plRes, prAll] = await Promise.all([
            captureQuery("batch records", supabase.from("batch_records").select("*").ilike("batch_number", batchNorm).neq("deleted", true).limit(20)),
            captureQuery("product holds", supabase.from("product_holds").select("*").ilike("batch_number", batchNorm).neq("deleted", true).limit(50)),
            captureQuery("quality defects", supabase.from("quality_defects").select("*").ilike("batch_number", batchNorm).neq("deleted", true).limit(50)),
            captureQuery(
              "WMS stock",
              fetchAllRows((from, to) =>
                supabase.from("wms_stock_items").select("*").ilike("batch_number", batchNorm).neq("deleted", true).order("id", { ascending: true }).range(from, to)
              )
            ),
            captureQuery(
              "dispatch records",
              fetchAllRows((from, to) =>
                supabase.from("pl_out_items").select("*").ilike("batch_number", batchNorm).neq("deleted", true).order("id", { ascending: true }).range(from, to)
              )
            ),
            captureQuery("positive releases", loadQaSection("positive_releases", [], { throwOnError: true })),
          ]);
          const partialError = queryErrors.length ? queryErrors[0] : "";
          if (partialError && active) {
            toast.error(`Some traceability records could not be loaded: ${partialError}`);
          }
          const batchList = Array.isArray(matchedBatches) ? matchedBatches : [];
          const record = batchList.find((r) => upper(r.batch_number) === batchNorm) || batchList[0] || null;
          const positiveReleases = (Array.isArray(prAll) ? prAll : []).filter(
            (pr) => upper(pr?.batch_number) === batchNorm
          );

          if (!record) {
            if (!active) return;
            setData({
              ...EMPTY,
              error: partialError,
              holds: Array.isArray(holdsRes) ? holdsRes : [],
              defects: Array.isArray(defectsRes) ? defectsRes : [],
              positiveReleases,
              wmsStock: Array.isArray(wmsRes) ? wmsRes : [],
              plDispatches: Array.isArray(plRes) ? plRes : [],
            });
            return;
          }

          const prodDate = String(record.production_date || "").slice(0, 10);
          const [ordersRes, downtimesRes, movementsByOrder, movementsByDate, movementsByBatch, receipts] = await Promise.all([
            record.order_id
              ? captureQuery("production order", base44.entities.ProductionOrder.filter({ id: record.order_id }, { limit: 5, throwOnError: true }))
              : record.order_number
              ? captureQuery("production order", base44.entities.ProductionOrder.filter({ order_number: record.order_number }, { limit: 5, throwOnError: true }))
              : loadOrders(),
            prodDate
              ? captureQuery("downtime", base44.entities.Downtime.filter({ shift_date: prodDate }, { limit: 300, throwOnError: true }))
              : loadDowntimes(),
            record.order_number
              ? captureQuery("packaging movements", base44.entities.PackagingMovement.filter({ production_order: record.order_number }, { limit: 300, throwOnError: true }))
              : Promise.resolve([]),
            prodDate
              ? captureQuery("packaging movements", base44.entities.PackagingMovement.filter({ movement_date: prodDate }, { limit: 300, throwOnError: true }))
              : Promise.resolve([]),
            captureQuery("packaging movements", base44.entities.PackagingMovement.filter({ batch_number: record.batch_number }, { limit: 300, throwOnError: true })),
            loadLotReceipts(),
          ]);
          if (!active) return;

          const orders = Array.isArray(ordersRes) ? ordersRes : ordersRes?.items || [];
          const order =
            orders.find(
              (o) =>
                (record.order_id && o.id === record.order_id) ||
                (record.order_number && upper(o.order_number) === upper(record.order_number)) ||
                (o.batch_codes || []).some((c) => upper(c) === upper(record.batch_number))
            ) || null;
          const downtimes = Array.isArray(downtimesRes) ? downtimesRes : downtimesRes?.items || [];
          const seenMov = new Set();
          const movements = [
            ...(movementsByOrder?.items || movementsByOrder || []),
            ...(movementsByDate?.items || movementsByDate || []),
            ...(movementsByBatch?.items || movementsByBatch || []),
          ].filter((m) => {
            if (!m?.id || seenMov.has(m.id)) return false;
            seenMov.add(m.id);
            return true;
          });

          setData({
            loading: false,
            error: partialError,
            record,
            order,
            downtimes: downtimeInBatchWindow({ record, order, downtimes }),
            lots: ingredientLotsForBatch({ record, movements, receipts }),
            packaging: packagingIssuedForBatch({ record, movements }),
            holds: Array.isArray(holdsRes) ? holdsRes : [],
            defects: Array.isArray(defectsRes) ? defectsRes : [],
            positiveReleases,
            wmsStock: Array.isArray(wmsRes) ? wmsRes : [],
            plDispatches: Array.isArray(plRes) ? plRes : [],
            lotMatches: [],
            lotInfo: { receipts: [], movements: [] },
          });
          return;
        }

        const [records, orders, receipts, movements, downtimes, holdsRes, defectsRes, wmsRes, plRes, prAll] = await Promise.all([
          loadBatchRecords(),
          loadOrders(),
          loadLotReceipts(),
          loadMovements(),
          loadDowntimes(),
          batch ? captureQuery("product holds", supabase.from("product_holds").select("*").ilike("batch_number", batchNorm).neq("deleted", true).limit(50)) : Promise.resolve([]),
          batch ? captureQuery("quality defects", supabase.from("quality_defects").select("*").ilike("batch_number", batchNorm).neq("deleted", true).limit(50)) : Promise.resolve([]),
          batch
            ? captureQuery(
                "WMS stock",
                fetchAllRows((from, to) =>
                  supabase.from("wms_stock_items").select("*").ilike("batch_number", batchNorm).neq("deleted", true).order("id", { ascending: true }).range(from, to)
                )
              )
            : Promise.resolve([]),
          batch
            ? captureQuery(
                "dispatch records",
                fetchAllRows((from, to) =>
                  supabase.from("pl_out_items").select("*").ilike("batch_number", batchNorm).neq("deleted", true).order("id", { ascending: true }).range(from, to)
                )
              )
            : Promise.resolve([]),
          batch ? captureQuery("positive releases", loadQaSection("positive_releases", [], { throwOnError: true })) : Promise.resolve([]),
        ]);
        if (!active) return;
        const partialError = queryErrors.length ? queryErrors[0] : "";
        if (partialError) {
          toast.error(`Some traceability records could not be loaded: ${partialError}`);
        }

        const record = batch
          ? records.find((r) => upper(r.batch_number) === batchNorm) || null
          : null;
        const order = record
          ? orders.find(
              (o) =>
                (record.order_id && o.id === record.order_id) ||
                (record.order_number && upper(o.order_number) === upper(record.order_number)) ||
                (o.batch_codes || []).some((c) => upper(c) === upper(record.batch_number))
            ) || null
          : null;
        const positiveReleases = batch
          ? (Array.isArray(prAll) ? prAll : []).filter((pr) => upper(pr?.batch_number) === batchNorm)
          : [];

        setData({
          loading: false,
          error: partialError,
          record,
          order,
          downtimes: record ? downtimeInBatchWindow({ record, order, downtimes }) : [],
          lots: record ? ingredientLotsForBatch({ record, movements, receipts }) : [],
          packaging: record ? packagingIssuedForBatch({ record, movements }) : [],
          holds: Array.isArray(holdsRes) ? holdsRes : [],
          defects: Array.isArray(defectsRes) ? defectsRes : [],
          positiveReleases,
          wmsStock: Array.isArray(wmsRes) ? wmsRes : [],
          plDispatches: Array.isArray(plRes) ? plRes : [],
          lotMatches: lot ? batchesUsingLot({ lot, records, receipts, movements }) : [],
          lotInfo: lot ? lotDetails({ lot, receipts, movements }) : { receipts: [], movements: [] },
        });
      } catch (err) {
        if (active) {
          const msg = err?.message || "Failed to load traceability data.";
          toast.error(msg);
          setData({ ...EMPTY, error: msg });
        }
      }
    };
    load();
    return () => { active = false; };
  }, [batch, lot]);

  return data;
}