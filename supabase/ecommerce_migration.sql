-- =====================================================================
-- E-COMMERCE FULFILLMENT MODULE SCHEMA (SUPABASE / POSTGRESQL)
-- Dedicated tables for Shopee & TikTok order building, packing,
-- price entry, analytics, and soft-delete recovery.
-- Safe to run multiple times (idempotent).
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- --------------------------------------------------------------------
-- 1. public.ecom_orders
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ecom_orders (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  order_code TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'building',
  platform TEXT,
  runner_name TEXT DEFAULT '',
  packer_id TEXT,
  packer_name TEXT DEFAULT '',
  packed_date TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,
  deleted_by_name TEXT DEFAULT '',
  deleted BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX IF NOT EXISTS idx_ecom_orders_order_code ON public.ecom_orders (order_code);
CREATE INDEX IF NOT EXISTS idx_ecom_orders_created_at ON public.ecom_orders (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ecom_orders_deleted_at ON public.ecom_orders (deleted_at);
CREATE INDEX IF NOT EXISTS idx_ecom_orders_status ON public.ecom_orders (status);

ALTER TABLE public.ecom_orders ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow all for authenticated and anon" ON public.ecom_orders;
CREATE POLICY "Allow all for authenticated and anon"
  ON public.ecom_orders FOR ALL USING (true) WITH CHECK (true);

-- --------------------------------------------------------------------
-- 2. public.ecom_order_items
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ecom_order_items (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  order_id TEXT NOT NULL REFERENCES public.ecom_orders(id) ON DELETE CASCADE,
  order_code TEXT DEFAULT '',
  item_name TEXT NOT NULL,
  batch_number TEXT DEFAULT '',
  expiry_date TEXT DEFAULT '',
  quantity NUMERIC NOT NULL DEFAULT 1,
  runner_name TEXT DEFAULT '',
  gtin TEXT DEFAULT '',
  sku TEXT DEFAULT '',
  item_description TEXT DEFAULT '',
  manufacturing_date TEXT DEFAULT '',
  deleted BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX IF NOT EXISTS idx_ecom_order_items_order_id ON public.ecom_order_items (order_id);
CREATE INDEX IF NOT EXISTS idx_ecom_order_items_batch_number ON public.ecom_order_items (batch_number);
CREATE INDEX IF NOT EXISTS idx_ecom_order_items_item_name ON public.ecom_order_items (item_name);
CREATE INDEX IF NOT EXISTS idx_ecom_order_items_created_at ON public.ecom_order_items (created_at DESC);

ALTER TABLE public.ecom_order_items ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow all for authenticated and anon" ON public.ecom_order_items;
CREATE POLICY "Allow all for authenticated and anon"
  ON public.ecom_order_items FOR ALL USING (true) WITH CHECK (true);

-- --------------------------------------------------------------------
-- 3. public.ecom_packers
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ecom_packers (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  name TEXT NOT NULL,
  sort_order NUMERIC NOT NULL DEFAULT 0,
  user_id TEXT,
  deleted BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX IF NOT EXISTS idx_ecom_packers_sort_order ON public.ecom_packers (sort_order ASC);

ALTER TABLE public.ecom_packers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow all for authenticated and anon" ON public.ecom_packers;
CREATE POLICY "Allow all for authenticated and anon"
  ON public.ecom_packers FOR ALL USING (true) WITH CHECK (true);

-- --------------------------------------------------------------------
-- 4. public.ecom_products
-- --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ecom_products (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  item_name TEXT NOT NULL,
  shopee_price NUMERIC NOT NULL DEFAULT 0,
  tiktok_price NUMERIC NOT NULL DEFAULT 0,
  cost NUMERIC NOT NULL DEFAULT 0,
  sort_order NUMERIC NOT NULL DEFAULT 0,
  deleted BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX IF NOT EXISTS idx_ecom_products_sort_order ON public.ecom_products (sort_order ASC);
CREATE INDEX IF NOT EXISTS idx_ecom_products_item_name ON public.ecom_products (item_name);

ALTER TABLE public.ecom_products ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow all for authenticated and anon" ON public.ecom_products;
CREATE POLICY "Allow all for authenticated and anon"
  ON public.ecom_products FOR ALL USING (true) WITH CHECK (true);

-- --------------------------------------------------------------------
-- 5. Enable Supabase Realtime (safe if already added)
-- --------------------------------------------------------------------
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['ecom_orders', 'ecom_order_items', 'ecom_packers', 'ecom_products']
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = tbl
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
    END IF;
  END LOOP;
END $$;
