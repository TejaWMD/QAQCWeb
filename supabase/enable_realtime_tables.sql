-- Enable Supabase Realtime for live cross-device updates across core operational tables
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
    'packaging_movements',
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
