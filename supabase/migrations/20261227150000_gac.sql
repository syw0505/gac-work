-- GAC 업무 사이트: 집부 계정, 공지, 업무 지시와 보고, 메시지, 공용 자료
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

create table public.members (
  id uuid primary key references auth.users(id),
  login text not null unique check (login ~ '^[a-z0-9_]{4,20}$'),
  name text not null check (char_length(name) between 1 and 30),
  position text not null default '' check (char_length(position) <= 30),
  admin boolean not null default false,
  active boolean not null default true,
  must_change boolean not null default false,
  created_at timestamptz not null default now()
);
create table public.invites (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null unique,
  position text not null default '' check (char_length(position) <= 30),
  admin boolean not null default false,
  created_by uuid references public.members(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  used_at timestamptz,
  used_by uuid references public.members(id)
);

create function private.is_member() returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.members where id = (select auth.uid()) and active) $$;
create function private.is_admin() returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.members where id = (select auth.uid()) and active and admin) $$;
create function private.is_active(who uuid) returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.members where id = who and active) $$;

-- 할 일, 장소, 링크, 매뉴얼 빈칸의 답, 개강일
create table public.docs (
  col text not null check (col in ('tasks', 'foods', 'links', 'manual', 'meta')),
  id text not null check (id ~ '^[A-Za-z0-9_.-]{1,80}$'),
  data jsonb not null check (jsonb_typeof(data) = 'object' and octet_length(data::text) < 30000),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references public.members(id),
  primary key (col, id)
);
create index on public.docs (updated_by);
create function private.touch() returns trigger language plpgsql set search_path = '' as
$$ begin new.updated_at := now(); new.updated_by := auth.uid(); return new; end $$;
create trigger docs_touch before update on public.docs for each row execute function private.touch();

-- 로그인해야 보이는 큰 자료 (회칙, 매뉴얼, 설명서, 학교 양식)
create table public.content (
  name text primary key check (name ~ '^[a-z-]{1,30}$'),
  data jsonb not null,
  updated_at timestamptz not null default now()
);

create table public.notices (
  id bigint generated always as identity primary key,
  title text not null check (char_length(title) between 1 and 100),
  body text not null check (char_length(body) between 1 and 5000),
  pinned boolean not null default false,
  author uuid not null default auth.uid() references public.members(id),
  created_at timestamptz not null default now()
);
create index on public.notices (author);
create table public.notice_reads (
  notice_id bigint not null references public.notices(id) on delete cascade,
  member_id uuid not null default auth.uid() references public.members(id),
  read_at timestamptz not null default now(),
  primary key (notice_id, member_id)
);
create index on public.notice_reads (member_id);

create table public.messages (
  id bigint generated always as identity primary key,
  from_id uuid not null default auth.uid() references public.members(id),
  to_id uuid not null references public.members(id),
  body text not null check (char_length(btrim(body)) between 1 and 3000),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  check (from_id <> to_id)
);
create index on public.messages (from_id, to_id, id);
create index on public.messages (to_id, from_id, id);

-- 업무 지시(order)와 보고(report)
create table public.works (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('order', 'report')),
  title text not null check (char_length(title) between 1 and 100),
  body text not null default '' check (char_length(body) <= 5000),
  due date,
  author uuid not null references public.members(id),
  created_at timestamptz not null default now()
);
create index on public.works (author);
create table public.work_people (
  work_id bigint not null references public.works(id) on delete cascade,
  member_id uuid not null references public.members(id),
  status text not null default 'new' check (status in ('new', 'seen', 'reported', 'redo', 'done')),
  updated_at timestamptz not null default now(),
  primary key (work_id, member_id)
);
create index on public.work_people (member_id);
create table public.work_notes (
  id bigint generated always as identity primary key,
  work_id bigint not null,
  member_id uuid not null,
  author uuid not null references public.members(id),
  kind text not null check (kind in ('seen', 'report', 'redo', 'done', 'comment')),
  body text not null default '' check (char_length(body) <= 5000),
  created_at timestamptz not null default now(),
  foreign key (work_id, member_id) references public.work_people(work_id, member_id) on delete cascade
);
create index on public.work_notes (work_id, member_id);
create index on public.work_notes (author);

create function private.in_work(w bigint) returns boolean language sql stable security definer set search_path = '' as
$$ select private.is_member() and (exists (select 1 from public.works where id = w and author = (select auth.uid()))
   or exists (select 1 from public.work_people where work_id = w and member_id = (select auth.uid()))) $$;

-- 권한: 먼저 모두 막고 필요한 것만 연다
revoke all on all tables in schema public from anon, authenticated;
grant select on public.members, public.notices, public.notice_reads, public.messages, public.works, public.work_people, public.work_notes, public.docs, public.content to authenticated;
grant select (id, position, admin, created_at, expires_at, used_at, used_by) on public.invites to authenticated;
grant delete on public.invites, public.docs, public.notices, public.messages, public.works to authenticated;
grant insert (col, id, data), update (col, id, data) on public.docs to authenticated;
grant insert (name, data), update (name, data) on public.content to authenticated;
grant insert (title, body, pinned), update (title, body, pinned) on public.notices to authenticated;
grant insert (notice_id) on public.notice_reads to authenticated;
grant insert (to_id, body) on public.messages to authenticated;
grant all on all tables in schema public to service_role;

alter table public.members enable row level security;
alter table public.invites enable row level security;
alter table public.docs enable row level security;
alter table public.content enable row level security;
alter table public.notices enable row level security;
alter table public.notice_reads enable row level security;
alter table public.messages enable row level security;
alter table public.works enable row level security;
alter table public.work_people enable row level security;
alter table public.work_notes enable row level security;

create policy r on public.members for select to authenticated using ((select private.is_member()));
create policy r on public.invites for select to authenticated using ((select private.is_admin()));
create policy d on public.invites for delete to authenticated using ((select private.is_admin()) and used_at is null);
create policy r on public.docs for select to authenticated using ((select private.is_member()));
create policy i on public.docs for insert to authenticated with check ((select private.is_member()));
create policy u on public.docs for update to authenticated using ((select private.is_member())) with check ((select private.is_member()));
create policy d on public.docs for delete to authenticated using ((select private.is_member()));
create policy r on public.content for select to authenticated using ((select private.is_member()));
create policy i on public.content for insert to authenticated with check ((select private.is_admin()));
create policy u on public.content for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy r on public.notices for select to authenticated using ((select private.is_member()));
create policy i on public.notices for insert to authenticated with check ((select private.is_member()) and author = (select auth.uid()));
create policy u on public.notices for update to authenticated using ((select private.is_member()) and author = (select auth.uid())) with check (author = (select auth.uid()));
create policy d on public.notices for delete to authenticated using (((select private.is_member()) and author = (select auth.uid())) or (select private.is_admin()));
create policy r on public.notice_reads for select to authenticated using ((select private.is_member()));
create policy i on public.notice_reads for insert to authenticated with check ((select private.is_member()) and member_id = (select auth.uid()));
create policy r on public.messages for select to authenticated using ((select private.is_member()) and (select auth.uid()) in (from_id, to_id));
create policy i on public.messages for insert to authenticated with check ((select private.is_member()) and from_id = (select auth.uid()) and private.is_active(to_id));
create policy d on public.messages for delete to authenticated using ((select private.is_member()) and from_id = (select auth.uid()));
create policy r on public.works for select to authenticated using (private.in_work(id));
create policy d on public.works for delete to authenticated using ((select private.is_member()) and author = (select auth.uid()));
create policy r on public.work_people for select to authenticated using (private.in_work(work_id));
create policy r on public.work_notes for select to authenticated using (private.in_work(work_id));

-- 화면에서 부르는 기능
create function public.doc_patch(c text, i text, patch jsonb) returns void language sql security invoker set search_path = '' as
$$ update public.docs set data = data || patch where col = c and id = i $$;

create function public.messages_read(sender uuid) returns void language sql security definer set search_path = '' as
$$ update public.messages set read_at = now() where to_id = auth.uid() and from_id = sender and read_at is null and private.is_member() $$;

create function public.password_changed() returns void language sql security definer set search_path = '' as
$$ update public.members set must_change = false where id = auth.uid() $$;

create function public.invite_create(pos text, make_admin boolean) returns text language plpgsql security definer set search_path = '' as $$
declare code text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if not private.is_admin() then raise exception '관리자만 초대할 수 있습니다.'; end if;
  insert into public.invites (code_hash, position, admin, created_by)
  values (encode(sha256(code::bytea), 'hex'), btrim(pos), make_admin, auth.uid());
  return code;
end $$;

create function public.member_set(who uuid, new_name text, pos text, make_admin boolean, make_active boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception '관리자만 바꿀 수 있습니다.'; end if;
  perform pg_advisory_xact_lock(4406);
  update public.members set name = btrim(new_name), position = btrim(pos), admin = make_admin, active = make_active where id = who;
  if not exists (select 1 from public.members where admin and active) then raise exception '관리자가 한 명은 있어야 합니다.'; end if;
  if not make_active then delete from auth.sessions where user_id = who; end if;
end $$;

create function public.work_create(k text, t text, b text, d date, people uuid[]) returns bigint language plpgsql security definer set search_path = '' as $$
declare w bigint; me uuid := auth.uid();
begin
  if not private.is_member() then raise exception '로그인이 필요합니다.'; end if;
  if coalesce(cardinality(people), 0) = 0 or me = any(people) or exists (select 1 from unnest(people) p where not private.is_active(p)) then raise exception '받는 사람을 다시 골라 주세요.'; end if;
  insert into public.works (kind, title, body, due, author) values (k, btrim(t), btrim(b), case when k = 'order' then d end, me) returning id into w;
  insert into public.work_people (work_id, member_id) select distinct w, p from unnest(people) p;
  return w;
end $$;

-- 지시: 받은 사람이 seen, report / 지시한 사람이 done, redo
-- 보고: 받은 사람이 done(확인), redo(보완 요청) / 보고한 사람이 report(다시 보고)
create function public.work_act(w bigint, who uuid, act text, b text) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); k text; boss uuid; doer uuid; s text; txt text := btrim(coalesce(b, ''));
begin
  if not private.is_member() then raise exception '로그인이 필요합니다.'; end if;
  select x.kind, x.author, p.status into k, boss, s from public.works x join public.work_people p on p.work_id = x.id where x.id = w and p.member_id = who for update of p;
  if not found or me not in (boss, who) then raise exception '볼 수 없는 업무입니다.'; end if;
  if k = 'order' then doer := who; else doer := boss; boss := who; end if;
  if act = 'comment' then
    if txt = '' then raise exception '내용을 적어 주세요.'; end if;
  elsif s = 'done' then raise exception '이미 끝난 업무입니다.';
  elsif act = 'seen' then
    if k <> 'order' or me <> doer or s <> 'new' then raise exception '지금은 할 수 없습니다.'; end if;
  elsif act = 'report' then
    if me <> doer or (k = 'report' and s <> 'redo') then raise exception '지금은 할 수 없습니다.'; end if;
    if txt = '' then raise exception '보고 내용을 적어 주세요.'; end if;
  elsif act = 'redo' then
    if me <> boss or not (s = 'reported' or (k = 'report' and s = 'new')) then raise exception '지금은 할 수 없습니다.'; end if;
    if txt = '' then raise exception '무엇을 보완할지 적어 주세요.'; end if;
  elsif act = 'done' then
    if me <> boss or not (s = 'reported' or (k = 'report' and s = 'new')) then raise exception '지금은 할 수 없습니다.'; end if;
  else raise exception '알 수 없는 동작입니다.';
  end if;
  insert into public.work_notes (work_id, member_id, author, kind, body) values (w, who, me, act, txt);
  if act <> 'comment' then
    update public.work_people set status = case act when 'report' then 'reported' else act end, updated_at = now() where work_id = w and member_id = who;
  end if;
end $$;

-- 비밀번호를 새로 받은 사람의 기존 로그인을 모두 끊는다 (서버 전용)
create function public.member_reset(who uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.members set must_change = true where id = who;
  delete from auth.sessions where user_id = who;
end $$;

revoke execute on all functions in schema public from public, anon, authenticated;
revoke execute on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated, service_role;
grant execute on function public.doc_patch, public.messages_read, public.password_changed, public.invite_create, public.member_set, public.work_create, public.work_act to authenticated;
grant execute on function public.member_reset to service_role;

alter publication supabase_realtime add table public.members, public.docs, public.notices, public.notice_reads, public.messages, public.works, public.work_people, public.work_notes;
