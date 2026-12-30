-- ============================================================================
-- WMG QAQC ERP — Consolidated Database Health Patch (2026)
-- Run ONCE in your primary QAQC Supabase SQL Editor (safe & idempotent).
--
-- What this patch fixes:
--   1. Adds all 6 missing columns detected on the live database:
--      - capas.status_updated_at
--      - form_configs.payload
--      - packaging_approvals.movement_date
--      - products.display_name (+ backfills clean product names)
--      - batch_records.carton_description
--      - production_orders.produced_qty
--      (plus ensures clock-time TEXT columns & auxiliary link columns exist)
--   2. Aligns RLS policies on all WMS & unified tables for WMD Hub SSO.
--   3. Fixes rpc_complete_production_order column references & status casing.
--   4. Safely deduplicates legacy duplicate rows in public.otlogs caused by
--      the old 500-row sync cap (keeps the newest row per session/op log).
--   5. Enables Supabase Realtime across all core, QA, inventory & WMS tables.
--   6. Reloads the PostgREST schema cache.
-- ============================================================================

-- 1. Convert clock-time columns ("HH:MM") from TIMESTAMPTZ to TEXT (safe if already TEXT)
ALTER TABLE public.downtimes      ALTER COLUMN start_time     TYPE TEXT USING start_time::text;
ALTER TABLE public.downtimes      ALTER COLUMN end_time       TYPE TEXT USING end_time::text;
ALTER TABLE public.shift_logs     ALTER COLUMN start_time     TYPE TEXT USING start_time::text;
ALTER TABLE public.shift_logs     ALTER COLUMN end_time       TYPE TEXT USING end_time::text;
ALTER TABLE public.otlogs         ALTER COLUMN start_time     TYPE TEXT USING start_time::text;
ALTER TABLE public.otlogs         ALTER COLUMN end_time       TYPE TEXT USING end_time::text;
ALTER TABLE public.haccpchecks    ALTER COLUMN scheduled_time TYPE TEXT USING scheduled_time::text;
ALTER TABLE public.fill_checks    ALTER COLUMN check_time     TYPE TEXT USING check_time::text;

-- 2. Add all missing columns safely
ALTER TABLE public.capas               ADD COLUMN IF NOT EXISTS issue_type TEXT;
ALTER TABLE public.capas               ADD COLUMN IF NOT EXISTS issue_other TEXT;
ALTER TABLE public.capas               ADD COLUMN IF NOT EXISTS status_updated_at TIMESTAMPTZ;
ALTER TABLE public.form_configs        ADD COLUMN IF NOT EXISTS payload JSONB;
ALTER TABLE public.packaging_approvals ADD COLUMN IF NOT EXISTS movement_date DATE;
ALTER TABLE public.packaging_movements ADD COLUMN IF NOT EXISTS product_id TEXT;
ALTER TABLE public.packaging_movements ADD COLUMN IF NOT EXISTS product_code TEXT;
ALTER TABLE public.packaging_movements ADD COLUMN IF NOT EXISTS product_name TEXT;
ALTER TABLE public.products            ADD COLUMN IF NOT EXISTS deleted_date TIMESTAMPTZ;
ALTER TABLE public.products            ADD COLUMN IF NOT EXISTS display_name TEXT;
ALTER TABLE public.batch_records       ADD COLUMN IF NOT EXISTS carton_description TEXT;
ALTER TABLE public.production_orders   ADD COLUMN IF NOT EXISTS produced_qty NUMERIC;
ALTER TABLE public.requests            ADD COLUMN IF NOT EXISTS requester_email TEXT;

-- 3. Backfill clean display_name on products where missing
UPDATE public.products
SET display_name = TRIM(REGEXP_REPLACE(product_name, '\s*[xX×\*]\s*\d+(''s)?(\s*[xX×\*]\s*\d+(''s)?)*\s*$', '')),
    updated_at = NOW()
WHERE (display_name IS NULL OR TRIM(display_name) = '')
  AND product_name IS NOT NULL;

-- 4. Align RLS policies on WMS & unified migration tables (anon + authenticated for WMD Hub SSO)
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'wms_stock_items',
    'wms_stock_in_logs',
    'rack_lines',
    'staging_areas',
    'pl_outs',
    'pl_out_items',
    'stock_takes',
    'stock_take_items',
    'customer_orders',
    'shipping_transfers',
    'product_logs',
    'batch_logs',
    'sales_planning',
    'finished_goods_inventory',
    'production_schedules',
    'suppliers',
    'purchase_requests',
    'purchase_orders',
    'registration_requests',
    'user_invites',
    'label_settings',
    'product_settings',
    'production_settings',
    'packaging_settings',
    'warehouse_settings',
    'yield_loss_settings',
    'ecom_orders',
    'ecom_order_items',
    'ecom_packers',
    'ecom_products'
  ] LOOP
    IF to_regclass('public.' || tbl) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
      EXECUTE format('DROP POLICY IF EXISTS "Allow all for authenticated and anon" ON public.%I', tbl);
      EXECUTE format('CREATE POLICY "Allow all for authenticated and anon" ON public.%I FOR ALL USING (true) WITH CHECK (true)', tbl);
    END IF;
  END LOOP;
END $$;

-- 5. Fix rpc_complete_production_order (uses products.carton_size, quantity_cartons, 'Completed')
CREATE OR REPLACE FUNCTION public.rpc_complete_production_order(
  p_order_id TEXT,
  p_actual_qty NUMERIC DEFAULT NULL,
  p_unit TEXT DEFAULT 'cartons'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order RECORD;
  v_pcs_per_carton NUMERIC;
  v_added_cartons NUMERIC;
  v_added_pcs NUMERIC;
BEGIN
  SELECT * INTO v_order FROM public.production_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Production order % not found', p_order_id;
  END IF;

  SELECT COALESCE(p.carton_size, 1) INTO v_pcs_per_carton
  FROM public.products p
  WHERE p.id = v_order.product_id
  LIMIT 1;
  v_pcs_per_carton := GREATEST(COALESCE(v_pcs_per_carton, 1), 1);

  IF p_unit = 'pcs' THEN
    v_added_pcs := COALESCE(p_actual_qty, 0);
    v_added_cartons := ROUND(v_added_pcs / v_pcs_per_carton, 2);
  ELSE
    v_added_cartons := COALESCE(p_actual_qty, COALESCE(v_order.quantity_cartons, 0));
    v_added_pcs := v_added_cartons * v_pcs_per_carton;
  END IF;

  UPDATE public.production_orders
  SET
    status = 'Completed',
    produced_cartons = v_added_cartons,
    produced_qty = v_added_pcs,
    actual_end = NOW(),
    updated_at = NOW()
  WHERE id = p_order_id;

  IF v_order.product_id IS NOT NULL THEN
    INSERT INTO public.finished_goods_inventory (
      product_id, product_code, current_stock_pcs, available_stock_cartons, last_updated
    )
    VALUES (
      v_order.product_id, v_order.product_code, v_added_pcs, v_added_cartons, NOW()
    )
    ON CONFLICT (product_id) DO UPDATE
    SET
      current_stock_pcs = public.finished_goods_inventory.current_stock_pcs + EXCLUDED.current_stock_pcs,
      available_stock_cartons = public.finished_goods_inventory.available_stock_cartons + EXCLUDED.available_stock_cartons,
      last_updated = NOW(),
      updated_at = NOW();
  END IF;

  RETURN jsonb_build_object(
    'order_id', p_order_id,
    'added_cartons', v_added_cartons,
    'added_pcs', v_added_pcs
  );
END;
$$;

-- 6. Deduplicate legacy duplicate rows in public.otlogs (keeps newest row per session_id / operation_log_id)
WITH ranked_by_session AS (
  SELECT id,
         ROW_NUMBER() OVER (
           PARTITION BY session_id
           ORDER BY updated_at DESC NULLS LAST, created_at DESC NULLS LAST, id DESC
         ) AS rn
  FROM public.otlogs
  WHERE session_id IS NOT NULL AND TRIM(session_id) <> ''
)
DELETE FROM public.otlogs
WHERE id IN (SELECT id FROM ranked_by_session WHERE rn > 1);

WITH ranked_by_oplog AS (
  SELECT id,
         ROW_NUMBER() OVER (
           PARTITION BY operation_log_id
           ORDER BY updated_at DESC NULLS LAST, created_at DESC NULLS LAST, id DESC
         ) AS rn
  FROM public.otlogs
  WHERE (session_id IS NULL OR TRIM(session_id) = '')
    AND operation_log_id IS NOT NULL AND TRIM(operation_log_id) <> ''
)
DELETE FROM public.otlogs
WHERE id IN (SELECT id FROM ranked_by_oplog WHERE rn > 1);

-- 7. Enable Supabase Realtime across all live operational, QA, Inventory & WMS tables
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'downtimes',
    'quality_defects',
    'requests',
    'form_configs',
    'capas',
    'tasks',
    'audit_logs',
    'products',
    'packaging_items',
    'packaging_approvals',
    'packaging_movements',
    'production_orders',
    'shift_logs',
    'operation_logs',
    'otlogs',
    'wastage_logs',
    'wms_stock_items',
    'wms_stock_in_logs',
    'warehouse_racks',
    'rack_lines',
    'staging_areas',
    'pl_outs',
    'pl_out_items',
    'stock_takes',
    'stock_take_items',
    'suppliers',
    'finished_goods_inventory',
    'sales_planning',
    'batch_records',
    'rework_records',
    'product_holds',
    'purchase_requests',
    'purchase_orders',
    'machines',
    'baseline_capacitys',
    'haccpchecks',
    'fill_checks',
    'batch_yields',
    'halal_verifications',
    'staffing_records',
    'packaging_wastes',
    'users',
    'activity_logs',
    'discipline_cases',
    'goods_receipts',
    'label_settings',
    'packaging_settings',
    'product_imports',
    'product_settings',
    'production_logs',
    'production_settings',
    'registration_requests',
    'user_invites',
    'warehouse_items',
    'warehouse_settings',
    'yield_loss_settings',
    'ecom_orders',
    'ecom_order_items',
    'ecom_packers',
    'ecom_products'
  ] LOOP
    IF to_regclass('public.' || tbl) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I REPLICA IDENTITY FULL', tbl);
      IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = tbl
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
      END IF;
    END IF;
  END LOOP;
END $$;

-- 8. Reload PostgREST schema cache so new columns are immediately visible via API
NOTIFY pgrst, 'reload schema';
