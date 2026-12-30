import { toast } from 'sonner';
import { supabase } from '@/api/supabaseClient';
import { Product, ProductInput, ProductSettings, Machine, PackagingItem } from '@/types/product';

const productReadToastTimestamps = new Map<string, number>();
function notifyProductReadError(label: string, message?: string) {
  const now = Date.now();
  if (now - (productReadToastTimestamps.get(label) || 0) < 10_000) return;
  productReadToastTimestamps.set(label, now);
  toast.error(`Failed to load ${label}: ${message || 'Database error'}`);
}

export const num = (v: any): number => (Number.isFinite(Number(v)) ? Number(v) : 0);
export const round1 = (v: any): number => Math.round(num(v) * 10) / 10;
export const cleanText = (v: any): string => (v ?? '').toString().trim();
export const upper = (v: any): string => cleanText(v).toUpperCase();

// Barcodes lose leading asterisk and are stored as clean string; "-" / "NA" become empty
export const cleanBarcode = (val: string): string => {
  const s = cleanText(val).replace(/^\*+/, '').trim();
  if (!s || /^[-–—]+$/.test(s) || /^(N\/?A|NONE)$/i.test(s)) return '';
  return s;
};
export const barcodeKey = (val: string): string => cleanBarcode(val).replace(/^0/, '');

const foldDisplayNameIntoCustomFields = (payload: Record<string, any>): Record<string, any> => {
  const displayName = cleanText(payload.display_name);
  const next = { ...payload };
  delete next.display_name;
  if (displayName) {
    const existing = Array.isArray(next.custom_fields) ? next.custom_fields : [];
    const withoutOld = existing.filter((f: any) => cleanText(f?.label).toLowerCase() !== 'product name');
    next.custom_fields = [...withoutOld, { label: 'Product Name', value: displayName }];
  }
  return next;
};

/** Extract unknown column name from either PostgREST schema-cache or Postgres error messages. */
const extractMissingColumn = (error: any): string | null => {
  const msg = String(error?.message || '');
  const postgrest = msg.match(/Could not find the '([^']+)' column/);
  if (postgrest) return postgrest[1];
  const postgres = msg.match(/column "([^"]+)" of relation/);
  if (postgres) return postgres[1];
  return null;
};

const dropMissingColumnRow = (row: Record<string, any>, missingCol: string): Record<string, any> => {
  if (missingCol === 'display_name') return foldDisplayNameIntoCustomFields(row);
  const next = { ...row };
  delete next[missingCol];
  return next;
};

// Calculate derived fields according to factory datasheet logic
export const calculateProductDerivedFields = (p: Partial<ProductInput>) => {
  const cartonSize = num(p.carton_size);
  const netWeightKg = num(p.net_weight_kg);
  const batchOutputKg = num(p.batch_output_kg);
  const shelfLifeMonths = num(p.shelf_life_months);
  const cookingTimeHr = num(p.cooking_time_hr);

  const netFillingKg = Math.round(cartonSize * netWeightKg * 1000) / 1000;
  const cartonsPerBatch = netFillingKg > 0 ? round1(batchOutputKg / netFillingKg) : 0;

  return {
    net_filling_kg: netFillingKg,
    cartons_per_batch: cartonsPerBatch,
    standard_batch_cartons: Math.round(cartonsPerBatch),
    target_net_weight_g: Math.round(netWeightKg * 1000 * 1000) / 1000,
    shelf_life_days: shelfLifeMonths ? shelfLifeMonths * 30 : 0,
    cooking_time_min: Math.round(cookingTimeHr * 60),
  };
};

const normalizeProductRow = (row: any): Product => {
  if (!row) return row;
  const fromCustom = Array.isArray(row.custom_fields)
    ? row.custom_fields.find((f: any) => cleanText(f?.label).toLowerCase() === 'product name')?.value
    : '';
  return {
    ...row,
    display_name: cleanText(row.display_name) || cleanText(fromCustom) || '',
    deleted_at: row.deleted_at ?? row.deleted_date ?? null,
    deleted_date: row.deleted_date ?? row.deleted_at ?? null,
  } as Product;
};

const sanitizeProductWrite = (raw: Record<string, any>, isInsert = false): Record<string, any> => {
  const clean: Record<string, any> = { ...raw };
  delete clean.created_date;
  delete clean.updated_date;
  delete clean.deleted_at;
  if (isInsert && !clean.id) {
    delete clean.id;
  }
  for (const k of Object.keys(clean)) {
    if (clean[k] === undefined) delete clean[k];
  }
  return clean;
};

let inFlightActiveProducts: Promise<Product[]> | null = null;
let cachedActiveProducts: Product[] | null = null;
let cachedActiveProductsAt = 0;
const ACTIVE_PRODUCTS_CACHE_TTL_MS = 5000;
let inFlightMachines: Promise<Machine[]> | null = null;

function invalidateActiveProductsCache() {
  cachedActiveProducts = null;
  cachedActiveProductsAt = 0;
  inFlightActiveProducts = null;
}

async function fetchAllProductPages<T = any>(buildQuery: () => any): Promise<T[]> {
  const PAGE = 1000;
  const rows: T[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await buildQuery().range(offset, offset + PAGE - 1);
    if (error) throw error;
    const pageRows = (data || []) as T[];
    rows.push(...pageRows);
    if (pageRows.length < PAGE) break;
  }
  return rows;
}

export const productService = {
  // Fetch active products (coalesces concurrent in-flight requests, 5s cache, paginates past 1000 rows)
  async getActiveProducts(force = false): Promise<Product[]> {
    if (!force && cachedActiveProducts && Date.now() - cachedActiveProductsAt < ACTIVE_PRODUCTS_CACHE_TTL_MS) {
      return cachedActiveProducts;
    }
    if (inFlightActiveProducts) return inFlightActiveProducts;
    inFlightActiveProducts = (async () => {
      try {
        const PAGE = 1000;
        const all: any[] = [];
        for (let offset = 0; ; offset += PAGE) {
          const { data, error } = await supabase
            .from('products')
            .select('*')
            .neq('deleted', true)
            .order('product_code', { ascending: true })
            .range(offset, offset + PAGE - 1);

          if (error) {
            console.warn('Error fetching active products:', error.message);
            notifyProductReadError('products', error.message);
            return cachedActiveProducts || [];
          }
          const rows = data || [];
          all.push(...rows);
          if (rows.length < PAGE) break;
        }
        const normalized = all.map(normalizeProductRow);
        cachedActiveProducts = normalized;
        cachedActiveProductsAt = Date.now();
        return normalized;
      } catch (err: any) {
        console.warn('Network error loading active products:', err?.message || err);
        notifyProductReadError('products', err?.message);
        return [];
      } finally {
        inFlightActiveProducts = null;
      }
    })();
    return inFlightActiveProducts;
  },

  // Fetch all products (including deleted, paginates past 1000 rows)
  async getAllProducts(): Promise<Product[]> {
    try {
      const PAGE = 1000;
      const all: any[] = [];
      for (let offset = 0; ; offset += PAGE) {
        const { data, error } = await supabase
          .from('products')
          .select('*')
          .order('product_code', { ascending: true })
          .range(offset, offset + PAGE - 1);

        if (error) {
          console.warn('Error fetching all products:', error.message);
          notifyProductReadError('products', error.message);
          throw new Error(error.message);
        }
        const rows = data || [];
        all.push(...rows);
        if (rows.length < PAGE) break;
      }
      return all.map(normalizeProductRow);
    } catch (err: any) {
      console.warn('Network error loading products:', err?.message || err);
      notifyProductReadError('products', err?.message);
      throw err instanceof Error ? err : new Error(String(err || 'Failed to load products'));
    }
  },

  // Fetch a single product by ID
  async getProductById(id: string): Promise<Product | null> {
    const { data, error } = await supabase
      .from('products')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error) {
      console.error('Error fetching product by ID:', error);
      notifyProductReadError('product', error.message);
      return null;
    }
    return data ? normalizeProductRow(data) : null;
  },

  // Check if item code clashes with existing records (paginated past PostgREST 1000-row cap)
  // Duplicate SKU/carton barcodes across different item codes are allowed.
  async validateProductUnique(
    productCode: string,
    _barcodes: string[] = [],
    excludeId?: string
  ): Promise<{ valid: boolean; message?: string }> {
    const cleanCode = cleanText(productCode);
    if (!cleanCode) return { valid: true };
    const escapedCode = cleanCode.replace(/[\\%_]/g, (m) => `\\${m}`);
    const { data, error } = await supabase
      .from('products')
      .select('id, product_code, product_name')
      .neq('deleted', true)
      .ilike('product_code', escapedCode)
      .limit(10);

    if (error) {
      throw new Error(error.message || 'Failed to validate item code uniqueness.');
    }

    const codeClash = (data || []).find(
      (p) => p.id !== excludeId && upper(p.product_code) === upper(cleanCode)
    );
    if (codeClash) {
      return {
        valid: false,
        message: `Item Code "${productCode}" is already in use by ${codeClash.product_name}.`,
      };
    }

    return { valid: true };
  },

  // Insert a new product
  async createProduct(input: ProductInput): Promise<Product> {
    const derived = calculateProductDerivedFields(input);
    let payload = sanitizeProductWrite({
      ...input,
      ...derived,
      product_code: upper(input.product_code),
      product_name: cleanText(input.product_name),
      barcode: input.barcode ? cleanBarcode(input.barcode) : '',
      carton_barcode: input.carton_barcode ? cleanBarcode(input.carton_barcode) : '',
      customer: upper(input.customer) || 'GENERAL',
      status: input.status || 'Active',
      active: (input.status || 'Active') === 'Active',
      deleted: false,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }, true);

    let insertedData: any = null;
    let lastError: any = null;
    for (let attempt = 0; attempt < 15; attempt++) {
      const { data, error } = await supabase
        .from('products')
        .insert(payload)
        .select()
        .single();
      if (!error) {
        insertedData = data;
        lastError = null;
        break;
      }
      lastError = error;
      const missingCol = extractMissingColumn(error);
      if (missingCol && missingCol in payload) {
        console.warn(`[productService] Dropping unknown column "${missingCol}" during create.`);
        payload = dropMissingColumnRow(payload, missingCol);
        continue;
      }
      break;
    }

    if (lastError) {
      console.error('Error inserting product:', lastError);
      throw new Error(lastError.message || 'Failed to create product.');
    }

    if (payload.default_machine) {
      this.ensureMachine(payload.default_machine).catch(() => {});
    }
    if (payload.brand || payload.customer) {
      this.ensureMasterLists({
        brands: payload.brand ? [payload.brand] : [],
        customers: payload.customer ? [payload.customer] : [],
      }).catch(() => {});
    }

    invalidateActiveProductsCache();
    return normalizeProductRow(insertedData);
  },

  // Update an existing product
  async updateProduct(id: string, input: Partial<ProductInput>): Promise<Product> {
    const DERIVED_TRIGGERS = [
      'carton_size',
      'net_weight_kg',
      'batch_output_kg',
      'shelf_life_months',
      'cooking_time_hr',
    ];
    const touchesDerived = DERIVED_TRIGGERS.some((k) => k in input);
    let derived: Record<string, any> = {};
    if (touchesDerived) {
      const { data: existingRow, error: fetchErr } = await supabase.from('products').select('*').eq('id', id).maybeSingle();
      if (fetchErr) {
        console.warn('[productService] Could not fetch existing product before derived calculation:', fetchErr.message);
      }
      derived = calculateProductDerivedFields({ ...(existingRow || {}), ...input });
    }
    let payload: any = sanitizeProductWrite({
      ...input,
      ...derived,
      updated_at: new Date().toISOString(),
    }, false);
    delete payload.id;
    if (input.product_code) payload.product_code = upper(input.product_code);
    if (input.product_name) payload.product_name = cleanText(input.product_name);
    if (input.barcode !== undefined) payload.barcode = cleanBarcode(input.barcode);
    if (input.carton_barcode !== undefined) payload.carton_barcode = cleanBarcode(input.carton_barcode);
    if (input.customer !== undefined) payload.customer = upper(input.customer) || 'GENERAL';
    if (input.status !== undefined) {
      payload.status = input.status;
      payload.active = input.status === 'Active';
    }

    let updatedData: any = null;
    let lastError: any = null;
    for (let attempt = 0; attempt < 15; attempt++) {
      const { data, error } = await supabase
        .from('products')
        .update(payload)
        .eq('id', id)
        .select()
        .single();
      if (!error) {
        updatedData = data;
        lastError = null;
        break;
      }
      lastError = error;
      const missingCol = extractMissingColumn(error);
      if (missingCol && missingCol in payload) {
        console.warn(`[productService] Dropping unknown column "${missingCol}" during update.`);
        payload = dropMissingColumnRow(payload, missingCol);
        continue;
      }
      break;
    }

    if (lastError) {
      console.error('Error updating product:', lastError);
      throw new Error(lastError.message || 'Failed to update product.');
    }

    if (payload.default_machine) {
      this.ensureMachine(payload.default_machine).catch(() => {});
    }
    if (payload.brand || payload.customer) {
      this.ensureMasterLists({
        brands: payload.brand ? [payload.brand] : [],
        customers: payload.customer ? [payload.customer] : [],
      }).catch(() => {});
    }

    invalidateActiveProductsCache();
    return normalizeProductRow(updatedData);
  },

  // Soft delete product
  async softDeleteProduct(id: string, deletedBy: string): Promise<void> {
    const now = new Date().toISOString();
    let payload: Record<string, any> = {
      deleted: true,
      active: false,
      deleted_date: now,
      deleted_by: deletedBy,
      updated_at: now,
    };
    for (let attempt = 0; attempt < 5; attempt++) {
      const { error } = await supabase.from('products').update(payload).eq('id', id);
      if (!error) {
        invalidateActiveProductsCache();
        return;
      }
      const missingCol = extractMissingColumn(error);
      if (missingCol && missingCol in payload) {
        payload = dropMissingColumnRow(payload, missingCol);
        continue;
      }
      console.error('Error deleting product:', error);
      throw new Error(error.message || 'Failed to delete product.');
    }
  },

  // Restore soft-deleted product
  async restoreProduct(id: string): Promise<void> {
    let payload: Record<string, any> = {
      deleted: false,
      active: true,
      status: 'Active',
      deleted_date: null,
      deleted_by: null,
      updated_at: new Date().toISOString(),
    };
    for (let attempt = 0; attempt < 5; attempt++) {
      const { error } = await supabase.from('products').update(payload).eq('id', id);
      if (!error) {
        invalidateActiveProductsCache();
        return;
      }
      const missingCol = extractMissingColumn(error);
      if (missingCol && missingCol in payload) {
        payload = dropMissingColumnRow(payload, missingCol);
        continue;
      }
      console.error('Error restoring product:', error);
      throw new Error(error.message || 'Failed to restore product.');
    }
  },

  // Permanent hard delete
  async deleteProduct(id: string): Promise<void> {
    const { error } = await supabase
      .from('products')
      .delete()
      .eq('id', id);

    if (error) {
      console.error('Error permanently deleting product:', error);
      throw new Error(error.message || 'Failed to delete product.');
    }
    invalidateActiveProductsCache();
  },

  // Bulk upsert products (used by Excel / CSV import)
  // Does not rely on a Postgres UNIQUE constraint on product_code: resolves existing
  // rows by product_code and updates by primary key `id` or inserts new rows.
  async bulkUpsertProducts(products: ProductInput[]): Promise<{ count: number }> {
    const byCodeInput = new Map<string, ProductInput>();
    for (const p of products) {
      const code = upper(p.product_code);
      if (!code) continue;
      byCodeInput.set(code, p);
    }
    const dedupedInputs = Array.from(byCodeInput.values());
    if (dedupedInputs.length === 0) return { count: 0 };

    let existingRows: any[];
    try {
      existingRows = await fetchAllProductPages(() =>
        supabase
          .from('products')
          .select('id, product_code')
          .order('id', { ascending: true })
      );
    } catch (fetchErr: any) {
      console.error('Error reading existing products for bulk upsert:', fetchErr);
      throw new Error(fetchErr?.message || 'Failed to read existing products.');
    }

    const existingIdByCode = new Map<string, string>();
    for (const r of existingRows || []) {
      if (r.product_code && r.id) {
        existingIdByCode.set(upper(r.product_code), r.id);
      }
    }

    const toInsert: Record<string, any>[] = [];
    const toUpdate: Record<string, any>[] = [];
    const now = new Date().toISOString();

    for (const p of dedupedInputs) {
      const code = upper(p.product_code);
      const derived = calculateProductDerivedFields(p);
      const existingId = p.id || existingIdByCode.get(code);
      const base = sanitizeProductWrite({
        ...p,
        ...derived,
        product_code: code,
        product_name: cleanText(p.product_name),
        barcode: p.barcode ? cleanBarcode(p.barcode) : '',
        carton_barcode: p.carton_barcode ? cleanBarcode(p.carton_barcode) : '',
        customer: upper(p.customer) || 'GENERAL',
        status: p.status || 'Active',
        active: (p.status || 'Active') === 'Active',
        deleted: false,
        deleted_date: null,
        deleted_by: null,
        updated_at: now,
      }, !existingId);

      if (existingId) {
        toUpdate.push({ ...base, id: existingId });
      } else {
        delete base.id;
        toInsert.push({ ...base, created_at: now });
      }
    }

    let totalSaved = 0;

    const CHUNK = 200;
    if (toInsert.length > 0) {
      for (let i = 0; i < toInsert.length; i += CHUNK) {
        let rows = toInsert.slice(i, i + CHUNK);
        let insData: any = null;
        let insErr: any = null;
        for (let attempt = 0; attempt < 15; attempt++) {
          const res = await supabase.from('products').insert(rows).select('id');
          if (!res.error) {
            insData = res.data;
            insErr = null;
            break;
          }
          insErr = res.error;
          const missingCol = extractMissingColumn(res.error);
          if (missingCol && rows.some((r) => missingCol in r)) {
            console.warn(`[productService] Dropping unknown column "${missingCol}" during bulk insert.`);
            rows = rows.map((r) => dropMissingColumnRow(r, missingCol));
            continue;
          }
          break;
        }
        if (insErr) {
          console.error('Error inserting new products in bulk:', insErr);
          throw new Error(insErr.message);
        }
        totalSaved += insData?.length || rows.length;
      }
    }

    if (toUpdate.length > 0) {
      for (let i = 0; i < toUpdate.length; i += CHUNK) {
        let rows = toUpdate.slice(i, i + CHUNK);
        let updData: any = null;
        let updErr: any = null;
        for (let attempt = 0; attempt < 15; attempt++) {
          const res = await supabase.from('products').upsert(rows, { onConflict: 'id' }).select('id');
          if (!res.error) {
            updData = res.data;
            updErr = null;
            break;
          }
          updErr = res.error;
          const missingCol = extractMissingColumn(res.error);
          if (missingCol && rows.some((r) => missingCol in r)) {
            console.warn(`[productService] Dropping unknown column "${missingCol}" during bulk upsert.`);
            rows = rows.map((r) => dropMissingColumnRow(r, missingCol));
            continue;
          }
          break;
        }
        if (updErr) {
          console.error('Error updating existing products in bulk:', updErr);
          throw new Error(updErr.message);
        }
        totalSaved += updData?.length || rows.length;
      }
    }

    const uniqueMachines = [...new Set(dedupedInputs.map((p) => p.default_machine).filter(Boolean))] as string[];
    uniqueMachines.forEach((m) => this.ensureMachine(m).catch(() => {}));

    const uniqueBrands = [...new Set(dedupedInputs.map((p) => p.brand).filter(Boolean))] as string[];
    const uniqueCustomers = [...new Set(dedupedInputs.map((p) => p.customer).filter(Boolean))] as string[];
    if (uniqueBrands.length > 0 || uniqueCustomers.length > 0) {
      this.ensureMasterLists({ brands: uniqueBrands, customers: uniqueCustomers }).catch(() => {});
    }

    invalidateActiveProductsCache();
    return { count: totalSaved };
  },

  // Product Settings (Brands, Channels, Import Mappings)
  async getProductSettings(opts: { throwOnError?: boolean } = {}): Promise<ProductSettings> {
    const { data, error } = await supabase
      .from('product_settings')
      .select('*')
      .eq('key', 'product_master')
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      console.warn('Error fetching product settings:', error.message);
      if (opts.throwOnError) {
        throw new Error(`Failed to load product settings before saving: ${error.message}`);
      }
    }

    if (!data) {
      return {
        key: 'product_master',
        brands: [],
        channels: [],
        mapping: null,
        mapping_signature: '',
      };
    }

    let parsedMapping: Record<string, string> | null = null;
    if (data.mapping && typeof data.mapping === 'object') {
      parsedMapping = data.mapping;
    } else if (typeof data.mapping === 'string' && data.mapping.trim()) {
      try {
        parsedMapping = JSON.parse(data.mapping);
      } catch {
        parsedMapping = null;
      }
    }

    const normList = (list: any[]) =>
      (Array.isArray(list) ? list : [])
        .map((item) => {
          if (typeof item === 'string') return { name: item, status: 'Active', active: true };
          if (!item?.name) return null;
          const isActive = item.status ? item.status !== 'Inactive' : item.active !== false;
          return {
            ...item,
            name: String(item.name).trim(),
            status: isActive ? 'Active' : 'Inactive',
            active: isActive,
          };
        })
        .filter(Boolean);

    return {
      id: data.id,
      key: 'product_master',
      brands: normList(data.brands) as any,
      channels: normList(data.channels) as any,
      mapping: parsedMapping,
      mapping_signature: data.mapping_signature || '',
      updated_at: data.updated_at,
      updated_by: data.updated_by,
    };
  },

  async saveProductSettings(settings: Partial<ProductSettings>): Promise<void> {
    const current = await this.getProductSettings({ throwOnError: true });
    const mappingValue =
      settings.mapping !== undefined ? settings.mapping : current.mapping;
    const payload = {
      key: 'product_master',
      brands: settings.brands !== undefined ? settings.brands : current.brands || [],
      channels: settings.channels !== undefined ? settings.channels : current.channels || [],
      mapping:
        mappingValue && typeof mappingValue === 'object'
          ? JSON.stringify(mappingValue)
          : mappingValue || null,
      mapping_signature:
        settings.mapping_signature !== undefined
          ? settings.mapping_signature
          : current.mapping_signature || '',
      updated_at: new Date().toISOString(),
      updated_by: settings.updated_by ?? current.updated_by ?? '',
    };

    if (current.id) {
      const { error } = await supabase
        .from('product_settings')
        .update(payload)
        .eq('id', current.id);
      if (error) {
        console.error('Error updating product settings:', error);
        throw new Error(error.message);
      }
    } else {
      const { error } = await supabase.from('product_settings').insert(payload);
      if (error) {
        console.error('Error inserting product settings:', error);
        throw new Error(error.message);
      }
    }
  },

  // Supporting entities: Machines
  async getMachines(): Promise<Machine[]> {
    if (inFlightMachines) return inFlightMachines;
    inFlightMachines = (async () => {
      try {
        const { data, error } = await supabase
          .from('machines')
          .select('*')
          .neq('deleted', true)
          .order('name', { ascending: true });

        if (error) {
          console.warn('Could not load machines from Supabase:', error.message);
          notifyProductReadError('machines', error.message);
          return [];
        }
        return (data || []) as Machine[];
      } catch (err: any) {
        console.warn('Network error loading machines:', err?.message || err);
        notifyProductReadError('machines', err?.message);
        return [];
      } finally {
        inFlightMachines = null;
      }
    })();
    return inFlightMachines;
  },

  async createMachine(payload: Partial<Machine>): Promise<Machine> {
    let prepared = sanitizeProductWrite({
      ...payload,
      status: payload.status || 'Active',
      deleted: false,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }, true);
    let lastError: any = null;
    for (let attempt = 0; attempt < 8; attempt++) {
      const { data, error } = await supabase
        .from('machines')
        .insert(prepared)
        .select()
        .single();
      if (!error) return data as Machine;
      lastError = error;
      const missingCol = extractMissingColumn(error);
      if (missingCol && missingCol in prepared) {
        prepared = dropMissingColumnRow(prepared, missingCol);
        continue;
      }
      break;
    }
    console.error('Error creating machine in Supabase:', lastError);
    throw new Error(lastError?.message || 'Failed to create machine.');
  },

  async updateMachine(id: string, payload: Partial<Machine>): Promise<Machine> {
    let prepared = sanitizeProductWrite({
      ...payload,
      updated_at: new Date().toISOString(),
    }, false);
    delete prepared.id;
    let lastError: any = null;
    for (let attempt = 0; attempt < 8; attempt++) {
      const { data, error } = await supabase
        .from('machines')
        .update(prepared)
        .eq('id', id)
        .select()
        .single();
      if (!error) return data as Machine;
      lastError = error;
      const missingCol = extractMissingColumn(error);
      if (missingCol && missingCol in prepared) {
        prepared = dropMissingColumnRow(prepared, missingCol);
        continue;
      }
      break;
    }
    console.error('Error updating machine in Supabase:', lastError);
    throw new Error(lastError?.message || 'Failed to update machine.');
  },

  async deleteMachine(id: string): Promise<void> {
    const { error } = await supabase
      .from('machines')
      .delete()
      .eq('id', id);

    if (error) {
      console.error('Error deleting machine in Supabase:', error);
      throw new Error(error.message || 'Failed to delete machine.');
    }
  },

  // Supporting entities: Packaging Items
  async getPackagingItems(): Promise<PackagingItem[]> {
    try {
      const { data, error } = await supabase
        .from('packaging_items')
        .select('*')
        .neq('deleted', true)
        .eq('active', true)
        .order('item_code', { ascending: true });

      if (error) {
        console.warn('Could not load packaging items from Supabase:', error.message);
        notifyProductReadError('packaging items', error.message);
        return [];
      }
      return (data || []).map((row: any) => ({
        ...row,
        name: row.description || row.name || row.item_code || '',
        description: row.description || row.name || '',
        current_stock: num(row.quantity ?? row.current_stock),
        quantity: num(row.quantity ?? row.current_stock),
        safety_stock: num(row.min_level ?? row.safety_stock),
        min_level: num(row.min_level ?? row.safety_stock),
      })) as PackagingItem[];
    } catch (err: any) {
      console.warn('Network error loading packaging items:', err?.message || err);
      notifyProductReadError('packaging items', err?.message);
      return [];
    }
  },

  async createPackagingItem(payload: Partial<PackagingItem> & Record<string, any>): Promise<PackagingItem> {
    const prepared: Record<string, any> = {
      item_code: payload.item_code || '',
      description: payload.description || payload.name || payload.item_code || '',
      category: payload.category || 'Packaging Raw Material',
      unit: payload.unit || 'pcs',
      quantity: num(payload.quantity ?? payload.current_stock),
      min_level: num(payload.min_level ?? payload.safety_stock),
      default_rack: payload.default_rack || '',
      supplier: payload.supplier || '',
      active: payload.active ?? true,
      deleted: false,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    const { data, error } = await supabase
      .from('packaging_items')
      .insert(prepared)
      .select()
      .single();

    if (error) {
      console.error('Error creating packaging item in Supabase:', error);
      throw new Error(error.message || 'Failed to create packaging item.');
    }
    return {
      ...data,
      name: data.description || data.item_code || '',
      current_stock: num(data.quantity),
      safety_stock: num(data.min_level),
    } as PackagingItem;
  },

  async updatePackagingItem(id: string, payload: Partial<PackagingItem> & Record<string, any>): Promise<PackagingItem> {
    let prepared: Record<string, any> = sanitizeProductWrite({
      ...payload,
      updated_at: new Date().toISOString(),
    }, false);
    if (prepared.name !== undefined && prepared.description === undefined) {
      prepared.description = prepared.name;
    }
    if (prepared.current_stock !== undefined && prepared.quantity === undefined) {
      prepared.quantity = num(prepared.current_stock);
    }
    if (prepared.safety_stock !== undefined && prepared.min_level === undefined) {
      prepared.min_level = num(prepared.safety_stock);
    }
    delete prepared.id;
    delete prepared.name;
    delete prepared.current_stock;
    delete prepared.safety_stock;

    let lastError: any = null;
    for (let attempt = 0; attempt < 8; attempt++) {
      const { data, error } = await supabase
        .from('packaging_items')
        .update(prepared)
        .eq('id', id)
        .select()
        .single();
      if (!error) {
        return {
          ...data,
          name: data.description || data.item_code || '',
          current_stock: num(data.quantity),
          safety_stock: num(data.min_level),
        } as PackagingItem;
      }
      lastError = error;
      const missingCol = extractMissingColumn(error);
      if (missingCol && missingCol in prepared) {
        prepared = dropMissingColumnRow(prepared, missingCol);
        continue;
      }
      break;
    }
    console.error('Error updating packaging item in Supabase:', lastError);
    throw new Error(lastError?.message || 'Failed to update packaging item.');
  },

  async deletePackagingItem(id: string): Promise<void> {
    const { error } = await supabase
      .from('packaging_items')
      .delete()
      .eq('id', id);

    if (error) {
      console.error('Error deleting packaging item in Supabase:', error);
      throw new Error(error.message || 'Failed to delete packaging item.');
    }
  },

  async ensureMachine(name: string): Promise<void> {
    const trimmed = cleanText(name);
    if (!trimmed) return;
    const { data, error: fetchErr } = await supabase
      .from('machines')
      .select('id')
      .ilike('name', trimmed)
      .neq('deleted', true)
      .limit(1);
    if (fetchErr) throw new Error(fetchErr.message);
    if (!data || data.length === 0) {
      const { error: insertErr } = await supabase.from('machines').insert({
        name: trimmed,
        status: 'Active',
        deleted: false,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });
      if (insertErr) throw new Error(insertErr.message);
    }
  },

  async ensureMasterLists(opts: { brands?: string[]; customers?: string[] }): Promise<void> {
    const cleanedBrands = (opts.brands || []).map(cleanText).filter(Boolean);
    const cleanedCustomers = (opts.customers || []).map(cleanText).filter(Boolean);
    if (!cleanedBrands.length && !cleanedCustomers.length) return;
    const settings = await this.getProductSettings();
    const nextBrands = [...(settings.brands || [])];
    const nextChannels = [...(settings.channels || [])];
    let changed = false;
    for (const name of cleanedBrands) {
      if (!nextBrands.some((b) => upper(b.name) === upper(name))) {
        nextBrands.push({ name, active: true, status: 'Active' } as any);
        changed = true;
      }
    }
    for (const name of cleanedCustomers) {
      if (!nextChannels.some((c) => upper(c.name) === upper(name))) {
        nextChannels.push({ name: name.toUpperCase(), active: true, status: 'Active' } as any);
        changed = true;
      }
    }
    if (changed) {
      await this.saveProductSettings({ brands: nextBrands, channels: nextChannels });
    }
  },

  async ensureBrand(brandName: string): Promise<void> {
    await this.ensureBrands([brandName]);
  },

  async ensureBrands(brandNames: string[]): Promise<void> {
    const cleaned = brandNames.map(cleanText).filter(Boolean);
    if (!cleaned.length) return;
    const settings = await this.getProductSettings();
    const existing = [...(settings.brands || [])];
    let changed = false;
    for (const name of cleaned) {
      if (!existing.some((b) => upper(b.name) === upper(name))) {
        existing.push({ name, active: true, status: 'Active' } as any);
        changed = true;
      }
    }
    if (changed) {
      await this.saveProductSettings({ brands: existing });
    }
  },

  async ensureCustomer(customerName: string): Promise<void> {
    await this.ensureCustomers([customerName]);
  },

  async ensureCustomers(customerNames: string[]): Promise<void> {
    const cleaned = customerNames.map(cleanText).filter(Boolean);
    if (!cleaned.length) return;
    const settings = await this.getProductSettings();
    const existing = [...(settings.channels || [])];
    let changed = false;
    for (const name of cleaned) {
      if (!existing.some((c) => upper(c.name) === upper(name))) {
        existing.push({ name: name.toUpperCase(), active: true, status: 'Active' } as any);
        changed = true;
      }
    }
    if (changed) {
      await this.saveProductSettings({ channels: existing });
    }
  },

  invalidateActiveProductsCache() {
    invalidateActiveProductsCache();
  },
};
