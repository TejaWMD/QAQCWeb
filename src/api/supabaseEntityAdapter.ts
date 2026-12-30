import { toast } from 'sonner';
import { supabase } from './supabaseClient';

const readErrorToastTimestamps = new Map<string, number>();
function notifyReadError(table: string, label: string, message?: string) {
  const key = `${table}:${label}`;
  const now = Date.now();
  const last = readErrorToastTimestamps.get(key) || 0;
  if (now - last < 10_000) return;
  readErrorToastTimestamps.set(key, now);
  toast.error(`Failed to load ${table}: ${message || 'Database error'}`);
}

interface SharedTableSubscription {
  channel: ReturnType<typeof supabase.channel>;
  listeners: Set<(payload: any) => void>;
}

const sharedTableSubscriptions = new Map<string, SharedTableSubscription>();

function subscribeSharedTable(table: string, listener: (payload: any) => void): () => void {
  let entry = sharedTableSubscriptions.get(table);
  if (!entry) {
    const listeners = new Set<(payload: any) => void>();
    const channel = supabase
      .channel(`realtime_${table}_shared`)
      .on('postgres_changes', { event: '*', schema: 'public', table }, (payload) => {
        for (const fn of Array.from(listeners)) {
          try {
            fn(payload);
          } catch (err) {
            console.error(`[Supabase:${table}] realtime listener error:`, err);
          }
        }
      })
      .subscribe();
    entry = { channel, listeners };
    sharedTableSubscriptions.set(table, entry);
  }
  entry.listeners.add(listener);
  return () => {
    const current = sharedTableSubscriptions.get(table);
    if (!current) return;
    current.listeners.delete(listener);
    if (current.listeners.size === 0) {
      sharedTableSubscriptions.delete(table);
      supabase.removeChannel(current.channel);
    }
  };
}

export const ENTITY_TABLE_MAP: Record<string, string> = {
  ActivityLog: 'activity_logs',
  AuditLog: 'audit_logs',
  BaselineCapacity: 'baseline_capacitys',
  BatchRecord: 'batch_records',
  BatchLog: 'batch_logs',
  BatchYield: 'batch_yields',
  CAPA: 'capas',
  CustomerOrder: 'customer_orders',
  DisciplineCase: 'discipline_cases',
  Downtime: 'downtimes',
  EcomOrder: 'ecom_orders',
  EcomOrderItem: 'ecom_order_items',
  EcomPacker: 'ecom_packers',
  EcomProduct: 'ecom_products',
  FillCheck: 'fill_checks',
  FinishedGoodsInventory: 'finished_goods_inventory',
  FormConfig: 'form_configs',
  GoodsReceipt: 'goods_receipts',
  HACCPCheck: 'haccpchecks',
  HalalVerification: 'halal_verifications',
  LabelSettings: 'label_settings',
  Machine: 'machines',
  OTLog: 'otlogs',
  OperationLog: 'operation_logs',
  PackagingApproval: 'packaging_approvals',
  PackagingItem: 'packaging_items',
  PackagingMovement: 'packaging_movements',
  PackagingSettings: 'packaging_settings',
  PackagingWaste: 'packaging_wastes',
  PlOut: 'pl_outs',
  PlOutItem: 'pl_out_items',
  Product: 'products',
  ProductHold: 'product_holds',
  ProductImport: 'product_imports',
  ProductLog: 'product_logs',
  ProductSettings: 'product_settings',
  ProductionLog: 'production_logs',
  ProductionOrder: 'production_orders',
  ProductionSchedule: 'production_schedules',
  ProductionSettings: 'production_settings',
  PurchaseOrder: 'purchase_orders',
  PurchaseRequest: 'purchase_requests',
  QualityDefect: 'quality_defects',
  RackLine: 'rack_lines',
  RegistrationRequest: 'registration_requests',
  Request: 'requests',
  ReworkRecord: 'rework_records',
  SalesPlanning: 'sales_planning',
  ShiftLog: 'shift_logs',
  ShippingTransfer: 'shipping_transfers',
  StaffingRecord: 'staffing_records',
  StagingArea: 'staging_areas',
  StockTake: 'stock_takes',
  StockTakeItem: 'stock_take_items',
  Supplier: 'suppliers',
  Task: 'tasks',
  User: 'users',
  UserInvite: 'user_invites',
  WarehouseItem: 'warehouse_items',
  WarehouseRack: 'warehouse_racks',
  WarehouseSettings: 'warehouse_settings',
  WastageLog: 'wastage_logs',
  WmsStockInLog: 'wms_stock_in_logs',
  WmsStockItem: 'wms_stock_items',
  YieldLossSettings: 'yield_loss_settings',
};

function resolveTable(entityName: string): string {
  if (ENTITY_TABLE_MAP[entityName]) return ENTITY_TABLE_MAP[entityName];
  return entityName.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase() + 's';
}

function mapSortField(sortField?: string): { column: string; ascending: boolean } {
  if (!sortField || typeof sortField !== 'string') {
    return { column: 'created_at', ascending: false };
  }
  const ascending = !sortField.startsWith('-');
  let column = sortField.replace(/^-/, '');
  if (column === 'created_date') column = 'created_at';
  if (column === 'updated_date') column = 'updated_at';
  return { column, ascending };
}

const DATE_ONLY_COLS = new Set([
  'shift_date',
  'production_date',
  'expiry_date',
  'due_date',
  'check_date',
  'waste_date',
  'rework_date',
  'movement_date',
  'date_received',
  'ot_date',
  'date',
  'effective_date',
  'needed_by_date',
  'arrival_date',
  'exp_date',
  'order_date',
  'expected_delivery',
  'scheduled_date',
]);

const TIME_ONLY_COLS = new Set([
  'start_time',
  'end_time',
  'scheduled_time',
  'check_time',
]);

function normalizeRow(row: Record<string, any> | null): any {
  if (!row) return row;
  const out: Record<string, any> = {
    ...row,
    created_date: row.created_date ?? row.created_at,
    updated_date: row.updated_date ?? row.updated_at,
  };
  if (out.name !== undefined && out.full_name === undefined) {
    out.full_name = out.name;
  }
  if (out.description !== undefined && out.name === undefined) {
    out.name = out.description;
  }
  for (const col of DATE_ONLY_COLS) {
    if (typeof out[col] === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(out[col])) {
      out[col] = out[col].slice(0, 10);
    }
  }
  for (const col of TIME_ONLY_COLS) {
    if (typeof out[col] === 'string' && /^\d{4}-\d{2}-\d{2}T(\d{2}:\d{2})/.test(out[col])) {
      const d = new Date(out[col]);
      if (!Number.isNaN(d.getTime()) && (out[col].endsWith('Z') || /[+-]\d{2}:?\d{2}$/.test(out[col]))) {
        const hh = String(d.getHours()).padStart(2, '0');
        const mm = String(d.getMinutes()).padStart(2, '0');
        out[col] = `${hh}:${mm}`;
      } else {
        const m = out[col].match(/T(\d{2}:\d{2})/);
        if (m) out[col] = m[1];
      }
    }
  }
  return out;
}

// Date / timestamp columns reject "" in Postgres, so blank form values become NULL.
const DATE_KEY = /(_date|_at|_datetime|_time|_start|_end|^date$)$/;

function extractMissingColumn(message?: string): string | null {
  if (!message) return null;
  const pgrst = message.match(/Could not find the '([^']+)' column/);
  if (pgrst?.[1]) return pgrst[1];
  const pg = message.match(/column "([^"]+)" of relation "[^"]+" does not exist/i);
  if (pg?.[1]) return pg[1];
  return null;
}

const TABLES_WITH_FULL_NAME = new Set(['profiles', 'registration_requests']);
const TABLES_WITH_NAME = new Set(['ecom_packers', 'machines', 'rack_lines', 'staging_areas', 'stock_takes', 'suppliers', 'users']);

function localTodayIso(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function stripVirtualFields(data: Record<string, any>, table?: string): Record<string, any> {
  const clean: Record<string, any> = { ...data };
  delete clean.created_date;
  delete clean.updated_date;
  if (!table || !TABLES_WITH_FULL_NAME.has(table)) {
    delete clean.full_name;
  }
  if (table && !TABLES_WITH_NAME.has(table)) {
    delete clean.name;
  }
  for (const key of Object.keys(clean)) {
    if (clean[key] === undefined) delete clean[key];
    else if (clean[key] === '' && DATE_KEY.test(key)) clean[key] = null;
  }
  return clean;
}

function coerceTimeColumnsToIso(payload: Record<string, any>): Record<string, any> {
  const next = { ...payload };
  const baseDate =
    (typeof next.shift_date === 'string' && next.shift_date.slice(0, 10)) ||
    (typeof next.check_date === 'string' && next.check_date.slice(0, 10)) ||
    (typeof next.ot_date === 'string' && next.ot_date.slice(0, 10)) ||
    localTodayIso();
  const [y, mo, da] = baseDate.split('-').map(Number);
  for (const col of TIME_ONLY_COLS) {
    if (typeof next[col] === 'string' && /^\d{1,2}:\d{2}(:\d{2})?$/.test(next[col].trim())) {
      const [hh, mm] = next[col].trim().split(':').map(Number);
      const localDt = new Date(y || 2026, (mo || 1) - 1, da || 1, hh || 0, mm || 0, 0, 0);
      next[col] = Number.isNaN(localDt.getTime()) ? `${baseDate}T00:00:00Z` : localDt.toISOString();
    }
  }
  return next;
}

const colName = (key: string) =>
  key === 'created_date' ? 'created_at' : key === 'updated_date' ? 'updated_at' : key;

// PostgREST filter values inside .or() / .in.(): quote strings with backslash/quote escaping
// so literals containing commas, parens, or asterisks remain intact inside quotes.
const quoteOrVal = (v: any) =>
  typeof v === 'string'
    ? `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
    : String(v);
const orSafe = (v: any) =>
  typeof v === 'string' && /[,()*\\\s"]/.test(v) ? quoteOrVal(v) : String(v);

function regexToLike(pattern: string): string {
  const anchoredStart = pattern.startsWith('^');
  const anchoredEnd = pattern.endsWith('$');
  const body = pattern
    .replace(/^\^/, '')
    .replace(/\$$/, '')
    .replace(/[%_]/g, (m) => `\\${m}`)
    .replace(/\.\*/g, '%')
    .replace(/\.\+/g, '_%');
  return `${anchoredStart ? '' : '%'}${body}${anchoredEnd ? '' : '%'}`.replace(/%{2,}/g, '%');
}

function applyOperators(q: any, col: string, val: Record<string, any>) {
  let out = q;
  let matched = false;
  for (const [op, v] of Object.entries(val)) {
    switch (op) {
      case '$ne':
        matched = true;
        if (v === null || typeof v === 'boolean') {
          // PostgREST `.neq(col, true)` excludes rows where `col IS NULL`; `.not(col, 'is', bool)` preserves NULLs.
          out = out.not(col, 'is', v);
        } else {
          // Preserve NULL rows for string/number $ne filters (PostgREST `.neq` drops NULLs).
          const neVal = typeof v === 'string' ? quoteOrVal(v) : String(v);
          out = out.or(`${col}.is.null,${col}.neq.${neVal}`);
        }
        break;
      case '$eq':
        matched = true;
        out = v === null ? out.is(col, null) : out.eq(col, v);
        break;
      case '$in':
        matched = true;
        out = out.in(col, Array.isArray(v) ? v : [v]);
        break;
      case '$nin': {
        matched = true;
        const rawList = Array.isArray(v) ? v : [v];
        const excludesNull = rawList.some((item) => item === null);
        const list = rawList.filter((item) => item !== undefined && item !== null);
        if (list.length > 0) {
          const encoded = list
            .map((item) => (typeof item === 'string' ? quoteOrVal(item) : String(item)))
            .join(',');
          out = excludesNull
            ? out.not(col, 'is', null).not(col, 'in', `(${encoded})`)
            : out.or(`${col}.is.null,${col}.not.in.(${encoded})`);
        } else if (excludesNull) {
          out = out.not(col, 'is', null);
        }
        break;
      }
      case '$gt': {
        matched = true;
        const bound =
          DATE_ONLY_COLS.has(col) && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
            ? `${v}T23:59:59.999Z`
            : v;
        out = out.gt(col, bound);
        break;
      }
      case '$gte': {
        matched = true;
        const bound =
          DATE_ONLY_COLS.has(col) && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
            ? `${v}T00:00:00.000Z`
            : v;
        out = out.gte(col, bound);
        break;
      }
      case '$lt': {
        matched = true;
        const bound =
          DATE_ONLY_COLS.has(col) && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
            ? `${v}T00:00:00.000Z`
            : v;
        out = out.lt(col, bound);
        break;
      }
      case '$lte': {
        matched = true;
        const bound =
          DATE_ONLY_COLS.has(col) && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
            ? `${v}T23:59:59.999Z`
            : v;
        out = out.lte(col, bound);
        break;
      }
      case '$regex':
        matched = true;
        out = out.ilike(col, regexToLike(String(v)));
        break;
      case '$exists':
        matched = true;
        out = v ? out.not(col, 'is', null) : out.is(col, null);
        break;
      default:
        if (op.startsWith('$')) {
          throw new Error(`Unsupported query operator "${op}" on column "${col}"`);
        }
        break;
    }
  }
  return matched ? out : q.eq(col, val);
}

function dateBound(col: string, op: string, v: any): any {
  if (!DATE_ONLY_COLS.has(col) || typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  if (op === '$gt' || op === '$lte') return `${v}T23:59:59.999Z`;
  return `${v}T00:00:00.000Z`;
}

function applyQueryFilters(qb: any, query: Record<string, any> = {}) {
  let q = qb;
  for (const [key, val] of Object.entries(query || {})) {
    if (val === undefined) continue;
    if (key === '$or' && Array.isArray(val)) {
      const parts: string[] = [];
      for (const cond of val) {
        const subParts: string[] = [];
        for (const [k, v] of Object.entries(cond as Record<string, any>)) {
          const col = colName(k);
          if (v && typeof v === 'object' && '$regex' in v) subParts.push(`${col}.ilike.${orSafe(regexToLike(String(v.$regex)))}`);
          else if (v && typeof v === 'object' && '$ne' in v) {
            if (v.$ne === null) subParts.push(`${col}.not.is.null`);
            else if (typeof v.$ne === 'boolean') subParts.push(`${col}.not.is.${v.$ne}`);
            else {
              const neVal = typeof v.$ne === 'string' ? quoteOrVal(v.$ne) : orSafe(v.$ne);
              subParts.push(`or(${col}.is.null,${col}.neq.${neVal})`);
            }
          }
          else if (v && typeof v === 'object' && '$eq' in v) subParts.push(v.$eq === null ? `${col}.is.null` : `${col}.eq.${quoteOrVal(v.$eq)}`);
          else if (v && typeof v === 'object' && '$gt' in v) subParts.push(`${col}.gt.${orSafe(dateBound(col, '$gt', v.$gt))}`);
          else if (v && typeof v === 'object' && '$gte' in v) subParts.push(`${col}.gte.${orSafe(dateBound(col, '$gte', v.$gte))}`);
          else if (v && typeof v === 'object' && '$lt' in v) subParts.push(`${col}.lt.${orSafe(dateBound(col, '$lt', v.$lt))}`);
          else if (v && typeof v === 'object' && '$lte' in v) subParts.push(`${col}.lte.${orSafe(dateBound(col, '$lte', v.$lte))}`);
          else if (v && typeof v === 'object' && '$in' in v) {
            const arr = Array.isArray(v.$in) ? v.$in : [v.$in];
            if (arr.length > 0) {
              const list = arr.map((x: any) => (typeof x === 'string' ? quoteOrVal(x) : orSafe(x))).join(',');
              subParts.push(`${col}.in.(${list})`);
            } else {
              // Empty $in cannot match any row; emit an impossible PostgREST condition rather than `${col}.eq.[object Object]`.
              subParts.push('id.is.null');
            }
          } else if (v && typeof v === 'object' && '$nin' in v) {
            const rawList = Array.isArray(v.$nin) ? v.$nin : [v.$nin];
            const excludesNull = rawList.some((x: any) => x === null);
            const list = rawList.filter((x: any) => x !== undefined && x !== null);
            if (list.length > 0) {
              const encoded = list.map((x: any) => (typeof x === 'string' ? quoteOrVal(x) : orSafe(x))).join(',');
              subParts.push(excludesNull ? `and(${col}.not.is.null,${col}.not.in.(${encoded}))` : `or(${col}.is.null,${col}.not.in.(${encoded}))`);
            } else if (excludesNull) {
              subParts.push(`${col}.not.is.null`);
            }
          } else if (v && typeof v === 'object' && '$exists' in v) {
            subParts.push(v.$exists ? `${col}.not.is.null` : `${col}.is.null`);
          } else if (v === null) subParts.push(`${col}.is.null`);
          else if (DATE_ONLY_COLS.has(col) && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
            subParts.push(`and(${col}.gte.${v}T00:00:00.000Z,${col}.lte.${v}T23:59:59.999Z)`);
          } else subParts.push(`${col}.eq.${quoteOrVal(v)}`);
        }
        if (subParts.length === 1) parts.push(subParts[0]);
        else if (subParts.length > 1) parts.push(`and(${subParts.join(',')})`);
      }
      if (parts.length) q = q.or(parts.join(','));
      continue;
    }
    const col = colName(key);
    if (val === null) q = q.is(col, null);
    else if (typeof val === 'object' && !Array.isArray(val)) q = applyOperators(q, col, val);
    else if (DATE_ONLY_COLS.has(col) && typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val)) {
      q = q.gte(col, `${val}T00:00:00.000Z`).lte(col, `${val}T23:59:59.999Z`);
    } else q = q.eq(col, val);
  }
  return q;
}

// Pages were written against the Base44 SDK, which returns `{ items, next_cursor,
// has_more }` from filter(). Returning an array that also carries those fields keeps
// both `rows.map(...)` and `page.items` working.
function withPage<T>(rows: T[], extra: { next_cursor?: string | null; has_more?: boolean; error?: string } = {}) {
  return Object.assign(rows, {
    items: rows,
    total: rows.length,
    next_cursor: extra.next_cursor ?? null,
    has_more: !!extra.has_more,
    ...(extra.error ? { error: extra.error } : {}),
  });
}

interface QueryOptions {
  sort?: string;
  limit?: number;
  cursor?: string | number | null;
  distinct?: string;
  includeDeleted?: boolean;
  throwOnError?: boolean;
}

function parseOptions(sortOrOpts: any, limitArg: any, defaultSort: string): Required<Pick<QueryOptions, 'sort' | 'limit'>> & QueryOptions {
  if (sortOrOpts && typeof sortOrOpts === 'object') {
    const defaultLimit = sortOrOpts.distinct ? 5000 : 500;
    return {
      sort: sortOrOpts.sort || defaultSort,
      limit: Number(sortOrOpts.limit ?? limitArg ?? defaultLimit),
      cursor: sortOrOpts.cursor,
      distinct: sortOrOpts.distinct,
      includeDeleted: Boolean(sortOrOpts.includeDeleted),
      throwOnError: Boolean(sortOrOpts.throwOnError),
    };
  }
  return { sort: typeof sortOrOpts === 'string' ? sortOrOpts : defaultSort, limit: Number(limitArg ?? 500), includeDeleted: false, throwOnError: false };
}

export function createSupabaseEntity(entityName: string) {
  const table = resolveTable(entityName);

  const run = async (query: Record<string, any>, opts: QueryOptions & { sort: string; limit: number }, label: string) => {
    const { column, ascending } = mapSortField(opts.sort);
    const offset = Number(opts.cursor) > 0 ? Number(opts.cursor) : 0;
    const effectiveQuery =
      !opts.includeDeleted && !('deleted' in (query || {}))
        ? { ...(query || {}), deleted: { $ne: true } }
        : query || {};
    const targetLimit = opts.limit || 0;
    const PAGE_SIZE = 1000;

    const execRange = async (withOrder: boolean, from: number, to: number) => {
      let q = supabase.from(table).select('*');
      q = applyQueryFilters(q, effectiveQuery);
      if (withOrder) q = q.order(column, { ascending });
      q = q.range(from, to);
      return await q;
    };

    const wantsPaginationMeta = targetLimit > 0;

    const fetchAllPages = async (withOrder: boolean) => {
      const targetTotal = targetLimit > 0 ? (wantsPaginationMeta ? targetLimit + 1 : targetLimit) : PAGE_SIZE;
      const collected: any[] = [];
      let cursorOffset = offset;
      while (collected.length < targetTotal) {
        const remaining = targetTotal - collected.length;
        const batchSize = Math.min(PAGE_SIZE, remaining);
        const { data, error } = await execRange(withOrder, cursorOffset, cursorOffset + batchSize - 1);
        if (error) return { data: null, error };
        const pageRows = data || [];
        collected.push(...pageRows);
        if (pageRows.length < batchSize) break;
        cursorOffset += pageRows.length;
      }
      return { data: collected, error: null };
    };

    let useOrder = true;
    let { data, error } = await fetchAllPages(true);
    const missingOrderCol = error ? extractMissingColumn(error.message) : null;
    if (error && ((missingOrderCol && missingOrderCol === column) || (!missingOrderCol && /order/i.test(error.message || '')))) {
      useOrder = false;
      const retry = await fetchAllPages(false);
      data = retry.data;
      error = retry.error;
    }
    if (error) {
      console.error(`[Supabase:${table}] ${label} error (${useOrder ? 'ordered' : 'unordered'}):`, error.message);
      notifyReadError(table, label, error.message);
      if (opts.throwOnError) throw new Error(error.message);
      return withPage([] as any[], { error: error.message });
    }
    const all = (data || []).map(normalizeRow);
    const hasMore = wantsPaginationMeta ? (!!targetLimit && all.length > targetLimit) : false;
    const rows = hasMore ? all.slice(0, targetLimit) : all;
    return withPage(rows, { has_more: hasMore, next_cursor: hasMore ? String(offset + targetLimit) : null });
  };

  const entity = {
    async list(sortOrOpts: any = '-created_at', limit?: number) {
      const opts = parseOptions(sortOrOpts, limit, '-created_at');
      if (opts.distinct) {
        const col = colName(opts.distinct);
        const maxDistinctRows = opts.limit || 5000;
        const PAGE_SIZE = 1000;
        const fetchDistinctPages = async (filterDeleted: boolean) => {
          const collected: any[] = [];
          let cursorOffset = 0;
          while (collected.length < maxDistinctRows) {
            const batchSize = Math.min(PAGE_SIZE, maxDistinctRows - collected.length);
            let dq = supabase.from(table).select(col);
            if (filterDeleted) dq = dq.not('deleted', 'is', true);
            const { data: pageData, error: pageError } = await dq.range(
              cursorOffset,
              cursorOffset + batchSize - 1
            );
            if (pageError) return { data: null, error: pageError };
            const rows = pageData || [];
            collected.push(...rows);
            if (rows.length < batchSize) break;
            cursorOffset += rows.length;
          }
          return { data: collected, error: null };
        };
        let { data, error } = await fetchDistinctPages(!opts.includeDeleted);
        if (error && extractMissingColumn(error.message) === 'deleted') {
          const retry = await fetchDistinctPages(false);
          data = retry.data;
          error = retry.error;
        }
        if (error) {
          console.error(`[Supabase:${table}] distinct error:`, error.message);
          notifyReadError(table, 'distinct', error.message);
          if (opts.throwOnError) throw new Error(error.message);
          return withPage([] as any[], { error: error.message });
        }
        const values = [...new Set((data || []).map((r: any) => r[col]).filter((v: any) => v !== null && v !== ''))];
        return withPage(values as any[]);
      }
      return run({}, opts, 'list');
    },

    async filter(query: Record<string, any> = {}, sortOrOpts: any = '-created_at', limit?: number) {
      return run(query, parseOptions(sortOrOpts, limit, '-created_at'), 'filter');
    },

    async count(query: Record<string, any> = {}, opts: { throwOnError?: boolean } = {}) {
      let q = supabase.from(table).select('id', { count: 'exact', head: true });
      const effectiveQuery = !('deleted' in (query || {})) ? { ...(query || {}), deleted: { $ne: true } } : query || {};
      q = applyQueryFilters(q, effectiveQuery);
      const { count, error } = await q;
      if (error) {
        console.error(`[Supabase:${table}] count error:`, error.message);
        notifyReadError(table, 'count', error.message);
        if (opts.throwOnError) throw new Error(error.message);
        return 0;
      }
      return count || 0;
    },

    async get(id: string) {
      const { data, error } = await supabase.from(table).select('*').eq('id', id).maybeSingle();
      if (error) {
        console.error(`[Supabase:${table}] get error:`, error.message);
        notifyReadError(table, 'get', error.message);
        throw new Error(`[Supabase:${table}] get failed: ${error.message}`);
      }
      return normalizeRow(data);
    },

    async create(payload: Record<string, any>) {
      let clean = stripVirtualFields(payload, table);
      let coercedTime = false;
      for (let attempt = 0; attempt < 25; attempt++) {
        const { data, error } = await supabase.from(table).insert(clean).select().single();
        if (!error) return normalizeRow(data);
        const missingCol = extractMissingColumn(error.message);
        if (missingCol && missingCol in clean) {
          console.warn(`[Supabase:${table}] Dropping unknown column "${missingCol}" during write.`);
          const next = { ...clean };
          delete next[missingCol];
          clean = next;
          continue;
        }
        if (!coercedTime && /invalid input syntax for type timestamp/i.test(error.message || '')) {
          coercedTime = true;
          clean = coerceTimeColumnsToIso(clean);
          continue;
        }
        throw new Error(`[Supabase:${table}] create failed: ${error.message}`);
      }
      const { data, error } = await supabase.from(table).insert(clean).select().single();
      if (error) throw new Error(`[Supabase:${table}] create failed: ${error.message}`);
      return normalizeRow(data);
    },

    async update(id: string, payload: Record<string, any>) {
      let clean = stripVirtualFields({ ...payload, updated_at: new Date().toISOString() }, table);
      delete clean.id;
      let coercedTime = false;
      for (let attempt = 0; attempt < 25; attempt++) {
        const { data, error } = await supabase.from(table).update(clean).eq('id', id).select().single();
        if (!error) return normalizeRow(data);
        const missingCol = extractMissingColumn(error.message);
        if (missingCol && missingCol in clean) {
          console.warn(`[Supabase:${table}] Dropping unknown column "${missingCol}" during write.`);
          const next = { ...clean };
          delete next[missingCol];
          clean = next;
          continue;
        }
        if (!coercedTime && /invalid input syntax for type timestamp/i.test(error.message || '')) {
          coercedTime = true;
          clean = coerceTimeColumnsToIso(clean);
          continue;
        }
        throw new Error(`[Supabase:${table}] update failed: ${error.message}`);
      }
      const { data, error } = await supabase.from(table).update(clean).eq('id', id).select().single();
      if (error) throw new Error(`[Supabase:${table}] update failed: ${error.message}`);
      return normalizeRow(data);
    },

    async updateMany(query: Record<string, any> = {}, change: Record<string, any> = {}) {
      const inIds = Array.isArray(query?.id?.$in) && Object.keys(query).length === 1 ? query.id.$in : null;
      if (inIds && inIds.length > 150) {
        let totalUpdated = 0;
        for (let i = 0; i < inIds.length; i += 150) {
          const res = await entity.updateMany({ id: { $in: inIds.slice(i, i + 150) } }, change);
          totalUpdated += res.updated || 0;
        }
        return { updated: totalUpdated };
      }
      let values = stripVirtualFields({ ...(change.$set || change), updated_at: new Date().toISOString() }, table);
      delete values.id;
      let coercedTime = false;
      for (let attempt = 0; attempt < 25; attempt++) {
        let q = supabase.from(table).update(values);
        q = applyQueryFilters(q, query);
        const { data, error } = await q.select('id');
        if (!error) return { updated: data?.length || 0 };
        const missingCol = extractMissingColumn(error.message);
        if (missingCol && missingCol in values) {
          console.warn(`[Supabase:${table}] Dropping unknown column "${missingCol}" during updateMany.`);
          const next = { ...values };
          delete next[missingCol];
          values = next;
          continue;
        }
        if (!coercedTime && /invalid input syntax for type timestamp/i.test(error.message || '')) {
          coercedTime = true;
          values = coerceTimeColumnsToIso(values);
          continue;
        }
        throw new Error(`[Supabase:${table}] updateMany failed: ${error.message}`);
      }
      let q = supabase.from(table).update(values);
      q = applyQueryFilters(q, query);
      const { data, error } = await q.select('id');
      if (error) throw new Error(`[Supabase:${table}] updateMany failed: ${error.message}`);
      return { updated: data?.length || 0 };
    },

    async delete(id: string) {
      const { error } = await supabase.from(table).delete().eq('id', id);
      if (error) throw new Error(`[Supabase:${table}] delete failed: ${error.message}`);
      return true;
    },

    async deleteMany(query: Record<string, any> = {}) {
      const inIds = Array.isArray(query?.id?.$in) && Object.keys(query).length === 1 ? query.id.$in : null;
      if (inIds && inIds.length > 150) {
        let totalDeleted = 0;
        for (let i = 0; i < inIds.length; i += 150) {
          const res = await entity.deleteMany({ id: { $in: inIds.slice(i, i + 150) } });
          totalDeleted += res.deleted || 0;
        }
        return { deleted: totalDeleted };
      }
      let q = supabase.from(table).delete();
      q = applyQueryFilters(q, query);
      const { data, error } = await q.select('id');
      if (error) throw new Error(`[Supabase:${table}] deleteMany failed: ${error.message}`);
      return { deleted: data?.length || 0 };
    },

    async bulkCreate(records: Record<string, any>[] = []) {
      if (!records.length) return [];
      let clean = records.map((rec) => stripVirtualFields(rec, table));
      let coercedTime = false;
      for (let attempt = 0; attempt < 25; attempt++) {
        const { data, error } = await supabase.from(table).insert(clean).select();
        if (!error) return (data || []).map(normalizeRow);
        const missingCol = extractMissingColumn(error.message);
        if (missingCol && clean.some((r) => missingCol in r)) {
          console.warn(`[Supabase:${table}] Dropping unknown column "${missingCol}" during bulkCreate.`);
          clean = clean.map((r) => {
            const next = { ...r };
            delete next[missingCol];
            return next;
          });
          continue;
        }
        if (!coercedTime && /invalid input syntax for type timestamp/i.test(error.message || '')) {
          coercedTime = true;
          clean = clean.map(coerceTimeColumnsToIso);
          continue;
        }
        throw new Error(`[Supabase:${table}] bulkCreate failed: ${error.message}`);
      }
      const { data, error } = await supabase.from(table).insert(clean).select();
      if (error) throw new Error(`[Supabase:${table}] bulkCreate failed: ${error.message}`);
      return (data || []).map(normalizeRow);
    },

    async bulkUpdate(records: Record<string, any>[] = []) {
      const valid = records.filter((rec) => rec?.id);
      const results: any[] = [];
      const BATCH_SIZE = 8;
      for (let i = 0; i < valid.length; i += BATCH_SIZE) {
        const chunk = valid.slice(i, i + BATCH_SIZE);
        const batchRes = await Promise.all(chunk.map((rec) => entity.update(rec.id, rec)));
        results.push(...batchRes);
      }
      return results;
    },

    subscribe(callback: (payload: any) => void, debounceMs = 200) {
      if (typeof callback !== 'function') return () => {};
      let timer: ReturnType<typeof setTimeout> | null = null;
      const pendingByKey = new Map<string, any>();
      let disposed = false;
      const unsubShared = subscribeSharedTable(table, (payload) => {
        if (disposed) return;
        if (debounceMs <= 0) {
          callback(payload);
          return;
        }
        // Coalesce bursts per config key / record id so distinct keys never overwrite each other.
        const coalesceKey = String(
          payload?.new?.key ?? payload?.old?.key ?? payload?.new?.id ?? payload?.old?.id ?? '__default'
        );
        pendingByKey.set(coalesceKey, payload);
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          timer = null;
          if (disposed) return;
          const queued = Array.from(pendingByKey.values());
          pendingByKey.clear();
          for (const item of queued) {
            if (!disposed) callback(item);
          }
        }, debounceMs);
      });

      return () => {
        disposed = true;
        pendingByKey.clear();
        if (timer) clearTimeout(timer);
        unsubShared();
      };
    },
  };

  return entity;
}
