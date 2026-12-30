import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { loadMachines, loadPackagingItems, loadProducts } from "@/lib/planning";
import {
  loadOrders,
  loadProductionSettings,
  loadReceipts,
  nextAutoTransitionMs,
  syncScheduledOrderStatuses,
} from "@/lib/production";
import { productService } from "@/services/productService";

// Everything the production pages need in one load: orders plus the Product
// Master, Machines, packaging stock and warehouse receipts they link to.
// Also automatically starts and completes scheduled orders per their allocated time.
export default function useProductionData({ includeDeleted = false } = {}) {
  const { user } = useAuth();
  const userRef = useRef(user);
  userRef.current = user;

  const [data, setData] = useState({
    orders: [],
    products: [],
    machines: [],
    packagingItems: [],
    receipts: [],
    settings: { id: "", batch_pattern: "", default_cph: 300 },
  });
  const [loading, setLoading] = useState(true);

  const applyAutoStatuses = useCallback(async (rawOrders) => {
    const { changed, updatedMap } = await syncScheduledOrderStatuses(rawOrders, { user: userRef.current });
    if (!changed) return rawOrders;
    return rawOrders.map((o) => updatedMap.get(o.id) || o);
  }, []);

  const reload = useCallback(async (forceArg = true) => {
    const force = forceArg !== false;
    try {
      const [rawOrders, products, rawMachines, packagingItems, receipts, settings] = await Promise.all([
        loadOrders({ includeDeleted, force, throwOnError: true }),
        loadProducts({ force }),
        loadMachines(),
        loadPackagingItems(),
        loadReceipts(),
        loadProductionSettings(),
      ]);
      const orders = await applyAutoStatuses(rawOrders);
      // Merge Machine (Tank) values from Master Data Sheet (products) and live orders into machines list (case-insensitive)
      const machineMap = new Map();
      (rawMachines || []).forEach((m) => {
        if (m?.name) machineMap.set(String(m.name).trim().toLowerCase(), m);
      });
      (products || []).forEach((p) => {
        const tankName = String(p?.default_machine || p?.machine_tank || p?.machine || "").trim();
        const key = tankName.toLowerCase();
        if (tankName && !machineMap.has(key)) {
          machineMap.set(key, {
            id: `tank-${tankName}`,
            name: tankName,
            location: p?.line_type || "Plant 1",
            capacity_cph: 300,
            status: "Active",
          });
        }
      });
      (orders || []).filter((o) => !o.deleted).forEach((o) => {
        const tankName = String(o?.machine || "").trim();
        const key = tankName.toLowerCase();
        if (tankName && !machineMap.has(key)) {
          machineMap.set(key, {
            id: `tank-${tankName}`,
            name: tankName,
            location: "Plant 1",
            capacity_cph: Number(o?.capacity_cph) || 300,
            status: "Active",
          });
        }
      });
      const machines = Array.from(machineMap.values()).sort((a, b) => String(a.name).localeCompare(String(b.name)));
      setData({ orders, products, machines, packagingItems, receipts, settings });
    } catch (err) {
      toast.error(err?.message || "Failed to load production data.");
    } finally {
      setLoading(false);
    }
  }, [includeDeleted, applyAutoStatuses]);

  useEffect(() => {
    reload(false);
    let timer = null;
    const debouncedReload = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        reload(true);
      }, 350);
    };
    const unsubs = [
      base44.entities.ProductionOrder.subscribe(debouncedReload),
      base44.entities.Machine.subscribe(debouncedReload),
      base44.entities.Product.subscribe(() => {
        productService.invalidateActiveProductsCache();
        debouncedReload();
      }),
    ];
    return () => {
      if (timer) clearTimeout(timer);
      unsubs.forEach((unsub) => {
        if (typeof unsub === "function") unsub();
      });
    };
  }, [reload]);

  // Live auto-transition timer: checks on the exact upcoming planned_start / planned_end
  // boundary (or every 30s at most) so open Schedule / Orders views transition automatically.
  const ordersRef = useRef(data.orders);
  ordersRef.current = data.orders;

  useEffect(() => {
    if (!data.orders.length) return;
    let cancelled = false;
    const nextMs = nextAutoTransitionMs(data.orders);
    const delay = nextMs != null ? Math.min(30_000, nextMs) : 30_000;

    const timer = setTimeout(async () => {
      if (cancelled) return;
      const { changed, updatedMap } = await syncScheduledOrderStatuses(ordersRef.current, { user: userRef.current });
      if (!cancelled && changed) {
        setData((prev) => ({
          ...prev,
          orders: prev.orders.map((o) => updatedMap.get(o.id) || o),
        }));
      }
    }, delay);

    const interval = setInterval(async () => {
      if (cancelled) return;
      const { changed, updatedMap } = await syncScheduledOrderStatuses(ordersRef.current, { user: userRef.current });
      if (!cancelled && changed) {
        setData((prev) => ({
          ...prev,
          orders: prev.orders.map((o) => updatedMap.get(o.id) || o),
        }));
      }
    }, 30_000);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      clearInterval(interval);
    };
  }, [data.orders]);

  return { ...data, loading, reload };
}
