-- ============================================================================
-- ManagerDashboard View: public.qaqc_muttha_queries
-- Run on the ManagerDashboard Supabase project (VITE_MANAGER_SUPABASE_URL)
-- if QueryViewer reports the qaqc_muttha_queries view is missing.
-- ============================================================================
CREATE OR REPLACE VIEW public.qaqc_muttha_queries AS
SELECT
  q.query_id,
  q.account_manager_id,
  q.account_manager_name,
  q.account_manager_email,
  q.manager_id,
  q.manager_name,
  q.manager_email,
  q.query_title,
  q.query_text,
  q.manager_remark_title,
  q.manager_remark,
  q.manager_done,
  q.manager_done_at,
  q.account_manager_remark_title,
  q.account_manager_remark,
  q.account_manager_done,
  q.status,
  q.created_at,
  q.created_at_ms,
  q.completed_at,
  q.completed_at_ms,
  q.is_delayed,
  q.is_urgent,
  q.target_due_at,
  q.cc_users,
  q.remarks_log,
  CASE
    WHEN LOWER(COALESCE(q.manager_name, '')) LIKE '%muttha%' OR LOWER(COALESCE(q.manager_email, '')) LIKE '%muttha%' THEN 'to'
    WHEN LOWER(COALESCE(q.account_manager_name, '')) LIKE '%muttha%' OR LOWER(COALESCE(q.account_manager_email, '')) LIKE '%muttha%' THEN 'from'
    ELSE 'cc'
  END AS muttha_relation
FROM public.queries q
WHERE
  LOWER(COALESCE(q.manager_name, '')) LIKE '%muttha%'
  OR LOWER(COALESCE(q.manager_email, '')) LIKE '%muttha%'
  OR LOWER(COALESCE(q.account_manager_name, '')) LIKE '%muttha%'
  OR LOWER(COALESCE(q.account_manager_email, '')) LIKE '%muttha%'
  OR LOWER(COALESCE(q.cc_users::text, '')) LIKE '%muttha%';

GRANT SELECT ON public.qaqc_muttha_queries TO anon, authenticated;
NOTIFY pgrst, 'reload schema';
