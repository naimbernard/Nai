-- JFM V20.4 update: run once in Supabase (SQL Editor, New query, paste, Run). For a database on V20.3.
-- Every table a screen shows now sends live changes, so nobody needs to refresh. Safe to run again.
begin;
-- JFM V20.4: every table a screen shows sends live changes, so nobody needs to refresh.
-- Row level security still decides who receives each change. Safe to run again.
do $$
declare t text;
begin
  foreach t in array array['budget_lines','profiles','clients','complaints','contracts','legal_matters','detail_requests','demands','cx_msgs',
    'task_files','schedules','apportionments','building_private','commercial_leases','rmc_comments','rmc_access','rmc_members',
    'work_flats','work_comments','poll_votes','year_end_accounts','privacy_notice','accounts_versions','letters','quotes','quote_requests','resident_reports','polls','blocks'] loop
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
       and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

commit;
