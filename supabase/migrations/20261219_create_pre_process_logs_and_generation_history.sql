-- 线上缺 pre_process_logs、generation_history 两张表：
--   /api/pre_process/mask 写 pre_process_logs 报 PGRST205 → 500；
--   前端经 /api/supabase-proxy 读写 generation_history 一直 404。
-- 字段按代码对齐：server.ts（/api/pre_process/mask）与 src/services/dbService.ts（saveToHistory / getHistory / delete*）。
-- 可重复执行。

begin;

-- ───────── 1. pre_process_logs：mask 预处理日志，只由后端 service role 写入 ─────────
create table if not exists public.pre_process_logs (
  id uuid primary key default gen_random_uuid(),
  plugin_id text not null,
  clean_image_url text not null,
  mask_image_url text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_pre_process_logs_created_at on public.pre_process_logs (created_at desc);
create index if not exists idx_pre_process_logs_plugin on public.pre_process_logs (plugin_id, created_at desc);

alter table public.pre_process_logs enable row level security;

-- 前端不读不写；service role 绕过 RLS。不给 anon / authenticated 任何策略和权限
revoke all on table public.pre_process_logs from anon, authenticated;
grant all on table public.pre_process_logs to service_role;

-- ───────── 2. generation_history：出图历史，前端用用户身份读写自己的记录 ─────────
-- id 是前端生成的字符串（canvas_xxx / poster_xxx / hist_xxx / UUID），所以用 text
create table if not exists public.generation_history (
  id text primary key,
  user_id uuid references auth.users (id) on delete cascade,
  prompt text not null default '',
  image_url text not null default '',
  parameters jsonb not null default '{}'::jsonb,
  size bigint not null default 0,
  "timestamp" bigint not null default ((extract(epoch from now()) * 1000)::bigint),
  created_at timestamptz not null default now()
);

-- 早期迁移（20260824_03）定义过另一版 generation_history（id uuid、没有 parameters / size / timestamp）。
-- 若某个环境已按旧版建表，上面的 create 不会生效，这里补齐代码要用的列并把 id 改成 text。
alter table public.generation_history add column if not exists parameters jsonb not null default '{}'::jsonb;
alter table public.generation_history add column if not exists size bigint not null default 0;
alter table public.generation_history add column if not exists "timestamp" bigint not null default ((extract(epoch from now()) * 1000)::bigint);
alter table public.generation_history add column if not exists created_at timestamptz not null default now();
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'generation_history' and column_name = 'id' and data_type = 'uuid'
  ) then
    alter table public.generation_history alter column id drop default;
    alter table public.generation_history alter column id type text using id::text;
  end if;
end $$;

create index if not exists idx_generation_history_user_ts on public.generation_history (user_id, "timestamp" desc);
create index if not exists idx_generation_history_ts on public.generation_history ("timestamp" desc);

alter table public.generation_history enable row level security;

drop policy if exists "generation_history_select_own" on public.generation_history;
create policy "generation_history_select_own" on public.generation_history
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "generation_history_insert_own" on public.generation_history;
create policy "generation_history_insert_own" on public.generation_history
  for insert to authenticated
  with check (user_id = auth.uid());

-- upsert 命中已有 id 时走 update：只能改自己的，且不能把记录改给别人
drop policy if exists "generation_history_update_own" on public.generation_history;
create policy "generation_history_update_own" on public.generation_history
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "generation_history_delete_own" on public.generation_history;
create policy "generation_history_delete_own" on public.generation_history
  for delete to authenticated
  using (user_id = auth.uid());

revoke all on table public.generation_history from anon;
grant select, insert, update, delete on table public.generation_history to authenticated;
grant all on table public.generation_history to service_role;

commit;

notify pgrst, 'reload schema';
