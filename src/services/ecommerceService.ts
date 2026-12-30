import { supabase } from '@/api/supabaseClient';
import {
  localDateNextDayUTC,
  localDateStartUTC,
  monthEndUTC,
  monthStartUTC,
} from '@/lib/ecomTimezone';

export type EcomPlatform = 'SHOPEE' | 'TIKTOK';
export type EcomOrderStatus = 'building' | 'packed';

export interface EcomOrder {
  id: string;
  created_at: string;
  updated_at: string;
  order_code: string;
  status: EcomOrderStatus;
  platform: EcomPlatform | string | null;
  runner_name: string;
  packer_id: string | null;
  packer_name: string;
  packed_date: string | null;
  deleted_at: string | null;
  deleted_by_name: string;
  deleted: boolean;
}

export interface EcomOrderItem {
  id: string;
  created_at: string;
  updated_at: string;
  order_id: string;
  order_code: string;
  item_name: string;
  batch_number: string;
  expiry_date: string;
  quantity: number;
  runner_name: string;
  gtin: string;
  sku: string;
  item_description: string;
  manufacturing_date: string;
  deleted: boolean;
}

export interface EcomPacker {
  id: string;
  created_at: string;
  updated_at: string;
  name: string;
  sort_order: number;
  user_id: string | null;
  deleted: boolean;
}

export interface EcomProduct {
  id: string;
  created_at: string;
  updated_at: string;
  item_name: string;
  shopee_price: number;
  tiktok_price: number;
  cost: number;
  sort_order: number;
  deleted: boolean;
}

export interface OrderFilterParams {
  orderCode?: string;
  batchNumber?: string;
  month?: string;
  startDate?: string;
  endDate?: string;
}

function formatSupabaseError(context: string, error: { message?: string; code?: string }): Error {
  const msg = error?.message || 'Database error';
  if (/relation .*ecom_.* does not exist/i.test(msg) || error?.code === '42P01' || /Could not find the table 'public\.ecom_/i.test(msg)) {
    return new Error(
      'E-commerce tables are not created yet in Supabase. Please run supabase/ecommerce_migration.sql in your Supabase SQL Editor.'
    );
  }
  return new Error(`${context}: ${msg}`);
}

function escapeIlike(term: string): string {
  return term.replace(/[\\%_]/g, (m) => `\\${m}`);
}

async function fetchItemsForOrderIds(orderIds: string[]): Promise<Record<string, EcomOrderItem[]>> {
  const grouped: Record<string, EcomOrderItem[]> = {};
  if (!orderIds.length) return grouped;

  const CHUNK = 200;
  const CONCURRENCY = 5;
  const slices: string[][] = [];
  for (let i = 0; i < orderIds.length; i += CHUNK) {
    slices.push(orderIds.slice(i, i + CHUNK));
  }

  for (let i = 0; i < slices.length; i += CONCURRENCY) {
    const batch = slices.slice(i, i + CONCURRENCY);
    const results = await Promise.all(
      batch.map((slice) =>
        supabase
          .from('ecom_order_items')
          .select('*')
          .in('order_id', slice)
          .neq('deleted', true)
          .order('created_at', { ascending: false })
      )
    );
    for (const { data, error } of results) {
      if (error) throw formatSupabaseError('Failed to load order items', error);
      for (const row of (data || []) as EcomOrderItem[]) {
        const normalized: EcomOrderItem = {
          ...row,
          quantity: Number(row.quantity) || 0,
        };
        if (!grouped[row.order_id]) grouped[row.order_id] = [];
        grouped[row.order_id].push(normalized);
      }
    }
  }
  return grouped;
}

async function fetchPaginatedRows<T = any>(
  buildQuery: () => any,
  maxRows = 5000
): Promise<{ data: T[]; error: any }> {
  const PAGE = 1000;
  const collected: T[] = [];
  for (let offset = 0; collected.length < maxRows; offset += PAGE) {
    const batchSize = Math.min(PAGE, maxRows - collected.length);
    const { data, error } = await buildQuery().range(offset, offset + batchSize - 1);
    if (error) return { data: [], error };
    const rows = (data || []) as T[];
    collected.push(...rows);
    if (rows.length < batchSize) break;
  }
  return { data: collected, error: null };
}

async function resolveBatchOrderIds(batchNumber: string): Promise<string[] | null> {
  const term = batchNumber.trim();
  if (!term) return null;
  const joined = await fetchPaginatedRows(() =>
    supabase
      .from('ecom_order_items')
      .select('order_id, ecom_orders!inner(id)')
      .ilike('batch_number', escapeIlike(term))
      .neq('deleted', true)
      .is('ecom_orders.deleted_at', null)
      .neq('ecom_orders.deleted', true)
      .order('id', { ascending: true })
  );

  if (!joined.error) {
    return [...new Set((joined.data || []).map((r: any) => r.order_id).filter(Boolean))];
  }

  const { data, error } = await fetchPaginatedRows(() =>
    supabase
      .from('ecom_order_items')
      .select('order_id')
      .ilike('batch_number', escapeIlike(term))
      .neq('deleted', true)
      .order('id', { ascending: true })
  );

  if (error) throw formatSupabaseError('Failed to search batch number', error);
  return [...new Set((data || []).map((r: any) => r.order_id).filter(Boolean))];
}

function applyDateBounds(qb: any, filters: OrderFilterParams) {
  const gtes: string[] = [];
  const lts: string[] = [];
  if (filters.month) {
    gtes.push(monthStartUTC(filters.month));
    lts.push(monthEndUTC(filters.month));
  }
  if (filters.startDate) gtes.push(localDateStartUTC(filters.startDate));
  if (filters.endDate) lts.push(localDateNextDayUTC(filters.endDate));

  let q = qb;
  if (gtes.length) q = q.gte('created_at', gtes.sort()[gtes.length - 1]);
  if (lts.length) q = q.lt('created_at', lts.sort()[0]);
  return q;
}

const ORDER_ID_IN_CHUNK_SIZE = 150;

/** Build base query for active (non-deleted) e-commerce orders with non-ID filters applied. */
function buildActiveOrdersBaseQuery(filters: OrderFilterParams) {
  let q = supabase
    .from('ecom_orders')
    .select('*')
    .is('deleted_at', null)
    .neq('deleted', true);
  if (filters.orderCode?.trim()) {
    q = q.ilike('order_code', `%${escapeIlike(filters.orderCode.trim())}%`);
  }
  return applyDateBounds(q, filters);
}

/** Chunk `.in('id', ...)` when batch search matches >150 orders so PostgREST URL limits are safe. */
async function fetchChunkedActiveOrdersByIds(
  filters: OrderFilterParams,
  batchOrderIds: string[],
  maxRows: number,
  errorLabel: string
): Promise<EcomOrder[]> {
  const allRows: EcomOrder[] = [];
  for (let i = 0; i < batchOrderIds.length; i += ORDER_ID_IN_CHUNK_SIZE) {
    const chunk = batchOrderIds.slice(i, i + ORDER_ID_IN_CHUNK_SIZE);
    const { data, error } = await buildActiveOrdersBaseQuery(filters)
      .in('id', chunk)
      .order('created_at', { ascending: false })
      .limit(maxRows);
    if (error) throw formatSupabaseError(errorLabel, error);
    if (data?.length) allRows.push(...(data as EcomOrder[]));
  }
  allRows.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  return allRows.slice(0, maxRows);
}

export const ecommerceService = {
  // ---------------- ORDERS ----------------

  async listRecentOrders(limit = 5): Promise<EcomOrder[]> {
    const { data, error } = await supabase
      .from('ecom_orders')
      .select('*')
      .is('deleted_at', null)
      .neq('deleted', true)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) throw formatSupabaseError('Failed to load recent orders', error);
    return (data || []) as EcomOrder[];
  },

  async findActiveOrderByCode(orderCode: string): Promise<EcomOrder | null> {
    const clean = orderCode.trim();
    if (!clean) return null;
    const { data, error } = await supabase
      .from('ecom_orders')
      .select('*')
      .eq('order_code', clean)
      .is('deleted_at', null)
      .neq('deleted', true)
      .order('created_at', { ascending: false })
      .limit(1);

    if (error) throw formatSupabaseError('Failed to look up order', error);
    return ((data || [])[0] as EcomOrder) || null;
  },

  async createOrder(input: {
    order_code: string;
    platform: EcomPlatform;
    runner_name: string;
  }): Promise<EcomOrder> {
    const { data, error } = await supabase
      .from('ecom_orders')
      .insert({
        order_code: input.order_code.trim(),
        status: 'building',
        platform: input.platform,
        runner_name: input.runner_name || '',
        packer_name: '',
        deleted_by_name: '',
        deleted: false,
      })
      .select('*')
      .single();

    if (error) throw formatSupabaseError('Failed to create order', error);
    return data as EcomOrder;
  },

  async assignOrderPacker(
    orderId: string,
    packerName: string,
    packerId?: string | null
  ): Promise<EcomOrder> {
    const patch: Record<string, any> = {
      packer_name: packerName || '',
      updated_at: new Date().toISOString(),
    };
    if (packerId !== undefined) {
      patch.packer_id = packerId || null;
    }

    const { data, error } = await supabase
      .from('ecom_orders')
      .update(patch)
      .eq('id', orderId)
      .select('*')
      .single();

    if (error) throw formatSupabaseError('Failed to assign packer', error);
    return data as EcomOrder;
  },

  async markOrderPacked(
    orderId: string,
    input: { packer_id?: string | null; packer_name?: string }
  ): Promise<EcomOrder> {
    const now = new Date().toISOString();
    const patch: Record<string, any> = {
      status: 'packed',
      packer_id: input.packer_id || null,
      packed_date: now,
      updated_at: now,
    };
    if (input.packer_name !== undefined) {
      patch.packer_name = input.packer_name;
    }

    const { data, error } = await supabase
      .from('ecom_orders')
      .update(patch)
      .eq('id', orderId)
      .select('*')
      .single();

    if (error) throw formatSupabaseError('Failed to mark order as packed', error);
    return data as EcomOrder;
  },

  async softDeleteOrder(orderId: string, deletedByName: string): Promise<void> {
    const now = new Date().toISOString();
    const { error } = await supabase
      .from('ecom_orders')
      .update({
        deleted_at: now,
        deleted_by_name: deletedByName || '',
        deleted: true,
        updated_at: now,
      })
      .eq('id', orderId);

    if (error) throw formatSupabaseError('Failed to delete order', error);
  },

  async restoreOrder(orderId: string): Promise<void> {
    const { error } = await supabase
      .from('ecom_orders')
      .update({
        deleted_at: null,
        deleted_by_name: '',
        deleted: false,
        updated_at: new Date().toISOString(),
      })
      .eq('id', orderId);

    if (error) throw formatSupabaseError('Failed to restore order', error);
  },

  async permanentlyDeleteOrder(orderId: string): Promise<void> {
    const { error: itemErr } = await supabase
      .from('ecom_order_items')
      .delete()
      .eq('order_id', orderId);
    if (itemErr) throw formatSupabaseError('Failed to delete order items', itemErr);

    const { error } = await supabase.from('ecom_orders').delete().eq('id', orderId);
    if (error) throw formatSupabaseError('Failed to permanently delete order', error);
  },

  async queryActiveOrdersPage(
    filters: OrderFilterParams,
    page = 1,
    pageSize = 100
  ): Promise<{
    orders: EcomOrder[];
    itemsByOrderId: Record<string, EcomOrderItem[]>;
    hasNext: boolean;
  }> {
    const batchOrderIds = await resolveBatchOrderIds(filters.batchNumber || '');
    if (batchOrderIds !== null && batchOrderIds.length === 0) {
      return { orders: [], itemsByOrderId: {}, hasNext: false };
    }

    const from = Math.max(0, (page - 1) * pageSize);
    const to = from + pageSize; // fetch pageSize + 1 rows to know if there is a next page

    let fetched: EcomOrder[];
    if (batchOrderIds !== null && batchOrderIds.length > ORDER_ID_IN_CHUNK_SIZE) {
      const merged = await fetchChunkedActiveOrdersByIds(
        filters,
        batchOrderIds,
        to + 1,
        'Failed to load order records'
      );
      fetched = merged.slice(from, to + 1);
    } else {
      let q = buildActiveOrdersBaseQuery(filters);
      if (batchOrderIds !== null) q = q.in('id', batchOrderIds);
      const { data, error } = await q.order('created_at', { ascending: false }).range(from, to);
      if (error) throw formatSupabaseError('Failed to load order records', error);
      fetched = (data || []) as EcomOrder[];
    }

    const hasNext = fetched.length > pageSize;
    const orders = hasNext ? fetched.slice(0, pageSize) : fetched;
    const itemsByOrderId = await fetchItemsForOrderIds(orders.map((o) => o.id));

    return { orders, itemsByOrderId, hasNext };
  },

  async exportActiveOrders(
    filters: OrderFilterParams,
    maxRows = 5000
  ): Promise<{
    orders: EcomOrder[];
    itemsByOrderId: Record<string, EcomOrderItem[]>;
  }> {
    const batchOrderIds = await resolveBatchOrderIds(filters.batchNumber || '');
    if (batchOrderIds !== null && batchOrderIds.length === 0) {
      return { orders: [], itemsByOrderId: {} };
    }

    let orders: EcomOrder[];
    if (batchOrderIds !== null && batchOrderIds.length > ORDER_ID_IN_CHUNK_SIZE) {
      orders = await fetchChunkedActiveOrdersByIds(
        filters,
        batchOrderIds,
        maxRows,
        'Failed to export orders'
      );
    } else {
      let q = buildActiveOrdersBaseQuery(filters);
      if (batchOrderIds !== null) q = q.in('id', batchOrderIds);
      const { data, error } = await q.order('created_at', { ascending: false }).limit(maxRows);
      if (error) throw formatSupabaseError('Failed to export orders', error);
      orders = (data || []) as EcomOrder[];
    }

    const itemsByOrderId = await fetchItemsForOrderIds(orders.map((o) => o.id));
    return { orders, itemsByOrderId };
  },

  async queryDeletedOrdersPage(
    page = 1,
    pageSize = 100
  ): Promise<{
    orders: EcomOrder[];
    itemsByOrderId: Record<string, EcomOrderItem[]>;
    hasNext: boolean;
  }> {
    const from = Math.max(0, (page - 1) * pageSize);
    const to = from + pageSize;

    const { data, error } = await supabase
      .from('ecom_orders')
      .select('*')
      .not('deleted_at', 'is', null)
      .order('deleted_at', { ascending: false })
      .range(from, to);

    if (error) throw formatSupabaseError('Failed to load deleted orders', error);

    const fetched = (data || []) as EcomOrder[];
    const hasNext = fetched.length > pageSize;
    const orders = hasNext ? fetched.slice(0, pageSize) : fetched;
    const itemsByOrderId = await fetchItemsForOrderIds(orders.map((o) => o.id));

    return { orders, itemsByOrderId, hasNext };
  },

  // ---------------- ORDER ITEMS ----------------

  async listOrderItems(orderId: string): Promise<EcomOrderItem[]> {
    const { data, error } = await supabase
      .from('ecom_order_items')
      .select('*')
      .eq('order_id', orderId)
      .neq('deleted', true)
      .order('created_at', { ascending: true });

    if (error) throw formatSupabaseError('Failed to load order items', error);
    return ((data || []) as EcomOrderItem[]).map((row) => ({
      ...row,
      quantity: Number(row.quantity) || 0,
    }));
  },

  async addOrderItem(input: {
    order_id: string;
    order_code: string;
    item_name: string;
    batch_number?: string;
    expiry_date?: string;
    gtin?: string;
    sku?: string;
    item_description?: string;
    manufacturing_date?: string;
    quantity: number;
    runner_name?: string;
  }): Promise<EcomOrderItem> {
    const { data, error } = await supabase
      .from('ecom_order_items')
      .insert({
        order_id: input.order_id,
        order_code: input.order_code || '',
        item_name: input.item_name,
        batch_number: input.batch_number || '',
        expiry_date: input.expiry_date || '',
        gtin: input.gtin || '',
        sku: input.sku || '',
        item_description: input.item_description || '',
        manufacturing_date: input.manufacturing_date || '',
        quantity: Number(input.quantity) || 1,
        runner_name: input.runner_name || '',
        deleted: false,
      })
      .select('*')
      .single();

    if (error) throw formatSupabaseError('Failed to add item to order', error);
    return { ...(data as EcomOrderItem), quantity: Number(data.quantity) || 1 };
  },

  async removeOrderItem(itemId: string): Promise<void> {
    const { error } = await supabase.from('ecom_order_items').delete().eq('id', itemId);
    if (error) throw formatSupabaseError('Failed to remove item', error);
  },

  async listRecentItemNames(limit = 1000): Promise<string[]> {
    const joined = await supabase
      .from('ecom_order_items')
      .select('item_name, ecom_orders!inner(id)')
      .neq('deleted', true)
      .is('ecom_orders.deleted_at', null)
      .neq('ecom_orders.deleted', true)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (!joined.error) {
      return [...new Set((joined.data || []).map((r: any) => r.item_name).filter(Boolean))];
    }

    const { data, error } = await supabase
      .from('ecom_order_items')
      .select('item_name')
      .neq('deleted', true)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) throw formatSupabaseError('Failed to load scanned item names', error);
    return [...new Set((data || []).map((r: any) => r.item_name).filter(Boolean))];
  },

  async lookupBatchMetadata(batchNumber: string): Promise<{
    item_name: string;
    batch_number: string;
    expiry_date: string;
    manufacturing_date: string;
    sku: string;
    gtin: string;
    description: string;
  } | null> {
    const clean = batchNumber.trim();
    if (!clean) return null;
    const { data: batchRows, error: batchError } = await supabase
      .from('batch_records')
      .select('*')
      .ilike('batch_number', escapeIlike(clean))
      .neq('deleted', true)
      .order('created_at', { ascending: false })
      .limit(1);

    if (batchError) throw formatSupabaseError('Failed to look up batch record', batchError);
    if (!batchRows?.length) return null;
    const rec: any = batchRows[0];
    let prod: any = null;
    if (rec.product_id) {
      const { data: prodRows, error: prodError } = await supabase
        .from('products')
        .select('id, product_code, product_name, display_name, carton_description, carton_barcode, barcode')
        .eq('id', rec.product_id)
        .limit(1);
      if (prodError) {
        console.warn('[ecommerceService] Could not enrich product details for batch:', prodError.message);
      }
      prod = prodRows?.[0] || null;
    }
    return {
      item_name: String(rec.product_name || prod?.display_name || prod?.product_name || '').trim(),
      batch_number: String(rec.batch_number || clean).trim(),
      expiry_date: rec.expiry_date ? String(rec.expiry_date).slice(0, 10) : '',
      manufacturing_date: rec.production_date ? String(rec.production_date).slice(0, 10) : '',
      sku: String(rec.product_code || prod?.product_code || '').trim(),
      gtin: String(prod?.carton_barcode || prod?.barcode || '').trim(),
      description: String(prod?.carton_description || rec.product_name || '').trim(),
    };
  },

  // ---------------- PACKERS ----------------

  async listPackers(): Promise<EcomPacker[]> {
    const { data, error } = await supabase
      .from('ecom_packers')
      .select('*')
      .neq('deleted', true)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true })
      .limit(500);

    if (error) throw formatSupabaseError('Failed to load packers', error);
    return ((data || []) as EcomPacker[]).map((p) => ({
      ...p,
      sort_order: Number(p.sort_order) || 0,
    }));
  },

  async createPacker(input: { name: string; sort_order?: number; user_id?: string | null }): Promise<EcomPacker> {
    const { data, error } = await supabase
      .from('ecom_packers')
      .insert({
        name: input.name.trim(),
        sort_order: Number(input.sort_order) || 0,
        user_id: input.user_id || null,
        deleted: false,
      })
      .select('*')
      .single();

    if (error) throw formatSupabaseError('Failed to add packer', error);
    return { ...(data as EcomPacker), sort_order: Number(data.sort_order) || 0 };
  },

  // ---------------- PRODUCTS (PRICES & COSTS) ----------------

  async listProducts(): Promise<EcomProduct[]> {
    const { data, error } = await fetchPaginatedRows(() =>
      supabase
        .from('ecom_products')
        .select('*')
        .neq('deleted', true)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: false })
    );

    if (error) throw formatSupabaseError('Failed to load product prices', error);
    return ((data || []) as EcomProduct[]).map((p) => ({
      ...p,
      shopee_price: Number(p.shopee_price) || 0,
      tiktok_price: Number(p.tiktok_price) || 0,
      cost: Number(p.cost) || 0,
      sort_order: p.sort_order !== null && p.sort_order !== undefined ? Number(p.sort_order) : 0,
    }));
  },

  async createProduct(input: {
    item_name: string;
    shopee_price?: number;
    tiktok_price?: number;
    cost?: number;
    sort_order?: number;
  }): Promise<EcomProduct> {
    const { data, error } = await supabase
      .from('ecom_products')
      .insert({
        item_name: input.item_name.trim(),
        shopee_price: Number(input.shopee_price) || 0,
        tiktok_price: Number(input.tiktok_price) || 0,
        cost: Number(input.cost) || 0,
        sort_order: Number(input.sort_order) || 0,
        deleted: false,
      })
      .select('*')
      .single();

    if (error) throw formatSupabaseError('Failed to add product', error);
    return {
      ...(data as EcomProduct),
      shopee_price: Number(data.shopee_price) || 0,
      tiktok_price: Number(data.tiktok_price) || 0,
      cost: Number(data.cost) || 0,
      sort_order: Number(data.sort_order) || 0,
    };
  },

  async deleteProduct(productId: string): Promise<void> {
    const { error } = await supabase.from('ecom_products').delete().eq('id', productId);
    if (error) throw formatSupabaseError('Failed to delete product', error);
  },

  async bulkUpdateProducts(
    updates: Array<{
      id: string;
      item_name?: string;
      shopee_price?: number;
      tiktok_price?: number;
      cost?: number;
      sort_order?: number;
    }>
  ): Promise<void> {
    if (!updates.length) return;
    const now = new Date().toISOString();
    const CHUNK = 100;
    for (let i = 0; i < updates.length; i += CHUNK) {
      const chunk = updates.slice(i, i + CHUNK);
      const ids = chunk.map((u) => u.id).filter(Boolean);
      if (!ids.length) continue;

      const { data: existingRows, error: fetchErr } = await supabase
        .from('ecom_products')
        .select('id, item_name, shopee_price, tiktok_price, cost, sort_order, deleted')
        .in('id', ids);
      if (fetchErr) throw formatSupabaseError('Failed to save product updates', fetchErr);

      const byId = new Map((existingRows || []).map((row: any) => [row.id, row]));
      const mergedRows = chunk
        .filter((u) => byId.has(u.id))
        .map(({ id, ...patch }) => {
          const prev = byId.get(id);
          return {
            id,
            item_name: patch.item_name !== undefined ? patch.item_name : prev.item_name,
            shopee_price: patch.shopee_price !== undefined ? patch.shopee_price : prev.shopee_price,
            tiktok_price: patch.tiktok_price !== undefined ? patch.tiktok_price : prev.tiktok_price,
            cost: patch.cost !== undefined ? patch.cost : prev.cost,
            sort_order: patch.sort_order !== undefined ? patch.sort_order : prev.sort_order,
            deleted: prev.deleted ?? false,
            updated_at: now,
          };
        });

      if (!mergedRows.length) continue;
      const { error } = await supabase
        .from('ecom_products')
        .upsert(mergedRows, { onConflict: 'id' });
      if (error) throw formatSupabaseError('Failed to save product updates', error);
    }
  },

  // ---------------- ANALYSIS ----------------

  async getAnalysisData(params: {
    filterType: 'month' | 'date';
    month: string;
    date: string;
  }): Promise<{
    orders: EcomOrder[];
    items: EcomOrderItem[];
    products: EcomProduct[];
  }> {
    const startUtc =
      params.filterType === 'date'
        ? localDateStartUTC(params.date)
        : monthStartUTC(params.month);
    const endUtc =
      params.filterType === 'date'
        ? localDateNextDayUTC(params.date)
        : monthEndUTC(params.month);

    const [ordersRes, products] = await Promise.all([
      fetchPaginatedRows<EcomOrder>(() =>
        supabase
          .from('ecom_orders')
          .select('*')
          .is('deleted_at', null)
          .neq('deleted', true)
          .gte('created_at', startUtc)
          .lt('created_at', endUtc)
          .order('created_at', { ascending: false })
      ),
      this.listProducts(),
    ]);

    if (ordersRes.error) throw formatSupabaseError('Failed to load analysis orders', ordersRes.error);
    const orders = (ordersRes.data || []) as EcomOrder[];
    const grouped = await fetchItemsForOrderIds(orders.map((o) => o.id));
    const items = Object.values(grouped).flat();

    return { orders, items, products };
  },
};
