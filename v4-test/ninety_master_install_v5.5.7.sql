-- NINETY V5.5.7 | MASTER DATABASE INSTALLATION
-- FRESH SUPABASE PROJECT ONLY. Run the entire file once in SQL Editor as postgres.
-- Includes 13 original SQL stages through V5.5.7; frontend-only releases have no SQL.
-- All original migration bodies are preserved in chronological order.
-- Standalone transaction markers removed to allow one atomic installation.
-- No host credentials, authentication users, historic rooms, personal data or saved teams included.
-- Configure Supabase Auth separately, then register your host and update ninety-config.js.
-- Do not deploy this SQL file to public website hosting.

BEGIN;
-- Preflight: refuse an existing NINETY schema to avoid unintended changes to a live installation.
DO $$ BEGIN
 IF to_regnamespace('ninety_private') IS NOT NULL THEN
  RAISE EXCEPTION 'NINETY already exists: use the incremental upgrade, not the fresh-install master';
 END IF;
 IF to_regclass('auth.users') IS NULL OR to_regprocedure('auth.uid()') IS NULL OR to_regprocedure('auth.jwt()') IS NULL THEN
  RAISE EXCEPTION 'Run this script in a new Supabase project with its standard Auth schema';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN
  RAISE EXCEPTION 'Standard Supabase API roles are missing';
 END IF;
END $$;

-- ===== 01: setup-repair-v4.3.5.sql =====
-- NINETY V4.3.5 consolidated setup/repair. Back up and finish active rooms first.
-- One transactional script for V4.0–V4.3.5. Existing room/player/host/library data preserved.

-- Source: ninety-v4-pilot/setup.sql
-- NINETY V4 connected pilot. Run in a NEW Supabase project as database owner.

create schema if not exists ninety_private;
revoke all on schema ninety_private from public, anon, authenticated;
create table if not exists ninety_private.hosts (id uuid primary key references auth.users(id) on delete cascade);
create table if not exists ninety_private.rooms (
 id uuid primary key default gen_random_uuid(), code text unique not null, host_id uuid not null references auth.users(id),
 expires timestamptz not null, games jsonb not null, prizes jsonb not null, called int[] not null default '{}',
 deck int[] not null, winners jsonb not null default '{}', closed boolean not null default false, revision int not null default 0);
create table if not exists ninety_private.players (
 room_id uuid not null references ninety_private.rooms(id) on delete cascade, phone text not null, name text not null,
 ticket jsonb not null, token uuid unique not null default gen_random_uuid(), guest_id uuid references auth.users(id),
 encoded text, primary key(room_id,phone), unique(room_id,name), unique(room_id,guest_id));
alter table ninety_private.hosts enable row level security;
alter table ninety_private.rooms enable row level security;
alter table ninety_private.players enable row level security;
revoke all on all tables in schema ninety_private from public, anon, authenticated;
create or replace function public.ninety_is_host() returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and coalesce((auth.jwt()->>'is_anonymous')::boolean,false)=false and exists(select 1 from ninety_private.hosts where id=auth.uid());
$$;
create or replace function ninety_private.valid_ticket(t jsonb) returns boolean language plpgsql immutable set search_path='' as $$
declare r jsonb; n jsonb; v int; nums int[]:='{}'; k int;
begin
 if jsonb_typeof(t) is distinct from 'array' or jsonb_array_length(t)<>3 then return false; end if;
 for r in select value from jsonb_array_elements(t) loop
  if jsonb_typeof(r) is distinct from 'array' or jsonb_array_length(r)<>9 then return false; end if;
  k:=0;
  for n in select value from jsonb_array_elements(r) loop
   if jsonb_typeof(n)<>'number' or n::text !~ '^[0-9]{1,2}$' then return false; end if;
   v:=n::text::int; if v>90 then return false; end if;
   if v>0 then if v=any(nums) then return false; end if; nums:=array_append(nums,v); k:=k+1; end if;
  end loop;
  if k<>5 then return false; end if;
 end loop; return true;
end; $$;
create or replace function ninety_private.won(t jsonb,m int[],typ text) returns boolean language plpgsql immutable set search_path='' as $$
declare a int[]; b int[]; c int[]; req int[]; alln int[]; cnt int;
begin
 select array_agg(v::int order by ord) into a from jsonb_array_elements_text(t->0) with ordinality x(v,ord) where v::int>0;
 select array_agg(v::int order by ord) into b from jsonb_array_elements_text(t->1) with ordinality x(v,ord) where v::int>0;
 select array_agg(v::int order by ord) into c from jsonb_array_elements_text(t->2) with ordinality x(v,ord) where v::int>0;
 alln:=a||b||c;
 if typ in ('firstFive','lucky7') then select count(*) into cnt from unnest(alln) n where n=any(m); return cnt>=case when typ='firstFive' then 5 else 7 end; end if;
 req:=case typ when 'topLine' then a when 'middleLine' then b when 'bottomLine' then c when 'corners' then array[a[1],a[5],c[1],c[5]] when 'pyramid' then array[a[3]]||b[2:4]||c when 'railwayTrack' then a||c when 'fullHouse' then alln when 'house1' then alln when 'house2' then alln when 'firstTwoLines' then a||b when 'lastTwoLines' then b||c when 'bullsEye' then array[b[3]] else null end;
 if typ in ('centerColumn','breakfast','lunch','dinner') then
  select array_agg(v::int) into req from jsonb_array_elements(t) r cross join lateral jsonb_array_elements_text(r.value) with ordinality x(v,col) where v::int>0 and (case typ when 'centerColumn' then col=5 when 'breakfast' then col between 1 and 3 when 'lunch' then col between 4 and 6 else col between 7 and 9 end);
 end if;
 return coalesce(cardinality(req)>0 and req <@ m,false);
end; $$;
create or replace function public.ninety_create(p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare rid uuid; rc text; item jsonb; g text; gs jsonb:=p->'games'; ps jsonb:=p->'prizes'; tokens jsonb; expiry timestamptz; deck int[];
begin
 if not public.ninety_is_host() then raise exception 'Host access denied'; end if;
 if jsonb_typeof(p->'players') is distinct from 'array' or jsonb_array_length(p->'players') not between 2 and 50 then raise exception '2–50 players required'; end if;
 if jsonb_typeof(gs) is distinct from 'array' or jsonb_array_length(gs) not between 1 and 18 then raise exception 'Invalid patterns'; end if;
 for g in select value from jsonb_array_elements_text(gs) loop
  if g not in ('firstFive','lucky7','topLine','middleLine','bottomLine','corners','pyramid','railwayTrack','fullHouse','house1','house2','firstTwoLines','lastTwoLines','centerColumn','bullsEye','breakfast','lunch','dinner') or coalesce(ps->>g,'') !~ '^[0-9]{1,8}$' then raise exception 'Invalid pattern or prize'; end if;
 end loop;
 if (select count(distinct value) from jsonb_array_elements_text(gs))<>jsonb_array_length(gs) or (gs ? 'house2' and not gs ? 'house1') then raise exception 'Invalid pattern combination'; end if;
 expiry:=least(to_timestamp((p->>'expiry')::double precision/1000),now()+interval '7 days'); if expiry is null or expiry<=now() then raise exception 'Invalid expiry'; end if;
 select array_agg(n order by gen_random_uuid()) into deck from generate_series(1,90) n;
 loop
  rc:=lpad(floor(random()*1000000)::int::text,6,'0');
  insert into ninety_private.rooms(code,host_id,expires,games,prizes,deck) values(rc,auth.uid(),expiry,gs,ps,deck) on conflict(code) do nothing returning id into rid;
  exit when rid is not null;
 end loop;
 for item in select value from jsonb_array_elements(p->'players') loop
  if not ninety_private.valid_ticket(item->'ticket') or coalesce(item->>'phone','') !~ '^[0-9]{1,25}$' or coalesce(length(item->>'name'),0) not between 1 and 100 or item->>'name' ~ '[<>[:cntrl:]]' then raise exception 'Invalid player or ticket'; end if;
  if exists(select 1 from ninety_private.players q where q.room_id=rid and lower(q.name)=lower(item->>'name')) then raise exception 'Duplicate player'; end if;
  insert into ninety_private.players(room_id,phone,name,ticket) values(rid,item->>'phone',item->>'name',item->'ticket');
 end loop;
 select jsonb_object_agg(phone,token::text) into tokens from ninety_private.players where room_id=rid;
 return jsonb_build_object('room',rid,'code',rc,'host','host','tokens',tokens);
end; $$;

-- Legacy join wrapper defined after the canonical join function.


-- AFTER creating your host via Authentication > Users, run separately with YOUR email:
-- insert into ninety_private.hosts(id) select id from auth.users where email='YOUR_EMAIL' and is_anonymous is false on conflict do nothing;


-- Source: ninety-v4.1/upgrade-v4.1.sql
-- NINETY V4.1 pilot migration. Finish existing games before running.

alter table ninety_private.rooms add column if not exists settings jsonb not null default '{}';
alter table ninety_private.rooms add column if not exists protocol int not null default 40;
alter table ninety_private.rooms add column if not exists started_at timestamptz;
alter table ninety_private.players add column if not exists ready boolean not null default false;
alter table ninety_private.players add column if not exists seen_at timestamptz;
alter table ninety_private.players add column if not exists marks int[] not null default '{}';
alter table ninety_private.players add column if not exists valid_marks int[] not null default '{}';
alter table ninety_private.players add column if not exists pending jsonb not null default '{}';
alter table ninety_private.players add column if not exists invalid_times timestamptz[] not null default '{}';
alter table ninety_private.players add column if not exists blocked_until timestamptz;
create or replace function public.ninety_create_v41(p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare rid uuid; rc text; item jsonb; g text; gs jsonb:=p->'games'; ps jsonb:=p->'prizes'; tokens jsonb; expiry timestamptz; deck int[]; cfg jsonb:=coalesce(p->'settings','{}'::jsonb);
begin
 if not public.ninety_is_host() then raise exception 'Host access denied'; end if;
 if jsonb_typeof(p->'players') is distinct from 'array' or jsonb_array_length(p->'players') not between 2 and 50 then raise exception '2–50 players required'; end if;
 if jsonb_typeof(gs) is distinct from 'array' or jsonb_array_length(gs) not between 1 and 18 then raise exception 'Invalid patterns'; end if;
 for g in select value from jsonb_array_elements_text(gs) loop
  if g not in ('firstFive','lucky7','topLine','middleLine','bottomLine','corners','pyramid','railwayTrack','fullHouse','house1','house2','firstTwoLines','lastTwoLines','centerColumn','bullsEye','breakfast','lunch','dinner') or coalesce(ps->>g,'') !~ '^[0-9]{1,8}$' then raise exception 'Invalid pattern or prize'; end if;
 end loop;
 if (select count(distinct value) from jsonb_array_elements_text(gs))<>jsonb_array_length(gs) or (gs ? 'house2' and not gs ? 'house1') then raise exception 'Invalid pattern combination'; end if;
 expiry:=least(to_timestamp((p->>'expiry')::double precision/1000),now()+interval '7 days'); if expiry is null or expiry<=now() then raise exception 'Invalid expiry'; end if;
 if jsonb_typeof(cfg)<>'object' then raise exception 'Invalid connected settings'; end if;
 if coalesce(cfg->>'n41Validation','delayed') not in ('instant','delayed','silent') or coalesce(cfg->>'n41Assist','traditional') not in ('traditional','balanced','assisted') or coalesce(cfg->>'n41Window','anytime') not in ('anytime','recent','current') or coalesce(cfg->>'n41Delay','3') !~ '^([2-9]|10)$' then raise exception 'Invalid connected settings'; end if;
 cfg:=jsonb_build_object('n41Validation',coalesce(cfg->>'n41Validation','delayed'),'n41Assist',coalesce(cfg->>'n41Assist','traditional'),'n41Delay',coalesce(cfg->>'n41Delay','3'),'n41Window',coalesce(cfg->>'n41Window','anytime'));
 if cfg->>'n41Validation'='silent' then cfg:=cfg||jsonb_build_object('n41Window','anytime'); end if;
 select array_agg(n order by gen_random_uuid()) into deck from generate_series(1,90) n;
 loop
  rc:=lpad(floor(random()*1000000)::int::text,6,'0');
  insert into ninety_private.rooms(code,host_id,expires,games,prizes,deck,settings,protocol) values(rc,auth.uid(),expiry,gs,ps,deck,cfg,41) on conflict(code) do nothing returning id into rid;
  exit when rid is not null;
 end loop;
 for item in select value from jsonb_array_elements(p->'players') loop
  if not ninety_private.valid_ticket(item->'ticket') or coalesce(item->>'phone','') !~ '^[0-9]{1,25}$' or coalesce(length(item->>'name'),0) not between 1 and 100 or item->>'name' ~ '[<>[:cntrl:]]' then raise exception 'Invalid player or ticket'; end if;
  if exists(select 1 from ninety_private.players q where q.room_id=rid and lower(q.name)=lower(item->>'name')) then raise exception 'Duplicate player'; end if;
  insert into ninety_private.players(room_id,phone,name,ticket) values(rid,item->>'phone',item->>'name',item->'ticket');
 end loop;
 select jsonb_object_agg(phone,token::text) into tokens from ninety_private.players where room_id=rid;
 return jsonb_build_object('room',rid,'code',rc,'host','host','tokens',tokens);
end; $$;
create or replace function public.ninety_publish(rid uuid, links jsonb) returns boolean language plpgsql security definer set search_path='' as $$
declare r ninety_private.rooms%rowtype; item record;
begin
 select * into r from ninety_private.rooms where id=rid for update;
 if not found or not public.ninety_is_host() or r.host_id<>auth.uid() or r.closed or r.expires<=now() or cardinality(r.called)>0 or (r.protocol=41 and r.started_at is not null) then raise exception 'Room unavailable for publishing'; end if;
 if jsonb_typeof(links) is distinct from 'object' then raise exception 'Invalid ticket publication'; end if;
 if exists(select 1 from ninety_private.players q where q.room_id=rid and not (links ? q.phone)) or exists(select 1 from jsonb_object_keys(links) as k(phone) where not exists(select 1 from ninety_private.players q where q.room_id=rid and q.phone=k.phone)) then raise exception 'Ticket publication does not match the room roster'; end if;
 for item in select key,value from jsonb_each(links) loop
  if jsonb_typeof(item.value) is distinct from 'string' or length(item.value#>>'{}') not between 1 and 100000 then raise exception 'Invalid ticket data'; end if;
  update ninety_private.players set encoded=item.value#>>'{}' where room_id=rid and phone=item.key;
 end loop; return true;
end; $$;

create or replace function ninety_private.legacy_action(rid uuid, action text, invitation text, p jsonb default '{}'::jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare r ninety_private.rooms%rowtype; q ninety_private.players%rowtype; host boolean; typ text; marks int[]; nextn int; changed boolean:=false;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 select * into r from ninety_private.rooms where id=rid for update;
 if not found then raise exception 'Room not found'; end if;
 host:=public.ninety_is_host() and r.host_id=auth.uid() and invitation='host';
 if not host then
  if not coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then raise exception 'Guest session required'; end if;
  select * into q from ninety_private.players where room_id=rid and token::text=lower(invitation) for update;
  if not found or q.guest_id is distinct from auth.uid() then raise exception 'Invalid or already used invitation'; end if;
 end if;
 if action<>'state' then
  if r.closed or r.expires<=now() then raise exception 'Claims closed or room expired'; end if;
  case action
   when 'draw' then
    if not host then raise exception 'Host only'; end if;
    if cardinality(r.called)>=90 then raise exception 'All numbers called'; end if;
    nextn:=r.deck[cardinality(r.called)+1]; r.called:=array_append(r.called,nextn); changed:=true;
   when 'close' then if not host then raise exception 'Host only'; end if; r.closed:=true; changed:=true;
   when 'claim' then
    if host then raise exception 'Player only'; end if;
    typ:=p->>'type'; if typ is null or not r.games ? typ then raise exception 'Pattern not enabled'; end if;
    if r.winners ? typ then
     if not (r.winners->typ->'list' ? q.name) then raise exception 'Pattern already awarded'; end if;
    else
     if typ='house2' and (not r.winners ? 'house1' or r.winners->'house1'->'list' ? q.name) then raise exception 'House 2 not available'; end if;
     if jsonb_typeof(p->'marked') is distinct from 'array' or jsonb_array_length(p->'marked')>90 then raise exception 'Invalid marks'; end if;
     select coalesce(array_agg(distinct v::int),'{}'::int[]) into marks from jsonb_array_elements_text(p->'marked') v;
     if not marks <@ r.called or not ninety_private.won(q.ticket,marks,typ) then raise exception 'Pattern incomplete or uncalled marks'; end if;
     r.winners:=r.winners||jsonb_build_object(typ,jsonb_build_object('list',jsonb_build_array(q.name),'winningNumbers',jsonb_build_object(r.called[cardinality(r.called)]::text,jsonb_build_array(q.name)))); changed:=true;
    end if;
   else raise exception 'Invalid action';
  end case;
 end if;
 if changed then r.revision:=r.revision+1; update ninety_private.rooms set called=r.called,winners=r.winners,closed=r.closed,revision=r.revision where id=rid; end if;
 return jsonb_build_object('called',r.called,'winners',r.winners,'closed',r.closed or r.expires<=now(),'revision',r.revision)||case when host then '{}'::jsonb else jsonb_build_object('name',q.name,'ticket',q.ticket,'games',r.games,'prizes',r.prizes) end;
end; $$;


-- Source: ninety-v4.2/upgrade-v4.2.sql
-- Requires successful V4.1 migration. Finish active rooms first.

create table if not exists ninety_private.host_library (
 host_id uuid not null references auth.users(id) on delete cascade,
 kind text not null check(kind in ('team','template')),
 label text not null check(length(label) between 1 and 100),
 payload jsonb not null,
 primary key(host_id,kind,label)
);
alter table ninety_private.host_library enable row level security;
revoke all on ninety_private.host_library from public,anon,authenticated;

create or replace function public.ninety_join_v42(code text,invitation text) returns jsonb language plpgsql security definer set search_path='' as $$
declare r ninety_private.rooms%rowtype; q ninety_private.players%rowtype; uid uuid:=auth.uid();
begin
 if uid is null or not coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then raise exception 'Guest session required'; end if;
 if coalesce(code,'') !~ '^[0-9]{6}$' or coalesce(invitation,'') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'Invalid room or invitation'; end if;
 -- Serialize joins, resets and gameplay for this room. Do not transfer another player's seat.
 select * into r from ninety_private.rooms x where x.code=ninety_join_v42.code and x.expires>clock_timestamp() for update;
 if not found then raise exception 'Invalid or expired game code'; end if;
 select * into q from ninety_private.players x where x.room_id=r.id and x.token::text=lower(invitation) for update;
 if not found or q.encoded is null then raise exception 'Invalid or unpublished invitation'; end if;
 if q.guest_id is not null and q.guest_id<>uid then raise exception 'Invitation already used on another device. Ask the host to reset player access.'; end if;
 if r.closed and q.guest_id is distinct from uid then raise exception 'Room closed'; end if;
 if exists(select 1 from ninety_private.players x where x.room_id=r.id and x.guest_id=uid and x.phone<>q.phone) then
  raise exception 'NINETY_GUEST_ROOM_CONFLICT' using detail='This browser guest session already owns another seat in this room.';
 end if;
 update ninety_private.players x set guest_id=uid,seen_at=clock_timestamp() where x.room_id=r.id and x.phone=q.phone;
 return jsonb_build_object('room',r.id,'encoded',q.encoded);
end; $$;
create or replace function public.ninety_join(code text, invitation text) returns text language plpgsql security definer set search_path='' as $$
begin return public.ninety_join_v42(code,invitation)->>'encoded'; end; $$;
create or replace function public.ninety_reset_v42(rid uuid,player_phone text) returns text language plpgsql security definer set search_path='' as $$
declare r ninety_private.rooms%rowtype; newtoken uuid:=gen_random_uuid();
begin
 select * into r from ninety_private.rooms where id=rid for update;
 if not found or not public.ninety_is_host() or r.host_id<>auth.uid() or r.closed or r.expires<=now() then raise exception 'Room unavailable'; end if;
 update ninety_private.players x set token=newtoken,guest_id=null,seen_at=null,ready=false where x.room_id=rid and x.phone=player_phone;
 if not found then raise exception 'Player unavailable'; end if;
 return newtoken::text;
end; $$;


create or replace function ninety_private.pattern_req(t jsonb,typ text) returns int[] language plpgsql immutable set search_path='' as $$
declare a int[]; b int[]; c int[]; req int[];
begin
 select array_agg(v::int order by ord) into a from jsonb_array_elements_text(t->0) with ordinality x(v,ord) where v::int>0;
 select array_agg(v::int order by ord) into b from jsonb_array_elements_text(t->1) with ordinality x(v,ord) where v::int>0;
 select array_agg(v::int order by ord) into c from jsonb_array_elements_text(t->2) with ordinality x(v,ord) where v::int>0;
 req:=case typ when 'firstFive' then a||b||c when 'lucky7' then a||b||c when 'topLine' then a when 'middleLine' then b when 'bottomLine' then c when 'corners' then array[a[1],a[5],c[1],c[5]] when 'pyramid' then array[a[3]]||b[2:4]||c when 'railwayTrack' then a||c when 'fullHouse' then a||b||c when 'house1' then a||b||c when 'house2' then a||b||c when 'firstTwoLines' then a||b when 'lastTwoLines' then b||c when 'bullsEye' then array[b[3]] else null end;
 if typ in ('centerColumn','breakfast','lunch','dinner') then
  select array_agg(v::int) into req from jsonb_array_elements(t) r cross join lateral jsonb_array_elements_text(r.value) with ordinality x(v,col) where v::int>0 and (case typ when 'centerColumn' then col=5 when 'breakfast' then col between 1 and 3 when 'lunch' then col between 4 and 6 else col between 7 and 9 end);
 end if;
 return req;
end; $$;
create or replace function public.ninety_create_v42(p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; rid uuid; gmode text:=coalesce(p->'settings'->>'n41Game','classic'); coverage text:=coalesce(p->'settings'->>'n41Coverage','majority'); intro text:=coalesce(p->'settings'->>'n41Opening','on'); best int[]; target_low numeric; target_high numeric; players_count int;
begin
 if not public.ninety_is_host() then raise exception 'Host only'; end if;
 if gmode not in ('classic','smart') or coverage not in ('random','majority','inclusive','everyone') or intro not in ('on','off') then raise exception 'Invalid game rules'; end if;
 result:=public.ninety_create_v41(p);rid:=(result->>'room')::uuid;
 if gmode='smart' and coverage<>'random' then
  select count(*) into players_count from ninety_private.players q where q.room_id=rid;
  target_low:=case coverage when 'majority' then .60 when 'inclusive' then .80 else 1 end;
  target_high:=case coverage when 'majority' then .70 when 'inclusive' then .90 else 1 end;
  -- Score random candidate sequences by simulated prompt marking. Never expose predictions or deck.
  with req as materialized (
   select q.phone,g.value typ,ninety_private.pattern_req(q.ticket,g.value) nums
   from ninety_private.players q cross join ninety_private.rooms r cross join lateral jsonb_array_elements_text(r.games) g
   where q.room_id=rid and r.id=rid and (r.prizes->>g.value)::int>0
  ), candidates as materialized (
   select i, array_agg(n order by gen_random_uuid()) deck from generate_series(1,24) i cross join generate_series(1,90) n group by i
  ), positions as materialized (
   select c.i,array_agg(v.ord::int order by v.n) pos from candidates c cross join lateral unnest(c.deck) with ordinality v(n,ord) group by c.i
  ), finished as materialized (
   select z.i,r.phone,r.typ,(select case r.typ when 'firstFive' then (array_agg(z.pos[n] order by z.pos[n]))[5] when 'lucky7' then (array_agg(z.pos[n] order by z.pos[n]))[7] else max(z.pos[n]) end from unnest(r.nums) as u(n)) finish
   from positions z cross join req r where cardinality(r.nums)>0
  ), ranked as (
   select f.*,dense_rank() over(partition by i,typ order by finish) place from finished f where finish is not null
  ), score as (
   select i,count(distinct phone)::numeric/players_count ratio from ranked where (typ='house2' and place=2) or (typ<>'house2' and place=1) group by i
  ) select c.deck into best from candidates c left join score s using(i)
  order by greatest(target_low-coalesce(s.ratio,0),coalesce(s.ratio,0)-target_high,0),abs(coalesce(s.ratio,0)-(target_low+target_high)/2),c.i limit 1;
  if best is not null then update ninety_private.rooms set deck=best where id=rid; end if;
 end if;
 update ninety_private.rooms set settings=settings||jsonb_build_object('n41Game',gmode,'n41Coverage',coverage,'n41Opening',intro) where id=rid;
 return result;
end; $$;


-- Source: ninety-v4.3/upgrade-v4.3.sql
-- V4.3 requires V4.2. Finish active games before migrating.

alter table ninety_private.rooms add column if not exists paused boolean not null default false,
 add column if not exists outage_latched boolean not null default false,
 add column if not exists pause_requests jsonb not null default '[]',
 add column if not exists announcement jsonb,
 add column if not exists reactions jsonb not null default '{}',
 add column if not exists auto_seconds int not null default 0,
 add column if not exists next_call_at timestamptz,
 add column if not exists finale jsonb,
 add column if not exists host_ledger jsonb;
alter table ninety_private.players add column if not exists last_reaction timestamptz;
alter table ninety_private.rooms add column if not exists request_id text;
create unique index if not exists ninety_rooms_host_request_idx on ninety_private.rooms(host_id,request_id) where request_id is not null;
create or replace function public.ninety_create_v43(p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; rid uuid; audio text:=coalesce(p->'settings'->>'n43Audio','host'); auto_pause text:=coalesce(p->'settings'->>'n43AutoPause','off'); request_key text:=nullif(p->>'requestId',''); existing ninety_private.rooms%rowtype; tokens jsonb;
begin
 if not public.ninety_is_host() then raise exception 'Host only';end if;
 if audio not in ('host','players','everyone','silent') or auto_pause not in ('on','off') then raise exception 'Invalid live settings';end if;
 if request_key is not null then
  if length(request_key)>100 then raise exception 'Invalid room request ID';end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||':'||request_key,0));
  select * into existing from ninety_private.rooms r where r.host_id=auth.uid() and r.request_id=request_key;
  if found then
   if existing.closed or existing.expires<=clock_timestamp() then raise exception 'This game request is already closed. Create a fresh game.';end if;
   -- A retry must refer to the same roster, tickets, rules and prizes.
   if existing.games is distinct from p->'games' or existing.prizes is distinct from p->'prizes' or (select count(*) from ninety_private.players q where q.room_id=existing.id)<>jsonb_array_length(p->'players') or exists(select 1 from jsonb_array_elements(p->'players') as j(item) where not exists(select 1 from ninety_private.players q where q.room_id=existing.id and q.phone=j.item->>'phone' and q.name=j.item->>'name' and q.ticket=j.item->'ticket')) or exists(select 1 from jsonb_each_text(existing.settings) k where k.value is distinct from p->'settings'->>k.key) then raise exception 'This game request has different rules or players. Start a fresh game.';end if;
   select jsonb_object_agg(q.phone,q.token::text) into tokens from ninety_private.players q where q.room_id=existing.id;
   return jsonb_build_object('room',existing.id,'code',existing.code,'host','host','tokens',tokens,'published',not exists(select 1 from ninety_private.players q where q.room_id=existing.id and q.encoded is null));
  end if;
 end if;
 result:=public.ninety_create_v42(p);rid:=(result->>'room')::uuid;
 update ninety_private.rooms set settings=settings||jsonb_build_object('n43Audio',audio,'n43AutoPause',auto_pause) where id=rid;
 if request_key is not null then update ninety_private.rooms set request_id=request_key where id=rid;end if;
 return result;
end;$$;


create or replace function public.ninety_action(rid uuid, action text, invitation text, p jsonb default '{}'::jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare r ninety_private.rooms%rowtype; q ninety_private.players%rowtype; host boolean; typ text; n int; idx int; latest int; eligible boolean; changed boolean:=false; mode text; win text; delay_s int; roster jsonb; result jsonb; new_valid boolean:=false; pending_keys int[]; oldlist jsonb; nowtime timestamptz:=clock_timestamp();
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 select * into r from ninety_private.rooms where id=rid for update;
 if not found then raise exception 'Room not found'; end if;
 nowtime:=clock_timestamp();
 if r.protocol<>41 then return ninety_private.legacy_action(rid,action,invitation,p); end if;
 host:=public.ninety_is_host() and r.host_id=auth.uid() and invitation='host';
 if not host then
  if not coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then raise exception 'Guest session required'; end if;
  select * into q from ninety_private.players where room_id=rid and token::text=lower(invitation) for update;
  if not found or q.guest_id is distinct from auth.uid() then raise exception 'Invalid or already used invitation'; end if;
  if q.guest_id is null and (r.closed or r.expires<=nowtime) then raise exception 'Room closed'; end if;
  q.guest_id:=auth.uid(); q.seen_at:=nowtime;
  -- Pending marks are never valid and cannot be promoted by a later call.
  select coalesce(array_agg(key::int),'{}'::int[]) into pending_keys from jsonb_each_text(q.pending) where value::timestamptz<=nowtime;
  if cardinality(pending_keys)>0 then
   select coalesce(array_agg(v),'{}'::int[]) into q.marks from unnest(q.marks) v where not v=any(pending_keys);
   q.pending:=q.pending-array(select v::text from unnest(pending_keys) v); changed:=true;
  end if;
 end if;
 mode:=coalesce(r.settings->>'n41Validation','delayed'); win:=coalesce(r.settings->>'n41Window','anytime'); delay_s:=coalesce((r.settings->>'n41Delay')::int,3);
 latest:=r.called[cardinality(r.called)];
 -- Pause only once per continuous outage; an explicit resume is respected.
 if action='state' and host and not r.closed and r.expires>nowtime and r.started_at<=nowtime and coalesce(r.settings->>'n43AutoPause','off')='on' then
  if exists(select 1 from ninety_private.players x where x.room_id=rid and x.ready and x.seen_at<nowtime-interval '45 seconds') then
   if not r.outage_latched then r.outage_latched:=true;r.paused:=true;r.next_call_at:=null;changed:=true;end if;
  elsif r.outage_latched then r.outage_latched:=false;changed:=true;end if;
 end if;
 if action<>'state' then
  if r.closed or r.expires<=nowtime then raise exception 'Room closed or expired'; end if;
  case action
   when 'ready' then
    if host or r.started_at is not null then raise exception 'Lobby only'; end if;
    q.ready:=true; changed:=true;
   when 'start' then
    if not host then raise exception 'Host only'; end if;
    if r.started_at is null then
     if exists(select 1 from ninety_private.players x where x.room_id=rid and x.encoded is null) then raise exception 'Publish tickets first'; end if;
     if not coalesce((p->>'force')::boolean,false) and exists(select 1 from ninety_private.players x where x.room_id=rid and (x.guest_id is null or not x.ready or x.seen_at is null or x.seen_at<=nowtime-interval '15 seconds')) then raise exception 'Players still waiting'; end if;
     r.started_at:=nowtime+case when coalesce(r.settings->>'n41Opening','off')='on' then interval '12 seconds' else interval '0 seconds' end; changed:=true;
    end if;
   when 'pause' then
    if not host or r.started_at is null then raise exception 'Host only during game'; end if;
    r.paused:=true;r.next_call_at:=null;changed:=true;
   when 'resume' then
    if not host or r.started_at is null then raise exception 'Host only during game'; end if;
    r.paused:=false;r.pause_requests:='[]'::jsonb;r.next_call_at:=null;r.auto_seconds:=0;changed:=true;
   when 'pause_request' then
    if host or r.started_at is null then raise exception 'Player only during game'; end if;
    if not r.pause_requests ? q.name then r.pause_requests:=r.pause_requests||jsonb_build_array(q.name);changed:=true;end if;
   when 'announcement' then
    if not host or length(trim(coalesce(p->>'text',''))) not between 1 and 240 then raise exception 'Invalid announcement'; end if;
    r.announcement:=jsonb_build_object('text',trim(p->>'text'),'at',nowtime);changed:=true;
   when 'reaction' then
    if host or r.started_at is null or coalesce(p->>'emoji','') not in ('👏','😂','🎉','❤️','🙌','😮') then raise exception 'Invalid reaction'; end if;
    if q.last_reaction is null or q.last_reaction<nowtime-interval '2 seconds' then
     q.last_reaction:=nowtime;
     r.reactions:=jsonb_set(r.reactions,array[p->>'emoji'],to_jsonb(coalesce((r.reactions->>(p->>'emoji'))::bigint,0)+1),true);changed:=true;
    end if;
   when 'schedule' then
    if not host or r.started_at is null or r.paused then raise exception 'Game unavailable'; end if;
    if coalesce(p->>'seconds','') !~ '^[0-9]{1,3}$' or (p->>'seconds')::int>120 then raise exception 'Invalid interval';end if;
    r.auto_seconds:=(p->>'seconds')::int;r.next_call_at:=case when r.auto_seconds>0 then nowtime+make_interval(secs=>r.auto_seconds) else null end;changed:=true;
   when 'draw' then
    if not host then raise exception 'Host only'; end if;
    if r.started_at is null or nowtime<r.started_at then raise exception 'Wait for the opening countdown'; end if;
    if r.paused then raise exception 'Game paused';end if;
    if cardinality(r.called)>=90 then raise exception 'All numbers called'; end if;
    r.called:=array_append(r.called,r.deck[cardinality(r.called)+1]);r.next_call_at:=case when r.auto_seconds>0 and cardinality(r.called)<90 then nowtime+make_interval(secs=>r.auto_seconds) else null end; changed:=true;
   when 'close' then
    if not host then raise exception 'Host only'; end if; r.closed:=true;r.next_call_at:=null; changed:=true;
   when 'mark' then
    if host or r.paused or r.started_at is null or nowtime<r.started_at then raise exception 'Game not started'; end if;
    if coalesce(p->>'number','') !~ '^[0-9]{1,2}$' then raise exception 'Invalid number'; end if;
    n:=(p->>'number')::int;
    if n<1 or not exists(select 1 from jsonb_array_elements(q.ticket) rr cross join lateral jsonb_array_elements_text(rr.value) v where v.value::int=n) then raise exception 'Number not on ticket'; end if;
    if not (p ? 'marked') or jsonb_typeof(p->'marked')<>'boolean' then raise exception 'Invalid marking action'; end if;
    if not (p->>'marked')::boolean then
     q.marks:=array_remove(q.marks,n);q.valid_marks:=array_remove(q.valid_marks,n);q.pending:=q.pending-n::text;changed:=true;
    elsif not n=any(q.marks) then
     idx:=array_position(r.called,n);
     eligible:=idx is not null and (win='anytime' or win='recent' and idx>cardinality(r.called)-3 or win='current' and idx=cardinality(r.called));
     if eligible then q.marks:=array_append(q.marks,n);q.valid_marks:=array_append(q.valid_marks,n);new_valid:=true;changed:=true;
     elsif q.blocked_until is null or q.blocked_until<=nowtime then
      select coalesce(array_agg(v),'{}'::timestamptz[]) into q.invalid_times from unnest(q.invalid_times) v where v>nowtime-interval '2 seconds';
      q.invalid_times:=array_append(q.invalid_times,nowtime);
      if cardinality(q.invalid_times)>=5 then q.blocked_until:=nowtime+interval '3 seconds'; end if;
      if mode<>'instant' then q.marks:=array_append(q.marks,n); if mode='delayed' then q.pending:=q.pending||jsonb_build_object(n::text,nowtime+make_interval(secs=>delay_s)); end if; changed:=true; end if;
     end if;
    end if;
    -- Automatic pattern evaluation from confirmed marks, not client-supplied claims.
    if latest is not null and new_valid then
     for typ in select value from jsonb_array_elements_text(r.games) order by case value when 'house1' then 0 when 'house2' then 2 else 1 end loop
      if not ninety_private.won(q.ticket,q.valid_marks,typ) then continue; end if;
      if typ='house2' and (not r.winners ? 'house1' or r.winners->'house1'->'list' ? q.name or r.winners->'house1'->'winningNumbers' ? latest::text) then continue; end if;
      if not r.winners ? typ then
       r.winners:=r.winners||jsonb_build_object(typ,jsonb_build_object('list',jsonb_build_array(q.name),'winningNumbers',jsonb_build_object(latest::text,jsonb_build_array(q.name))));changed:=true;
      elsif r.winners->typ->'winningNumbers' ? latest::text and not (r.winners->typ->'list' ? q.name) then
       oldlist:=r.winners->typ->'list'||jsonb_build_array(q.name);
       r.winners:=jsonb_set(jsonb_set(r.winners,array[typ,'list'],oldlist),array[typ,'winningNumbers',latest::text],oldlist);changed:=true;
      end if;
     end loop;
    end if;
   when 'claim' then raise exception 'Automatic verification enabled; update your client';
   else raise exception 'Invalid action';
  end case;
 end if;
 if not host then update ninety_private.players set guest_id=q.guest_id,seen_at=q.seen_at,ready=q.ready,marks=q.marks,valid_marks=q.valid_marks,pending=q.pending,invalid_times=q.invalid_times,blocked_until=q.blocked_until,last_reaction=q.last_reaction where room_id=rid and phone=q.phone; end if;
 if changed then r.revision:=r.revision+1; update ninety_private.rooms set called=r.called,winners=r.winners,closed=r.closed,revision=r.revision,started_at=r.started_at,paused=r.paused,outage_latched=r.outage_latched,pause_requests=r.pause_requests,announcement=r.announcement,reactions=r.reactions,auto_seconds=r.auto_seconds,next_call_at=r.next_call_at where id=rid; end if;
 select coalesce(jsonb_agg(jsonb_build_object('name',x.name,'joined',x.guest_id is not null,'ready',x.ready,'online',coalesce(x.seen_at>nowtime-interval '15 seconds',false),'status',case when x.guest_id is null then 'Not joined' when x.seen_at is null or x.seen_at<nowtime-interval '45 seconds' then 'Offline' when x.seen_at<nowtime-interval '15 seconds' then 'Reconnecting' when r.started_at is not null then 'Online' when x.ready then 'Ready' else 'Joined' end) order by x.name),'[]'::jsonb) into roster from ninety_private.players x where x.room_id=rid;
 result:=jsonb_build_object('protocol',41,'room',rid,'called',r.called,'winners',r.winners,'closed',r.closed or r.expires<=nowtime,'revision',r.revision,'startedAt',r.started_at,'settings',r.settings,'roster',roster,'serverNow',nowtime,'paused',r.paused,'announcement',r.announcement,'reactions',r.reactions,'nextCallAt',r.next_call_at,'finale',r.finale);
 if host then result:=result||jsonb_build_object('pauseRequests',r.pause_requests);end if;
 if not host then result:=result||jsonb_build_object('name',q.name,'ticket',q.ticket,'games',r.games,'prizes',r.prizes,'marks',q.marks,'ready',q.ready); end if;
 return result;
end; $$;


create or replace function public.ninety_finish_v43(rid uuid, snapshot jsonb, ledger jsonb) returns boolean language plpgsql security definer set search_path='' as $$
declare r ninety_private.rooms%rowtype; clean jsonb; amounts boolean; rows jsonb; podium jsonb; highlights jsonb;
begin
 select * into r from ninety_private.rooms where id=rid for update;
 if not found or not public.ninety_is_host() or r.host_id<>auth.uid() or not r.closed then raise exception 'Close room first';end if;
 if r.finale is not null then return true;end if;
 if snapshot is null or pg_column_size(snapshot)>100000 or jsonb_typeof(snapshot->'rows') is distinct from 'array' or ledger is null or pg_column_size(ledger)>500000 then raise exception 'Invalid results';end if;
 if jsonb_typeof(ledger->'rows') is distinct from 'array' then raise exception 'Invalid settlement rows';end if;
 if exists (select 1 from ninety_private.players x where x.room_id=rid and coalesce((select (z.value->>'main')::numeric from jsonb_array_elements(ledger->'rows') z where z.value->>'name'=x.name limit 1),-1) <> coalesce((select sum(floor((r.prizes->>w.key)::numeric/jsonb_array_length(w.value->'list'))+case when t.ord<=mod((r.prizes->>w.key)::numeric,jsonb_array_length(w.value->'list')) then 1 else 0 end) from jsonb_each(r.winners) w cross join lateral jsonb_array_elements_text(w.value->'list') with ordinality t(name,ord) where t.name=x.name),0)) then raise exception 'Tambola ledger does not match server verified awards';end if;
 amounts:=coalesce((snapshot->>'amounts')::boolean,false);
 select coalesce(jsonb_agg(case when amounts then jsonb_build_object('name',x.name,'total',(coalesce((a->>'main')::numeric,0)+coalesce((a->>'special')::numeric,0)+coalesce((a->>'mini')::numeric,0)),'main',coalesce((a->>'main')::numeric,0),'special',coalesce((a->>'special')::numeric,0),'mini',coalesce((a->>'mini')::numeric,0)) else jsonb_build_object('name',x.name) end order by (coalesce((a->>'main')::numeric,0)+coalesce((a->>'special')::numeric,0)+coalesce((a->>'mini')::numeric,0)) desc,x.name),'[]') into rows
 from ninety_private.players x left join lateral (select z.value a from jsonb_array_elements(ledger->'rows') z where z.value->>'name'=x.name limit 1) y on true where x.room_id=rid;
 podium:='[]';if amounts and jsonb_array_length(coalesce(snapshot->'podium','[]'))>0 then select coalesce(jsonb_agg(v),'[]') into podium from (select v from jsonb_array_elements(rows) v where (v->>'total')::numeric>0 limit 3) z;end if;
 -- only official pattern labels and server winner names; secondary amounts are host-reviewed.
 select coalesce(jsonb_agg(jsonb_build_object('label',k,'names',v->'list')),'[]') into highlights from jsonb_each(r.winners) x(k,v);
 if jsonb_array_length(coalesce(snapshot->'highlights','[]'))=0 then highlights:='[]';end if;
 clean:=jsonb_build_object('v',1,'occasion',left(coalesce(snapshot->>'occasion','Family Game Night'),80),'tagline',left(coalesce(snapshot->>'tagline','Good company. Great luck.'),120),'called',cardinality(r.called),'players',jsonb_array_length(rows),'winners',coalesce((snapshot->>'winners')::int,0),'rows',rows,'podium',podium,'highlights',highlights,'amounts',amounts,'at',extract(epoch from clock_timestamp())*1000,'pool',case when amounts then snapshot->'pool' else null end,'payouts',case when amounts then snapshot->'payouts' else null end);
 update ninety_private.rooms set finale=clean,host_ledger=ledger,revision=revision+1 where id=rid;return true;
end;$$;
create or replace function public.ninety_history_v43() returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not public.ninety_is_host() then raise exception 'Host only';end if;
 return (select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select id,code,started_at,closed,cardinality(called) as calls,finale,settings->>'n41Game' as mode from ninety_private.rooms where host_id=auth.uid() order by expires desc limit 100)x);
end;$$;
create or replace function public.ninety_ledger_v43(rid uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not public.ninety_is_host() then raise exception 'Host only';end if;
 return (select host_ledger from ninety_private.rooms where id=rid and host_id=auth.uid());
end;$$;


create or replace function public.ninety_stats_v43() returns jsonb language plpgsql security definer set search_path='' as $$
declare played int; awards int; houses int;
begin
 if auth.uid() is null or not coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then raise exception 'Guest only';end if;
 select count(*) into played from ninety_private.players p join ninety_private.rooms r on r.id=p.room_id where p.guest_id=auth.uid() and r.started_at<=now() and r.finale is not null;
 select count(*),count(*) filter(where k in ('fullHouse','house1','house2')) into awards,houses from ninety_private.players p join ninety_private.rooms r on r.id=p.room_id cross join lateral jsonb_each(r.winners) x(k,v) where p.guest_id=auth.uid() and r.finale is not null and v->'list' ? p.name;
 return jsonb_build_object('games',played,'patterns',awards,'houses',houses);
end;$$;


-- Source: ninety-v4.3.3/upgrade-v4.3.3.sql

-- Library table defined above.
alter table ninety_private.host_library enable row level security;
revoke all on ninety_private.host_library from public,anon,authenticated;
create or replace function public.ninety_library_v42(op text,kind text,label text,payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); result jsonb; v_op text:=$1; v_kind text:=$2; v_label text:=$3; v_payload jsonb:=$4;
begin
 if not public.ninety_is_host() then raise exception 'Host only'; end if;
 if v_op='list' then select coalesce(jsonb_agg(jsonb_build_object('kind',l.kind,'label',l.label,'payload',l.payload) order by l.kind,l.label),'[]'::jsonb) into result from ninety_private.host_library l where l.host_id=uid; return result; end if;
 if v_kind not in ('team','template') or length(trim(v_label)) not between 1 and 100 then raise exception 'Invalid library item'; end if;
 if v_op='save' then
  if v_payload is null or pg_column_size(v_payload)>1000000 or (v_kind='team' and jsonb_typeof(v_payload)<>'array') or (v_kind='template' and jsonb_typeof(v_payload)<>'object') then raise exception 'Invalid library payload'; end if;
  if (select count(*) from ninety_private.host_library l where l.host_id=uid)>=200 and not exists(select 1 from ninety_private.host_library l where l.host_id=uid and l.kind=v_kind and l.label=v_label) then raise exception 'Library full'; end if;
  insert into ninety_private.host_library as l(host_id,kind,label,payload) values(uid,v_kind,v_label,v_payload) on conflict on constraint host_library_pkey do update set payload=excluded.payload;
 elsif v_op='delete' then delete from ninety_private.host_library l where l.host_id=uid and l.kind=v_kind and l.label=v_label;
 elsif v_op='rename' then
  if jsonb_typeof(v_payload)<>'string' or length(trim(v_payload#>>'{}')) not between 1 and 100 then raise exception 'Invalid name'; end if;
  update ninety_private.host_library l set label=v_payload#>>'{}' where l.host_id=uid and l.kind=v_kind and l.label=v_label;
 else raise exception 'Invalid library action'; end if;
 return 'true'::jsonb;
end; $$;


create or replace function public.ninety_health_v435() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('release','4.3.5','ready',
  to_regclass('ninety_private.host_library') is not null
  and to_regprocedure('public.ninety_create_v43(jsonb)') is not null
  and to_regprocedure('public.ninety_create_v42(jsonb)') is not null
  and to_regprocedure('public.ninety_create_v41(jsonb)') is not null
  and to_regprocedure('public.ninety_join_v42(text,text)') is not null
  and to_regprocedure('public.ninety_action(uuid,text,text,jsonb)') is not null
  and to_regprocedure('public.ninety_publish(uuid,jsonb)') is not null
  and to_regprocedure('public.ninety_reset_v42(uuid,text)') is not null
  and to_regprocedure('public.ninety_library_v42(text,text,text,jsonb)') is not null
  and to_regprocedure('public.ninety_finish_v43(uuid,jsonb,jsonb)') is not null
  and to_regprocedure('public.ninety_history_v43()') is not null
  and to_regprocedure('public.ninety_ledger_v43(uuid)') is not null
  and to_regprocedure('public.ninety_stats_v43()') is not null
  and exists(select 1 from pg_constraint where conrelid='ninety_private.players'::regclass and conname='players_room_id_guest_id_key' and contype='u')
  and not exists(select 1 from (values ('rooms','settings'),('rooms','started_at'),('rooms','finale'),('rooms','host_ledger'),('rooms','request_id'),('players','guest_id'),('players','ready'),('players','seen_at'),('players','valid_marks'),('players','marks'),('players','pending'),('players','last_reaction')) v(tbl,col) where not exists(select 1 from information_schema.columns c where c.table_schema='ninety_private' and c.table_name=v.tbl and c.column_name=v.col))
  and (select count(*)=4 and bool_and(c.relrowsecurity) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='ninety_private' and c.relname in ('hosts','rooms','players','host_library')));
$$;

-- Permissions applied once all functions exist.
revoke all on all functions in schema ninety_private from public, anon, authenticated;
revoke all on function
 public.ninety_is_host(),
 public.ninety_create(jsonb),
 public.ninety_create_v41(jsonb),
 public.ninety_create_v42(jsonb),
 public.ninety_create_v43(jsonb),
 public.ninety_publish(uuid,jsonb),
 public.ninety_join(text,text),
 public.ninety_join_v42(text,text),
 public.ninety_action(uuid,text,text,jsonb),
 public.ninety_reset_v42(uuid,text),
 public.ninety_library_v42(text,text,text,jsonb),
 public.ninety_finish_v43(uuid,jsonb,jsonb),
 public.ninety_history_v43(),
 public.ninety_ledger_v43(uuid),
 public.ninety_stats_v43(),
 public.ninety_health_v435()
 from public, anon, authenticated;
grant execute on function
 public.ninety_is_host(),
 public.ninety_create(jsonb),
 public.ninety_create_v41(jsonb),
 public.ninety_create_v42(jsonb),
 public.ninety_create_v43(jsonb),
 public.ninety_publish(uuid,jsonb),
 public.ninety_join(text,text),
 public.ninety_join_v42(text,text),
 public.ninety_action(uuid,text,text,jsonb),
 public.ninety_reset_v42(uuid,text),
 public.ninety_library_v42(text,text,text,jsonb),
 public.ninety_finish_v43(uuid,jsonb,jsonb),
 public.ninety_history_v43(),
 public.ninety_ledger_v43(uuid),
 public.ninety_stats_v43(),
 public.ninety_health_v435()
 to authenticated;
-- Older client create/join RPCs retained for compatibility; all join paths use the same seat checks.
DO $$ BEGIN
 IF NOT coalesce((public.ninety_health_v435()->>'ready')::boolean,false) THEN RAISE EXCEPTION 'NINETY schema readiness check failed'; END IF;
END $$;
NOTIFY pgrst, 'reload schema';
SELECT public.ninety_health_v435() AS ninety_schema;

-- ===== 02: upgrade-v4.3.7.sql =====
-- Refuse an incomplete previous setup rather than install a partially working release.
do $$ begin
 if to_regprocedure('public.ninety_health_v435()') is null then raise exception 'Run the consolidated V4.3.5 setup/repair SQL first';end if;
 if (public.ninety_health_v435()->>'ready') is distinct from 'true' then raise exception 'Previous database setup incomplete: run the V4.3.5 repair first';end if;
end;$$;
-- Requires the consolidated V4.3.5 setup. Keep all existing host and library records.
alter table ninety_private.rooms add column if not exists completed_at timestamptz;
alter table ninety_private.rooms add column if not exists cancelled_at timestamptz;
update ninety_private.rooms set completed_at=clock_timestamp() where finale is not null and completed_at is null;
create or replace function public.ninety_complete_v437(rid uuid,snapshot jsonb,ledger jsonb,show_finale boolean default true) returns boolean language plpgsql security definer set search_path='' as $$
declare r ninety_private.rooms%rowtype;
begin
 if not public.ninety_is_host() then raise exception 'Host only';end if;
 select * into r from ninety_private.rooms where id=rid and host_id=auth.uid() for update;
 if not found then raise exception 'Room not found';end if;
 if r.cancelled_at is not null then raise exception 'Room cancelled';end if;
 if r.completed_at is not null then return true;end if;
 if not r.closed then
  if r.expires>clock_timestamp() then raise exception 'Close room first';end if;
  update ninety_private.rooms set closed=true,next_call_at=null,revision=revision+1 where id=rid;
 end if;
 perform public.ninety_finish_v43(rid,snapshot,ledger);
 update ninety_private.rooms set completed_at=clock_timestamp(),paused=false,next_call_at=null,finale=case when show_finale then finale else null end,revision=revision+1 where id=rid;
 return true;
end;$$;
create or replace function public.ninety_cancel_v437(rid uuid) returns boolean language plpgsql security definer set search_path='' as $$
declare r ninety_private.rooms%rowtype;
begin
 if not public.ninety_is_host() then raise exception 'Host only';end if;
 select * into r from ninety_private.rooms where id=rid and host_id=auth.uid() for update;
 if not found then raise exception 'Room not found';end if;
 if r.completed_at is not null or r.finale is not null then raise exception 'Completed games cannot be cancelled';end if;
 if r.cancelled_at is not null then return true;end if;
 update ninety_private.rooms set cancelled_at=clock_timestamp(),closed=true,paused=false,next_call_at=null,revision=revision+1 where id=rid;
 return true;
end;$$;
create or replace function public.ninety_history_v437() returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not public.ninety_is_host() then raise exception 'Host only';end if;
 return (select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (select id,code,started_at,closed,cardinality(called) as calls,finale,host_ledger is not null as has_ledger,settings->>'n41Game' as mode,case when cancelled_at is not null then 'Cancelled' when completed_at is not null or finale is not null then 'Completed' when closed then 'Finalising' when expires<=clock_timestamp() then 'Expired' when started_at is null then 'Waiting' when paused then 'Paused' else 'Active' end as status from ninety_private.rooms where host_id=auth.uid() order by expires desc limit 100)x);
end;$$;
-- Reauthenticate through Supabase Auth, never send the password to a database RPC.
create table if not exists ninety_private.purge_challenges(
 host_id uuid primary key references auth.users(id) on delete cascade,
 nonce uuid not null, old_session text not null, created_at timestamptz not null);
alter table ninety_private.purge_challenges enable row level security;
revoke all on ninety_private.purge_challenges from public,anon,authenticated;
create or replace function public.ninety_purge_challenge_v437() returns uuid language plpgsql security definer set search_path='' as $$
declare n uuid:=gen_random_uuid(); old_sid text:=auth.jwt()->>'session_id';
begin
 if not public.ninety_is_host() or old_sid is null or old_sid='' then raise exception 'Host session required';end if;
 insert into ninety_private.purge_challenges(host_id,nonce,old_session,created_at) values(auth.uid(),n,old_sid,clock_timestamp())
 on conflict(host_id) do update set nonce=excluded.nonce,old_session=excluded.old_session,created_at=excluded.created_at;
 return n;
end;$$;
create or replace function public.ninety_purge_history_v437(challenge uuid,confirmation text,include_unclosed boolean default false) returns integer language plpgsql security definer set search_path='' as $$
declare c ninety_private.purge_challenges%rowtype; sid text:=auth.jwt()->>'session_id'; n integer;
begin
 if not public.ninety_is_host() then raise exception 'Host only';end if;
 if confirmation is distinct from 'DELETE HISTORY' then raise exception 'Confirmation required';end if;
 select * into c from ninety_private.purge_challenges where host_id=auth.uid() for update;
 if not found or c.nonce is distinct from challenge or c.created_at<clock_timestamp()-interval '2 minutes' or sid is null or sid='' or sid=c.old_session then raise exception 'Fresh password login required';end if;
 if not exists(select 1 from jsonb_array_elements(coalesce(auth.jwt()->'amr','[]'::jsonb)) a where a->>'method'='password' and (a->>'timestamp')::numeric>=floor(extract(epoch from c.created_at)) and (a->>'timestamp')::numeric<=extract(epoch from clock_timestamp())+5) then raise exception 'Fresh password login required';end if;
 -- Scoped to this authorised host. No TRUNCATE, no deleting accounts or saved presets.
 delete from ninety_private.rooms where host_id=auth.uid() and (coalesce(include_unclosed,false) or completed_at is not null or cancelled_at is not null or finale is not null);
 get diagnostics n=row_count;
 delete from ninety_private.purge_challenges where host_id=auth.uid();
 return n;
end;$$;
revoke all on function public.ninety_complete_v437(uuid,jsonb,jsonb,boolean),public.ninety_cancel_v437(uuid),public.ninety_history_v437(),public.ninety_purge_challenge_v437(),public.ninety_purge_history_v437(uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.ninety_complete_v437(uuid,jsonb,jsonb,boolean),public.ninety_cancel_v437(uuid),public.ninety_history_v437(),public.ninety_purge_challenge_v437(),public.ninety_purge_history_v437(uuid,text,boolean) to authenticated;
notify pgrst,'reload schema';
select to_regprocedure('public.ninety_history_v437()') is not null as history_ready,to_regprocedure('public.ninety_complete_v437(uuid,jsonb,jsonb,boolean)') is not null as closure_ready,to_regprocedure('public.ninety_purge_history_v437(uuid,text,boolean)') is not null as purge_ready,to_regprocedure('public.ninety_purge_challenge_v437()') is not null as password_challenge_ready;

-- ===== 03: upgrade-v4.3.9.sql =====
do $$ begin if to_regprocedure('public.ninety_complete_v437(uuid,jsonb,jsonb,boolean)') is null then raise exception 'Install V4.3.7 migration first';end if;end;$$;
alter table ninety_private.rooms add column if not exists reaction_events jsonb not null default '[]'::jsonb;
create or replace function public.ninety_create_v43(p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; rid uuid; audio text:=coalesce(p->'settings'->>'n43Audio','host'); auto_pause text:=coalesce(p->'settings'->>'n43AutoPause','off'); request_key text:=nullif(p->>'requestId',''); existing ninety_private.rooms%rowtype; tokens jsonb;
begin
 if not public.ninety_is_host() then raise exception 'Host only';end if;
 if audio not in ('host','players','everyone','silent') or auto_pause not in ('on','off') then raise exception 'Invalid live settings';end if;
 if request_key is not null then
  if length(request_key)>100 then raise exception 'Invalid room request ID';end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||':'||request_key,0));
  select * into existing from ninety_private.rooms r where r.host_id=auth.uid() and r.request_id=request_key;
  if found then
   if existing.closed or existing.expires<=clock_timestamp() then raise exception 'This game request is already closed. Create a fresh game.';end if;
   -- A retry must refer to the same roster, tickets, rules and prizes.
   if existing.games is distinct from p->'games' or existing.prizes is distinct from p->'prizes' or (select count(*) from ninety_private.players q where q.room_id=existing.id)<>jsonb_array_length(p->'players') or exists(select 1 from jsonb_array_elements(p->'players') as j(item) where not exists(select 1 from ninety_private.players q where q.room_id=existing.id and q.phone=j.item->>'phone' and q.name=j.item->>'name' and q.ticket=j.item->'ticket')) or exists(select 1 from jsonb_each_text(existing.settings) k where k.value is distinct from p->'settings'->>k.key) then raise exception 'This game request has different rules or players. Start a fresh game.';end if;
   select jsonb_object_agg(q.phone,q.token::text) into tokens from ninety_private.players q where q.room_id=existing.id;
   return jsonb_build_object('room',existing.id,'code',existing.code,'host','host','tokens',tokens,'published',not exists(select 1 from ninety_private.players q where q.room_id=existing.id and q.encoded is null));
  end if;
 end if;
 result:=public.ninety_create_v42(p);rid:=(result->>'room')::uuid;
 update ninety_private.rooms set settings=settings||jsonb_build_object('n43Audio',audio,'n43AutoPause',auto_pause,'notificationTheme',case when p->'settings'->>'notificationTheme' in ('default','neon','royal','aurora','matrix','obsidian','sunrise') then p->'settings'->>'notificationTheme' else 'default' end,'adminPopupDuration',case when coalesce(p->'settings'->>'adminPopupDuration','') ~ '^([1-9]|[12][0-9]|30)$' then p->'settings'->>'adminPopupDuration' else '5' end,'playerPopupDuration',case when coalesce(p->'settings'->>'playerPopupDuration','') ~ '^([1-9]|[12][0-9]|30)$' then p->'settings'->>'playerPopupDuration' else '5' end) where id=rid;
 if request_key is not null then update ninety_private.rooms set request_id=request_key where id=rid;end if;
 return result;
end;$$;


create or replace function public.ninety_action(rid uuid, action text, invitation text, p jsonb default '{}'::jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare r ninety_private.rooms%rowtype; q ninety_private.players%rowtype; host boolean; typ text; n int; idx int; latest int; eligible boolean; changed boolean:=false; mode text; win text; delay_s int; roster jsonb; result jsonb; new_valid boolean:=false; pending_keys int[]; oldlist jsonb; nowtime timestamptz:=clock_timestamp();
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 select * into r from ninety_private.rooms where id=rid for update;
 if not found then raise exception 'Room not found'; end if;
 nowtime:=clock_timestamp();
 if r.protocol<>41 then return ninety_private.legacy_action(rid,action,invitation,p); end if;
 host:=public.ninety_is_host() and r.host_id=auth.uid() and invitation='host';
 if not host then
  if not coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then raise exception 'Guest session required'; end if;
  select * into q from ninety_private.players where room_id=rid and token::text=lower(invitation) for update;
  if not found or q.guest_id is distinct from auth.uid() then raise exception 'Invalid or already used invitation'; end if;
  if q.guest_id is null and (r.closed or r.expires<=nowtime) then raise exception 'Room closed'; end if;
  q.guest_id:=auth.uid(); q.seen_at:=nowtime;
  -- Pending marks are never valid and cannot be promoted by a later call.
  select coalesce(array_agg(key::int),'{}'::int[]) into pending_keys from jsonb_each_text(q.pending) where value::timestamptz<=nowtime;
  if cardinality(pending_keys)>0 then
   select coalesce(array_agg(v),'{}'::int[]) into q.marks from unnest(q.marks) v where not v=any(pending_keys);
   q.pending:=q.pending-array(select v::text from unnest(pending_keys) v); changed:=true;
  end if;
 end if;
 mode:=coalesce(r.settings->>'n41Validation','delayed'); win:=coalesce(r.settings->>'n41Window','anytime'); delay_s:=coalesce((r.settings->>'n41Delay')::int,3);
 latest:=r.called[cardinality(r.called)];
 -- Pause only once per continuous outage; an explicit resume is respected.
 if action='state' and host and not r.closed and r.expires>nowtime and r.started_at<=nowtime and coalesce(r.settings->>'n43AutoPause','off')='on' then
  if exists(select 1 from ninety_private.players x where x.room_id=rid and x.ready and x.seen_at<nowtime-interval '45 seconds') then
   if not r.outage_latched then r.outage_latched:=true;r.paused:=true;r.next_call_at:=null;changed:=true;end if;
  elsif r.outage_latched then r.outage_latched:=false;changed:=true;end if;
 end if;
 if action<>'state' then
  if r.closed or r.expires<=nowtime then raise exception 'Room closed or expired'; end if;
  case action
   when 'ready' then
    if host or r.started_at is not null then raise exception 'Lobby only'; end if;
    q.ready:=true; changed:=true;
   when 'start' then
    if not host then raise exception 'Host only'; end if;
    if r.started_at is null then
     if exists(select 1 from ninety_private.players x where x.room_id=rid and x.encoded is null) then raise exception 'Publish tickets first'; end if;
     if not coalesce((p->>'force')::boolean,false) and exists(select 1 from ninety_private.players x where x.room_id=rid and (x.guest_id is null or not x.ready or x.seen_at is null or x.seen_at<=nowtime-interval '15 seconds')) then raise exception 'Players still waiting'; end if;
     r.started_at:=nowtime+case when coalesce(r.settings->>'n41Opening','off')='on' then interval '12 seconds' else interval '0 seconds' end; changed:=true;
    end if;
   when 'pause' then
    if not host or r.started_at is null then raise exception 'Host only during game'; end if;
    r.paused:=true;r.next_call_at:=null;changed:=true;
   when 'resume' then
    if not host or r.started_at is null then raise exception 'Host only during game'; end if;
    r.paused:=false;r.pause_requests:='[]'::jsonb;r.next_call_at:=null;r.auto_seconds:=0;changed:=true;
   when 'pause_request' then
    if host or r.started_at is null then raise exception 'Player only during game'; end if;
    if not r.pause_requests ? q.name then r.pause_requests:=r.pause_requests||jsonb_build_array(q.name);changed:=true;end if;
   when 'announcement' then
    if not host or length(trim(coalesce(p->>'text',''))) not between 1 and 240 then raise exception 'Invalid announcement'; end if;
    r.announcement:=jsonb_build_object('text',trim(p->>'text'),'at',nowtime);changed:=true;
   when 'reaction' then
    if host or r.started_at is null or coalesce(p->>'emoji','') not in ('👏','😂','🎉','❤️','🙌','😮') then raise exception 'Invalid reaction'; end if;
    if q.last_reaction is null or q.last_reaction<nowtime-interval '2 seconds' then
     q.last_reaction:=nowtime;
     r.reaction_events:=r.reaction_events||jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'name',q.name,'emoji',p->>'emoji','at',nowtime));
     if jsonb_array_length(r.reaction_events)>60 then r.reaction_events:=r.reaction_events-0;end if;
     r.reactions:=jsonb_set(r.reactions,array[p->>'emoji'],to_jsonb(coalesce((r.reactions->>(p->>'emoji'))::bigint,0)+1),true);changed:=true;
    end if;
   when 'schedule' then
    if not host or r.started_at is null or r.paused then raise exception 'Game unavailable'; end if;
    if coalesce(p->>'seconds','') !~ '^[0-9]{1,3}$' or (p->>'seconds')::int>120 then raise exception 'Invalid interval';end if;
    r.auto_seconds:=(p->>'seconds')::int;r.next_call_at:=case when r.auto_seconds>0 then nowtime+make_interval(secs=>r.auto_seconds) else null end;changed:=true;
   when 'draw' then
    if not host then raise exception 'Host only'; end if;
    if r.started_at is null or nowtime<r.started_at then raise exception 'Wait for the opening countdown'; end if;
    if r.paused then raise exception 'Game paused';end if;
    if cardinality(r.called)>=90 then raise exception 'All numbers called'; end if;
    r.called:=array_append(r.called,r.deck[cardinality(r.called)+1]);r.next_call_at:=case when r.auto_seconds>0 and cardinality(r.called)<90 then nowtime+make_interval(secs=>r.auto_seconds) else null end; changed:=true;
   when 'close' then
    if not host then raise exception 'Host only'; end if; r.closed:=true;r.next_call_at:=null; changed:=true;
   when 'mark' then
    if host or r.paused or r.started_at is null or nowtime<r.started_at then raise exception 'Game not started'; end if;
    if coalesce(p->>'number','') !~ '^[0-9]{1,2}$' then raise exception 'Invalid number'; end if;
    n:=(p->>'number')::int;
    if n<1 or not exists(select 1 from jsonb_array_elements(q.ticket) rr cross join lateral jsonb_array_elements_text(rr.value) v where v.value::int=n) then raise exception 'Number not on ticket'; end if;
    if not (p ? 'marked') or jsonb_typeof(p->'marked')<>'boolean' then raise exception 'Invalid marking action'; end if;
    if not (p->>'marked')::boolean then
     q.marks:=array_remove(q.marks,n);q.valid_marks:=array_remove(q.valid_marks,n);q.pending:=q.pending-n::text;changed:=true;
    elsif not n=any(q.marks) then
     idx:=array_position(r.called,n);
     eligible:=idx is not null and (win='anytime' or win='recent' and idx>cardinality(r.called)-3 or win='current' and idx=cardinality(r.called));
     if eligible then q.marks:=array_append(q.marks,n);q.valid_marks:=array_append(q.valid_marks,n);new_valid:=true;changed:=true;
     elsif q.blocked_until is null or q.blocked_until<=nowtime then
      select coalesce(array_agg(v),'{}'::timestamptz[]) into q.invalid_times from unnest(q.invalid_times) v where v>nowtime-interval '2 seconds';
      q.invalid_times:=array_append(q.invalid_times,nowtime);
      if cardinality(q.invalid_times)>=5 then q.blocked_until:=nowtime+interval '3 seconds'; end if;
      if mode<>'instant' then q.marks:=array_append(q.marks,n); if mode='delayed' then q.pending:=q.pending||jsonb_build_object(n::text,nowtime+make_interval(secs=>delay_s)); end if; changed:=true; end if;
     end if;
    end if;
    -- Automatic pattern evaluation from confirmed marks, not client-supplied claims.
    if latest is not null and new_valid then
     for typ in select value from jsonb_array_elements_text(r.games) order by case value when 'house1' then 0 when 'house2' then 2 else 1 end loop
      if not ninety_private.won(q.ticket,q.valid_marks,typ) then continue; end if;
      if typ='house2' and (not r.winners ? 'house1' or r.winners->'house1'->'list' ? q.name or r.winners->'house1'->'winningNumbers' ? latest::text) then continue; end if;
      if not r.winners ? typ then
       r.winners:=r.winners||jsonb_build_object(typ,jsonb_build_object('list',jsonb_build_array(q.name),'winningNumbers',jsonb_build_object(latest::text,jsonb_build_array(q.name))));changed:=true;
      elsif r.winners->typ->'winningNumbers' ? latest::text and not (r.winners->typ->'list' ? q.name) then
       oldlist:=r.winners->typ->'list'||jsonb_build_array(q.name);
       r.winners:=jsonb_set(jsonb_set(r.winners,array[typ,'list'],oldlist),array[typ,'winningNumbers',latest::text],oldlist);changed:=true;
      end if;
     end loop;
    end if;
   when 'claim' then raise exception 'Automatic verification enabled; update your client';
   else raise exception 'Invalid action';
  end case;
 end if;
 if not host then update ninety_private.players set guest_id=q.guest_id,seen_at=q.seen_at,ready=q.ready,marks=q.marks,valid_marks=q.valid_marks,pending=q.pending,invalid_times=q.invalid_times,blocked_until=q.blocked_until,last_reaction=q.last_reaction where room_id=rid and phone=q.phone; end if;
 if changed then r.revision:=r.revision+1; update ninety_private.rooms set called=r.called,winners=r.winners,closed=r.closed,revision=r.revision,started_at=r.started_at,paused=r.paused,outage_latched=r.outage_latched,pause_requests=r.pause_requests,announcement=r.announcement,reactions=r.reactions,reaction_events=r.reaction_events,auto_seconds=r.auto_seconds,next_call_at=r.next_call_at where id=rid; end if;
 select coalesce(jsonb_agg(jsonb_build_object('name',x.name,'joined',x.guest_id is not null,'ready',x.ready,'online',coalesce(x.seen_at>nowtime-interval '15 seconds',false),'status',case when x.guest_id is null then 'Not joined' when x.seen_at is null or x.seen_at<nowtime-interval '45 seconds' then 'Offline' when x.seen_at<nowtime-interval '15 seconds' then 'Reconnecting' when r.started_at is not null then 'Online' when x.ready then 'Ready' else 'Joined' end) order by x.name),'[]'::jsonb) into roster from ninety_private.players x where x.room_id=rid;
 result:=jsonb_build_object('protocol',41,'room',rid,'called',r.called,'winners',r.winners,'closed',r.closed or r.expires<=nowtime,'revision',r.revision,'startedAt',r.started_at,'settings',r.settings,'roster',roster,'serverNow',nowtime,'paused',r.paused,'announcement',r.announcement,'reactions',r.reactions,'reactionEvents',r.reaction_events,'nextCallAt',r.next_call_at,'finale',r.finale);
 if host then result:=result||jsonb_build_object('pauseRequests',r.pause_requests);end if;
 if not host then result:=result||jsonb_build_object('name',q.name,'ticket',q.ticket,'games',r.games,'prizes',r.prizes,'marks',q.marks,'ready',q.ready); end if;
 return result;
end; $$;




-- ===== 04: upgrade-v5.1.1.sql =====
-- NINETY 5.1 Connected activity: install AFTER 4.3.9. New rooms only.
-- Run in Supabase SQL Editor as database owner. Existing rooms/data untouched.
do $$begin
 if to_regprocedure('public.ninety_create_v43(jsonb)') is null or to_regprocedure('public.ninety_complete_v437(uuid,jsonb,jsonb,boolean)') is null or not exists(select 1 from information_schema.columns where table_schema='ninety_private' and table_name='rooms' and column_name='reaction_events') then raise exception 'Install V4.3.9 first';end if;
end$$;
create table if not exists ninety_private.bonus_rooms_v51(
 room_id uuid primary key references ninety_private.rooms(id) on delete cascade,
 config jsonb not null);
create table if not exists ninety_private.bonus_seats_v51(
 room_id uuid not null, phone text not null, position integer not null,
 questions jsonb not null default '[]', special jsonb not null default '{}', reveals jsonb not null default '{}',
 used integer not null default 0, phase text not null default 'idle', game text, attempt uuid,
 started timestamptz, deadline timestamptz, step_deadline timestamptz, due timestamptz,
 payload jsonb not null default '{}', responses jsonb not null default '[]',
 primary key(room_id,phone), unique(room_id,position),
 foreign key(room_id,phone) references ninety_private.players(room_id,phone) on delete cascade);
alter table ninety_private.bonus_rooms_v51 enable row level security;
alter table ninety_private.bonus_seats_v51 enable row level security;
revoke all on ninety_private.bonus_rooms_v51,ninety_private.bonus_seats_v51 from public,anon,authenticated;
create or replace function ninety_private.n51_int(v jsonb, lo int, hi int) returns int language plpgsql immutable set search_path='' as $$
begin if v is null or jsonb_typeof(v)<>'number' or v::text !~ '^-?[0-9]{1,10}$' or v::numeric<lo or v::numeric>hi then raise exception 'Invalid integer configuration or input'; end if;return v::text::int;end$$;
create or replace function ninety_private.n51_rand(lo int,hi int) returns int language sql volatile set search_path='' as $$select lo+floor(random()*(hi-lo+1))::int$$;
create or replace function public.ninety_create_v51(p jsonb, bonus jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare outp jsonb; rid uuid; r ninety_private.rooms%rowtype; old jsonb; cfg jsonb:=bonus-'players'; a jsonb; q jsonb; v jsonb; g text; typ text; i int:=0; n int; budget int; total bigint:=0; special_sum bigint:=0;
begin
 if not public.ninety_is_host() then raise exception 'Host only';end if;
 if jsonb_typeof(bonus) is distinct from 'object' or pg_column_size(bonus)>2000000 or jsonb_typeof(bonus->'players') is distinct from 'array' or jsonb_typeof(cfg->'enabled') is distinct from 'array' or jsonb_typeof(cfg->'budgets') is distinct from 'object' or jsonb_typeof(cfg->'survey') is distinct from 'boolean' then raise exception 'Invalid bonus configuration';end if;
 perform ninety_private.n51_int(cfg->'kitty',0,100000000);perform ninety_private.n51_int(cfg->'skillPool',0,100000000);perform ninety_private.n51_int(cfg->'attempts',1,5);perform ninety_private.n51_int(cfg->'miniDelay',1,3600);perform ninety_private.n51_int(cfg->'specialDelay',1,3600);perform ninety_private.n51_int(cfg->'laterDelay',1,3600);
 perform ninety_private.n51_int(cfg->'mathTime',5,30);perform ninety_private.n51_int(cfg->'mathCount',3,10);perform ninety_private.n51_int(cfg->'mathWin',1,(cfg->>'mathCount')::int);perform ninety_private.n51_int(cfg->'starTotal',5,20);perform ninety_private.n51_int(cfg->'starWin',1,(cfg->>'starTotal')::int);perform ninety_private.n51_int(cfg->'memoryTime',20,120);perform ninety_private.n51_int(cfg->'colorTime',10,60);perform ninety_private.n51_int(cfg->'quizTime',5,60);perform ninety_private.n51_int(cfg->'quizWin',1,10);
 if coalesce(cfg->>'mathDifficulty','') not in ('easy','medium','tough') or coalesce(cfg->>'starDifficulty','') not in ('easy','medium','tough') or coalesce(cfg->>'metroDifficulty','') not in ('easy','medium','hard') or coalesce(cfg->>'memoryTiles','') not in ('8','12','16','20') then raise exception 'Invalid bonus difficulty';end if;
 for g in select value from jsonb_array_elements_text(cfg->'enabled') loop if g not in ('quickmath','catchstar','memorymatch','colorreflex','quiz','speedtap','oddspark','metroflash') then raise exception 'Invalid mini-game';end if;end loop;
 if (select count(distinct value) from jsonb_array_elements_text(cfg->'enabled'))<>jsonb_array_length(cfg->'enabled') then raise exception 'Duplicate mini-game';end if;
 if (cfg->>'skillPool')::int>0 and not exists(select 1 from jsonb_array_elements_text(cfg->'enabled') as enabled_game(game_code) where enabled_game.game_code<>'quiz' or not (cfg->>'survey')::boolean) then raise exception 'Skill budget requires a prize game';end if;
 outp:=public.ninety_create_v43(p);rid:=(outp->>'room')::uuid;select * into r from ninety_private.rooms where id=rid for update;
 select config into old from ninety_private.bonus_rooms_v51 where room_id=rid;
 if found then
  if old is distinct from bonus then raise exception 'Bonus configuration changed; create a new room';end if;
  return outp||jsonb_build_object('bonusVersion',51);
 end if;
 if r.started_at is not null or exists(select 1 from ninety_private.players x where x.room_id=rid and x.encoded is not null) then raise exception 'Existing rooms cannot be converted; create a fresh room';end if;
 if jsonb_array_length(bonus->'players')<>(select count(*) from ninety_private.players where room_id=rid) then raise exception 'Bonus roster mismatch';end if;
 insert into ninety_private.bonus_rooms_v51 values(rid,bonus);
 for a in select value from jsonb_array_elements(bonus->'players') loop
  i:=i+1;
  if jsonb_typeof(a->'questions') is distinct from 'array' or jsonb_array_length(a->'questions')>500 or jsonb_typeof(a->'special') is distinct from 'object' then raise exception 'Invalid player activities';end if;
  if cfg->'enabled' ? 'quiz' then
   if jsonb_array_length(a->'questions')=0 or (not (cfg->>'survey')::boolean and jsonb_array_length(a->'questions')<(cfg->>'quizWin')::int) then raise exception 'Not enough quiz/survey questions for a player';end if;
   for q in select value from jsonb_array_elements(a->'questions') loop
    if jsonb_typeof(q->'question') is distinct from 'string' or length(q->>'question') not between 1 and 4000 or jsonb_typeof(q->'options') is distinct from 'array' or jsonb_array_length(q->'options') not between 2 and 20 then raise exception 'Invalid question';end if;
    for v in select value from jsonb_array_elements(q->'options') loop if jsonb_typeof(v)<>'string' or length(v#>>'{}') not between 1 and 2000 then raise exception 'Invalid question option';end if;end loop;
    if not (cfg->>'survey')::boolean then perform ninety_private.n51_int(q->'correct',0,jsonb_array_length(q->'options')-1);end if;
   end loop;
  end if;
  for typ,v in select key,value from jsonb_each(a->'special') loop if typ not in ('golden','diamond','silver','bronze') then raise exception 'Invalid special ticket';end if;perform ninety_private.n51_int(v,0,100000000);end loop;
  insert into ninety_private.bonus_seats_v51(room_id,phone,position,questions,special) values(rid,a->>'phone',i,a->'questions',a->'special');
 end loop;
 for typ in select unnest(array['golden','diamond','silver','bronze']) loop
  budget:=ninety_private.n51_int(cfg->'budgets'->typ,0,100000000);
  select coalesce(sum(coalesce((x.special->>typ)::bigint,0)),0) into special_sum from ninety_private.bonus_seats_v51 x where x.room_id=rid;
  if special_sum<>budget then raise exception 'Special-ticket allocations do not match budget';end if;total:=total+budget;
 end loop;
 if total+(cfg->>'skillPool')::bigint+(select coalesce(sum(value::bigint),0) from jsonb_each_text(r.prizes))>(cfg->>'kitty')::bigint then raise exception 'Prize budgets exceed kitty';end if;
 return outp||jsonb_build_object('bonusVersion',51);
end$$;
-- Server generates every question and challenge. Answer keys never leave this schema.
create or replace function ninety_private.n51_math(d text) returns jsonb language plpgsql volatile set search_path='' as $$
declare op int:=ninety_private.n51_rand(1,case d when 'easy' then 2 when 'medium' then 5 else 7 end);a int;b int;k int;t text;opts jsonb;correct int;choices int[];
begin
 a:=ninety_private.n51_rand(1,case d when 'easy' then 20 when 'medium' then 70 else 300 end);b:=ninety_private.n51_rand(1,case d when 'easy' then 20 when 'medium' then 45 else 150 end);
 case op when 1 then k:=a+b;t:=a||' + '||b;
 when 2 then if a<b then a:=a+b;b:=a-b;end if;k:=a-b;t:=a||' − '||b;
 when 3 then a:=ninety_private.n51_rand(3,case d when 'medium' then 14 else 34 end);b:=ninety_private.n51_rand(4,case d when 'medium' then 12 else 19 end);k:=a*b;t:=a||' × '||b;
 when 4 then b:=ninety_private.n51_rand(2,19);k:=ninety_private.n51_rand(3,29);t:=(b*k)||' ÷ '||b;
 when 5 then a:=ninety_private.n51_rand(4,case d when 'medium' then 13 else 29 end);k:=a*a;t:=a||'²';
 when 6 then k:=ninety_private.n51_rand(2,20);t:='√'||(k*k);
 else b:=(array[10,20,25,50,75])[ninety_private.n51_rand(1,5)];k:=round(a*b/100.0);t:=b||'% of '||a||' (rounded)';end case;
 choices:=array[k,k+1,k+3,greatest(0,k-2)];if cardinality(array(select distinct unnest(choices)))<>4 then choices:=array[k,k+1,k+3,k+5];end if;
 select jsonb_agg(v::text order by ord),max(ord-1) filter(where v=k) into opts,correct from (select v,row_number() over(order by random()) ord from unnest(choices) v)x;
 return jsonb_build_object('question',t||' = ?','options',opts,'correct',correct);
end$$;
create or replace function ninety_private.n51_challenge(g text,c jsonb,qs jsonb) returns jsonb language plpgsql volatile set search_path='' as $$
declare list jsonb:='[]'; item jsonb; countn int; target int; secs int; step_s int:=0; i int; a int;b int; prev int:=-1; n int; fall int; interval_ms int; travel int; life int; colors text[]:=array['RED','BLUE','GREEN','YELLOW','PURPLE','ORANGE','PINK','BROWN'];
begin
 case g
 when 'quickmath' then countn:=(c->>'mathCount')::int;target:=(c->>'mathWin')::int;step_s:=(c->>'mathTime')::int;secs:=countn*(step_s+2);for i in 1..countn loop list:=list||jsonb_build_array(ninety_private.n51_math(c->>'mathDifficulty'));end loop;
 when 'quiz' then step_s:=(c->>'quizTime')::int;if (c->>'survey')::boolean then list:=qs;target:=0;else target:=(c->>'quizWin')::int;select jsonb_agg(v) into list from (select v from jsonb_array_elements(qs) v order by random() limit greatest(5,target))x;end if;countn:=jsonb_array_length(list);secs:=countn*(step_s+2);
 when 'colorreflex' then countn:=5;target:=3;secs:=(c->>'colorTime')::int;for i in 1..5 loop a:=ninety_private.n51_rand(1,8);b:=ninety_private.n51_rand(1,8);if a=b and random()<0.7 then a:=1+a%8;end if;list:=list||jsonb_build_array(jsonb_build_object('question',colors[a],'ink',colors[b],'options',to_jsonb(colors),'correct',b-1));end loop;
 when 'speedtap','oddspark' then countn:=case g when 'speedtap' then 8 else 5 end;target:=countn;secs:=case g when 'speedtap' then 12 else 15 end;n:=case g when 'speedtap' then 9 else 12 end;for i in 1..countn loop a:=ninety_private.n51_rand(0,n-1);if a=prev then a:=(a+1)%n;end if;prev:=a;b:=ninety_private.n51_rand(0,4);list:=list||jsonb_build_array(jsonb_build_object('correct',a,'symbol',b,'odd',(b+ninety_private.n51_rand(1,4))%5));end loop;
 when 'memorymatch' then countn:=(c->>'memoryTiles')::int;target:=countn/2;secs:=(c->>'memoryTime')::int;select jsonb_agg(v order by random()) into list from (select generate_series(0,target-1) v union all select generate_series(0,target-1))x;
 when 'catchstar' then countn:=(c->>'starTotal')::int;target:=(c->>'starWin')::int;fall:=case c->>'starDifficulty' when 'easy' then 4000 when 'tough' then 1000 else 3000 end;interval_ms:=case c->>'starDifficulty' when 'easy' then 2000 when 'tough' then 500 else 1500 end;secs:=ceil((countn*interval_ms+fall+500)/1000.0);for i in 1..countn loop list:=list||jsonb_build_array(jsonb_build_object('spawn',i*interval_ms,'at',i*interval_ms+round(fall*0.92)::int,'x',ninety_private.n51_rand(45,955)));end loop;
 when 'metroflash' then secs:=case c->>'metroDifficulty' when 'easy' then 15 when 'hard' then 25 else 20 end;interval_ms:=case c->>'metroDifficulty' when 'easy' then 1050 when 'hard' then 650 else 850 end;travel:=case c->>'metroDifficulty' when 'easy' then 2400 when 'hard' then 1500 else 1900 end;target:=case c->>'metroDifficulty' when 'easy' then 7 when 'hard' then 18 else 12 end;life:=case c->>'metroDifficulty' when 'easy' then 3 when 'hard' then 1 else 2 end;countn:=0;for i in 0..((secs*1000-travel-1)/interval_ms) loop a:=ninety_private.n51_rand(0,2);b:=(a+ninety_private.n51_rand(1,2))%3;list:=list||jsonb_build_array(jsonb_build_object('spawn',i*interval_ms,'at',i*interval_ms+travel,'coin',a,'barrier',b));countn:=countn+1;end loop;
 else raise exception 'Unknown game';end case;
 return jsonb_build_object('challenge',list,'count',countn,'target',target,'seconds',secs,'stepSeconds',step_s,'index',0,'score',0,'matched','[]'::jsonb,'first',null,'moves','[]'::jsonb,'lives',life,'travel',coalesce(travel,fall));
end$$;
-- Arcade scoring from server-timestamped position updates (not client-declared wins).
create or replace function ninety_private.n51_arcade(g text,p jsonb,elapsed int) returns jsonb language plpgsql immutable set search_path='' as $$
declare obj jsonb; m jsonb; pos int:=case g when 'metroflash' then 1 else 500 end;score int:=0;lives int:=coalesce((p->>'lives')::int,0);at_ms int;
begin
 for obj in select value from jsonb_array_elements(p->'challenge') loop
  at_ms:=(obj->>'at')::int;exit when at_ms>elapsed;
  select value into m from jsonb_array_elements(p->'moves') with ordinality x(value,ord) where (value->>'t')::int<=at_ms order by ord desc limit 1;
  if found then pos:=(m->>'pos')::int;end if;
  if g='catchstar' then if abs(pos-(obj->>'x')::int)<=130 then score:=score+1;end if;
  else if pos=(obj->>'coin')::int then score:=score+1;elsif pos=(obj->>'barrier')::int then lives:=lives-1;end if;exit when lives<=0;end if;
 end loop;
 return jsonb_build_object('score',score,'lives',lives,'won',score>=(p->>'target')::int and (g<>'metroflash' or lives>0));
end$$;
-- Expired attempts are settled from stored progress; reconnect never creates a fresh attempt.
create or replace function ninety_private.n51_expire(rid uuid) returns void language plpgsql security definer set search_path='' as $$
declare s ninety_private.bonus_seats_v51%rowtype; p jsonb; ok boolean;
begin
 for s in select * from ninety_private.bonus_seats_v51 where room_id=rid and phase='playing' and deadline<=clock_timestamp() for update loop
  p:=s.payload;ok:=false;
  if s.game in ('catchstar','metroflash') then p:=p||ninety_private.n51_arcade(s.game,p,(p->>'seconds')::int*1000);ok:=(p->>'won')::boolean;
  elsif s.game='colorreflex' or s.game='quickmath' or (s.game='quiz' and (p->>'target')::int>0) then ok:=(p->>'score')::int>=(p->>'target')::int;
  end if;
  update ninety_private.bonus_seats_v51 set phase=case when ok then 'won' else 'lost' end,payload=p where room_id=rid and phone=s.phone;
  update ninety_private.rooms set revision=revision+1 where id=rid;
 end loop;
end$$;
-- Monetary award split matches existing splitMoney: integer rupees, roster order.
create or replace function ninety_private.n51_money(rid uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare cfg jsonb; r ninety_private.rooms%rowtype; s record; rows jsonb:='[]'; n int; nw int; rankw int:=0; kitty int; pool int; main_amt bigint; mini_amt int; special_amt bigint; total_awards bigint:=0; refund_pool bigint; paid bigint; refund bigint; rowj jsonb; final_rows jsonb:='[]';
begin
 select config into cfg from ninety_private.bonus_rooms_v51 where room_id=rid;if not found then return null;end if;
 select * into r from ninety_private.rooms where id=rid;
 kitty:=(cfg->>'kitty')::int;pool:=(cfg->>'skillPool')::int;
 select count(*),count(*) filter(where phase='won') into n,nw from ninety_private.bonus_seats_v51 where room_id=rid;
 for s in select b.*,x.name from ninety_private.bonus_seats_v51 b join ninety_private.players x using(room_id,phone) where b.room_id=rid order by b.position loop
  select coalesce(sum((r.prizes->>w.key)::bigint/jsonb_array_length(w.value->'list')+case when t.ord<=mod((r.prizes->>w.key)::bigint,jsonb_array_length(w.value->'list')) then 1 else 0 end),0) into main_amt from jsonb_each(r.winners) w cross join lateral jsonb_array_elements_text(w.value->'list') with ordinality t(name,ord) where t.name=s.name;
  mini_amt:=0;if s.phase='won' then rankw:=rankw+1;mini_amt:=pool/nw+case when rankw<=pool%nw then 1 else 0 end;end if;
  select coalesce(sum(value::bigint),0) into special_amt from jsonb_each_text(s.special);
  total_awards:=total_awards+main_amt+mini_amt+special_amt;
  rows:=rows||jsonb_build_array(jsonb_build_object('name',s.name,'phone',s.phone,'main',main_amt,'mini',mini_amt,'special',special_amt,'position',s.position));
 end loop;
 refund_pool:=kitty-total_awards;if refund_pool<0 then raise exception 'Server prize allocations exceed kitty';end if;
 for rowj in select value from jsonb_array_elements(rows) loop
  paid:=kitty/n+case when (rowj->>'position')::int<=kitty%n then 1 else 0 end;
  refund:=refund_pool/n+case when (rowj->>'position')::int<=refund_pool%n then 1 else 0 end;
  final_rows:=final_rows||jsonb_build_array((rowj-'position')||jsonb_build_object('paid',paid,'kittyContribution',paid,'entryFee',0,'refund',refund,'net',(rowj->>'main')::bigint+(rowj->>'mini')::bigint+(rowj->>'special')::bigint+refund-paid));
 end loop;
 return jsonb_build_object('rows',final_rows,'kitty',kitty,'payouts',total_awards,'refunds',refund_pool,'skillPool',pool,'winners',nw,'budgets',cfg->'budgets','reserve',pool+(select coalesce(sum(value::bigint),0) from jsonb_each_text(cfg->'budgets')));
end$$;
create or replace function ninety_private.n51_view(rid uuid, phone_key text default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare c jsonb;r ninety_private.rooms%rowtype;s ninety_private.bonus_seats_v51%rowtype;p jsonb;question jsonb;money jsonb;rowj jsonb;activity jsonb;elapsed int;stats jsonb;own jsonb;lastp jsonb;events jsonb;nw int;rankw int;award int:=0;
begin
 select config into c from ninety_private.bonus_rooms_v51 where room_id=rid;if not found then return null;end if;
 select * into r from ninety_private.rooms where id=rid;
 select coalesce(jsonb_agg(e),'[]'::jsonb) into events from (select jsonb_build_object('id',b.attempt,'name',x.name,'game',b.game,'kind','skill') e from ninety_private.bonus_seats_v51 b join ninety_private.players x using(room_id,phone) where b.room_id=rid and b.phase='won' union all select jsonb_build_object('id',b.position::text||':'||k.key,'name',x.name,'game',k.key,'kind','special') from ninety_private.bonus_seats_v51 b join ninety_private.players x using(room_id,phone) cross join lateral jsonb_each(b.reveals) k where b.room_id=rid) z;
 if phone_key is null then
  money:=ninety_private.n51_money(rid);
  select coalesce(jsonb_agg(jsonb_build_object('name',x.name,'phone',b.phone,'phase',b.phase,'game',b.game,'used',b.used,'reveals',b.reveals,'responses',case when b.phase='survey' then b.responses else '[]'::jsonb end,'attempt',b.attempt) order by b.position),'[]') into activity from ninety_private.bonus_seats_v51 b join ninety_private.players x using(room_id,phone) where b.room_id=rid;
  return jsonb_build_object('version',51,'revision',r.revision,'activity',activity,'money',money,'events',events,'enabled',c->'enabled','closed',r.closed);
 end if;
 select * into s from ninety_private.bonus_seats_v51 b where b.room_id=rid and b.phone=phone_key;if not found then raise exception 'Bonus seat missing';end if;
 if s.phase='won' then select count(*),count(*) filter(where position<=s.position) into nw,rankw from ninety_private.bonus_seats_v51 where room_id=rid and phase='won';award:=(c->>'skillPool')::int/nw+case when rankw<=(c->>'skillPool')::int%nw then 1 else 0 end;end if;
 p:=s.payload;elapsed:=greatest(0,coalesce(floor(extract(epoch from clock_timestamp()-s.started)*1000)::int,0));
 if s.phase='playing' then
  if s.game in ('quickmath','quiz','colorreflex') then question:=(p->'challenge'->((p->>'index')::int))-'correct';
  elsif s.game in ('speedtap','oddspark') then question:=p->'challenge'->((p->>'index')::int);
  elsif s.game='memorymatch' then
   question:=jsonb_build_object('matched',p->'matched','matchedSymbols',(select coalesce(jsonb_object_agg(m.value::text,p->'challenge'->(m.value::text::int)),'{}'::jsonb) from jsonb_array_elements(p->'matched') m),'first',p->'first','firstSymbol',case when p->>'first' is not null then p->'challenge'->((p->>'first')::int) else null end,'lastPair',p->'lastPair');
  elsif s.game in ('catchstar','metroflash') then question:=jsonb_build_object('schedule',p->'challenge','travel',p->'travel','moves',p->'moves','initialLives',p->'lives');stats:=ninety_private.n51_arcade(s.game,p,elapsed);
  end if;
 end if;
 return jsonb_build_object('version',51,'revision',r.revision,'phase',s.phase,'game',s.game,'attempt',s.attempt,'used',s.used,'remaining',greatest(0,(c->>'attempts')::int-s.used),'enabled',c->'enabled','survey',c->'survey','score',coalesce(stats->'score',p->'score',to_jsonb(0)),'lives',stats->'lives','target',p->'target','count',p->'count','index',p->'index','seconds',p->'seconds','question',question,'serverNow',clock_timestamp(),'started',s.started,'deadline',s.deadline,'stepDeadline',s.step_deadline,'miniDue',greatest(r.started_at+make_interval(secs=>(c->>'miniDelay')::int),s.due),'specialDue',r.started_at+make_interval(secs=>(c->>'specialDelay')::int),'special',s.special,'reveals',s.reveals,'skillAward',award,'events',events,'closed',r.closed or r.expires<=clock_timestamp(),'paused',r.paused,'roomStarted',r.started_at,'final',r.closed);
end$$;
create or replace function public.ninety_bonus_v51(rid uuid, invitation text, op text, p jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
declare r ninety_private.rooms%rowtype;q ninety_private.players%rowtype;s ninety_private.bonus_seats_v51%rowtype;c jsonb;v jsonb;g text; nowt timestamptz; idx int; answer int;score int;target int;n int;correct int;first int;other int;elapsed int;pos int;lastmove jsonb;selected jsonb;step_s int;delay_s int;win boolean;typ text;choices text[];
begin
 if auth.uid() is null or not coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then raise exception 'Guest session required';end if;
 select * into r from ninety_private.rooms where id=rid for update;if not found then raise exception 'Room not found';end if;
 select * into q from ninety_private.players where room_id=rid and token::text=lower(invitation) and guest_id=auth.uid();if not found then raise exception 'Invalid invitation';end if;
 select config into c from ninety_private.bonus_rooms_v51 where room_id=rid;if not found then raise exception 'This room uses legacy verification';end if;
 nowt:=clock_timestamp();if not r.closed and r.expires>nowt then perform ninety_private.n51_expire(rid);end if;
 select * into s from ninety_private.bonus_seats_v51 where room_id=rid and phone=q.phone for update;v:=s.payload;g:=s.game;
 if op='state' then return ninety_private.n51_view(rid,q.phone);end if;
 if r.closed or r.expires<=nowt or r.started_at is null or r.started_at>nowt then raise exception 'Game not available';end if;
 if op='reveal' then
  typ:=p->>'type';if typ not in ('golden','diamond','silver','bronze') or not s.special ? typ then raise exception 'Special reward not assigned';end if;
  if nowt<r.started_at+make_interval(secs=>(c->>'specialDelay')::int) then raise exception 'Special reward not ready';end if;
  s.reveals:=s.reveals||jsonb_build_object(typ,s.special->typ);
 elsif op='defer' or op='give_up' or op='finish_lost' then
  if s.phase not in ('idle','lost','deferred') then raise exception 'Activity already in progress or completed';end if;
  if op='defer' then if not coalesce((c->>'playLater')::boolean,false) or s.used<>0 then raise exception 'Play later unavailable';end if;s.phase:='deferred';s.due:=nowt+make_interval(secs=>(c->>'laterDelay')::int);
  elsif op='give_up' then if not coalesce((c->>'giveUp')::boolean,false) or s.used<>0 then raise exception 'Give up unavailable';end if;s.phase:='gave_up';
  else if s.phase<>'lost' then raise exception 'No losing attempt';end if;s.phase:='done';end if;
 elsif op='start' then
  if s.phase='playing' or ninety_private.n51_int(p->'expectedUsed',0,5)<>s.used then return ninety_private.n51_view(rid,q.phone);end if;
  if s.phase not in ('idle','deferred','lost') or s.used>=(c->>'attempts')::int then raise exception 'No attempts remaining';end if;
  if nowt<greatest(r.started_at+make_interval(secs=>(c->>'miniDelay')::int),s.due) then raise exception 'Mini-game not ready';end if;
  if p->>'preferred'='quiz' and (c->>'survey')::boolean and c->'enabled' ? 'quiz' then g:='quiz';else select value into g from jsonb_array_elements_text(c->'enabled') order by random() limit 1;end if;
  if g is null then raise exception 'No enabled mini-games';end if;
  v:=ninety_private.n51_challenge(g,c,s.questions);s.game:=g;s.used:=s.used+1;s.phase:='playing';s.attempt:=gen_random_uuid();s.responses:='[]';
  s.started:=nowt+interval '1 second';s.deadline:=s.started+make_interval(secs=>(v->>'seconds')::int);step_s:=(v->>'stepSeconds')::int;s.step_deadline:=case when step_s>0 then s.started+make_interval(secs=>step_s) else null end;
 else
  -- Stale/replayed actions never advance a new round or mint another reward.
  if p->>'requestId' is not null and p->>'requestId'=v->>'lastRequest' then return ninety_private.n51_view(rid,q.phone);end if;
  if s.attempt is null or p->>'attempt' is distinct from s.attempt::text then raise exception 'Stale attempt';end if;
  if s.phase<>'playing' then return ninety_private.n51_view(rid,q.phone);end if;
  if nowt<s.started then raise exception 'Wait for countdown';end if;
  idx:=(v->>'index')::int;score:=(v->>'score')::int;target:=(v->>'target')::int;n:=(v->>'count')::int;
  if op='answer' and g in ('quickmath','quiz','colorreflex','speedtap','oddspark') then
   if ninety_private.n51_int(p->'index',0,500)<>idx then return ninety_private.n51_view(rid,q.phone);end if;
   selected:=v->'challenge'->idx;answer:=ninety_private.n51_int(p->'answer',-1,case g when 'speedtap' then 8 when 'oddspark' then 11 else jsonb_array_length(selected->'options')-1 end);
   if s.step_deadline is not null and nowt>s.step_deadline then answer:=-1;end if;
   if g='quiz' and (c->>'survey')::boolean then
    s.responses:=s.responses||jsonb_build_array(jsonb_build_object('question',selected->>'question','selectedText',case when answer=-1 then 'No Answer' else selected->'options'->>answer end));idx:=idx+1;
   elsif g in ('speedtap','oddspark') then
    if answer=(selected->>'correct')::int then score:=score+1;idx:=idx+1;elsif g='oddspark' then s.deadline:=s.deadline-interval '1 second';end if;
   else if answer=(selected->>'correct')::int then score:=score+1;end if;idx:=idx+1;end if;
   v:=v||jsonb_build_object('score',score,'index',idx);
   if idx>=n then s.phase:=case when g='quiz' and (c->>'survey')::boolean then 'survey' when score>=target then 'won' else 'lost' end;
   elsif s.deadline<=nowt then s.phase:=case when score>=target and target>0 then 'won' else 'lost' end;
   elsif s.step_deadline is not null then s.step_deadline:=least(s.deadline,nowt+make_interval(secs=>(v->>'stepSeconds')::int));end if;
  elsif op='flip' and g='memorymatch' then
   answer:=ninety_private.n51_int(p->'tile',0,n-1);
   -- A turn number makes retransmission idempotent, even for a non-matching pair.
   if ninety_private.n51_int(p->'index',0,10000)<>idx then return ninety_private.n51_view(rid,q.phone);end if;
   if s.step_deadline is not null and nowt<s.step_deadline then return ninety_private.n51_view(rid,q.phone);end if;
   if (v->'matched') @> jsonb_build_array(answer) or coalesce((v->>'first')::int,-1)=answer then return ninety_private.n51_view(rid,q.phone);end if;
   first:=(v->>'first')::int;v:=v||jsonb_build_object('index',idx+1,'lastPair',null);
   if first is null then v:=v||jsonb_build_object('first',answer);
   else
    win:=v->'challenge'->first=v->'challenge'->answer;
    v:=v||jsonb_build_object('first',null,'lastPair',jsonb_build_array(jsonb_build_object('tile',first,'symbol',v->'challenge'->first),jsonb_build_object('tile',answer,'symbol',v->'challenge'->answer)));
    s.step_deadline:=nowt+case when win then interval '0.5 second' else interval '1 second' end;
    if win then score:=score+1;v:=v||jsonb_build_object('matched',v->'matched'||jsonb_build_array(first,answer),'score',score);if score>=target then s.phase:='won';end if;end if;
   end if;
  elsif op='move' and g in ('metroflash','catchstar') then
   elapsed:=floor(extract(epoch from nowt-s.started)*1000);pos:=ninety_private.n51_int(p->'position',0,case g when 'metroflash' then 2 else 1000 end);lastmove:=v->'moves'->-1;
   if jsonb_array_length(v->'moves')>=1000 then raise exception 'Movement limit';end if;
   if g='metroflash' and abs(pos-coalesce((lastmove->>'pos')::int,1))>1 then raise exception 'Move one lane at a time';end if;
   if lastmove is not null and elapsed-(lastmove->>'t')::int<35 then return ninety_private.n51_view(rid,q.phone);end if;
   v:=v||jsonb_build_object('moves',v->'moves'||jsonb_build_array(jsonb_build_object('t',elapsed,'pos',pos)));
  elsif op='finish' and g in ('metroflash','catchstar') then
   -- A client may ask to finish after the deadline; expiry above does the actual scoring.
   if nowt<s.deadline then return ninety_private.n51_view(rid,q.phone);end if;
  else raise exception 'Invalid activity action';end if;
 end if;
 if p->>'requestId' is not null then v:=v||jsonb_build_object('lastRequest',left(p->>'requestId',100));end if;
 update ninety_private.bonus_seats_v51 set reveals=s.reveals,used=s.used,phase=s.phase,game=s.game,attempt=s.attempt,started=s.started,deadline=s.deadline,step_deadline=s.step_deadline,due=s.due,payload=v,responses=s.responses where room_id=rid and phone=q.phone;
 update ninety_private.rooms set revision=revision+1 where id=rid;
 return ninety_private.n51_view(rid,q.phone);
end$$;
-- All standard Connected actions use the original 4.3.9 implementation unchanged.
create or replace function public.ninety_action_v51(rid uuid, action text, invitation text, p jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;r ninety_private.rooms%rowtype;phone_key text; b jsonb;
begin
 -- Existing authenticated host/player checks happen inside original action.
 if action='close' and invitation='host' and public.ninety_is_host() then
  select * into r from ninety_private.rooms where id=rid and host_id=auth.uid() for update;
  if found and not r.closed and r.expires>clock_timestamp() then perform ninety_private.n51_expire(rid);end if;
 end if;
 result:=public.ninety_action(rid,action,invitation,p);
 if not exists(select 1 from ninety_private.bonus_rooms_v51 where room_id=rid) then return result;end if;
 select * into r from ninety_private.rooms where id=rid for update;
 if not r.closed and r.expires>clock_timestamp() then perform ninety_private.n51_expire(rid);end if;
 if r.closed and action='close' and invitation='host' then update ninety_private.bonus_seats_v51 set phase='closed' where room_id=rid and phase='playing';if found then update ninety_private.rooms set revision=revision+1 where id=rid;end if;end if;
 if invitation='host' and r.host_id=auth.uid() and public.ninety_is_host() then phone_key:=null;
 else select phone into phone_key from ninety_private.players where room_id=rid and token::text=lower(invitation) and guest_id=auth.uid();if not found then raise exception 'Invalid invitation';end if;end if;
 b:=ninety_private.n51_view(rid,phone_key);
 return result||jsonb_build_object('bonus',b,'revision',b->'revision');
end$$;
-- The existing finalisation endpoint is retained, but a database trigger rejects
-- mismatched money even if someone calls an older endpoint or tampers with the HTML.
create or replace function ninety_private.n51_ledger_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare expected jsonb;l jsonb;rowj jsonb;actual jsonb;k text;n int;delta numeric;trans jsonb;t jsonb;
begin
 if new.host_ledger is null or new.host_ledger is not distinct from old.host_ledger or not exists(select 1 from ninety_private.bonus_rooms_v51 where room_id=new.id) then return new;end if;
 expected:=ninety_private.n51_money(new.id);l:=new.host_ledger;n:=jsonb_array_length(expected->'rows');
 if jsonb_typeof(l->'rows') is distinct from 'array' or jsonb_array_length(l->'rows')<>n or (select count(distinct value->>'name') from jsonb_array_elements(l->'rows'))<>n then raise exception 'Ledger roster mismatch';end if;
 for rowj in select value from jsonb_array_elements(expected->'rows') loop
  select value into actual from jsonb_array_elements(l->'rows') where value->>'name'=rowj->>'name';if not found or actual->>'phone' is distinct from rowj->>'phone' then raise exception 'Ledger player mismatch';end if;
  foreach k in array array['main','mini','special','paid','kittyContribution','entryFee','refund','net'] loop
   if jsonb_typeof(actual->k) is distinct from 'number' or (actual->>k)::numeric is distinct from (rowj->>k)::numeric then raise exception 'Ledger mismatch: % / %',rowj->>'name',k;end if;
  end loop;
 end loop;
 foreach k in array array['kitty','payouts','refunds','skillPool','winners','reserve'] loop if jsonb_typeof(l->k) is distinct from 'number' or (l->>k)::numeric is distinct from (expected->>k)::numeric then raise exception 'Ledger totals mismatch: %',k;end if;end loop;
 if l->'budgets' is distinct from expected->'budgets' or coalesce((l->>'unspent')::numeric,-1)<>(expected->>'refunds')::numeric or coalesce((l->>'participants')::numeric,-1)<>(expected->>'winners')::numeric then raise exception 'Ledger reserve mismatch';end if;
 if coalesce((l->>'collected')::numeric,-1)<>(expected->>'kitty')::numeric or coalesce((l->>'fees')::numeric,-1)<>0 or coalesce((l->>'balance')::numeric,1)<>0 or coalesce((l->>'netBalance')::numeric,1)<>0 or l->'issues' is distinct from '[]'::jsonb then raise exception 'Ledger is not reconciled';end if;
 trans:=l->'transfers';if jsonb_typeof(trans) is distinct from 'array' or jsonb_array_length(trans)>100 then raise exception 'Invalid transfers';end if;
 for t in select value from jsonb_array_elements(trans) loop
  if t->>'from'=t->>'to' or not exists(select 1 from jsonb_array_elements(expected->'rows') e where e->>'name'=t->>'from' and (e->>'net')::numeric<0) or not exists(select 1 from jsonb_array_elements(expected->'rows') e where e->>'name'=t->>'to' and (e->>'net')::numeric>0) then raise exception 'Invalid transfer endpoints';end if;
  perform ninety_private.n51_int(t->'amount',1,100000000);
 end loop;
 for rowj in select value from jsonb_array_elements(expected->'rows') loop
  select coalesce(sum(case when z.value->>'to'=rowj->>'name' then (z.value->>'amount')::numeric when z.value->>'from'=rowj->>'name' then -(z.value->>'amount')::numeric else 0 end),0) into delta from jsonb_array_elements(trans) z;
  if delta<>(rowj->>'net')::numeric then raise exception 'Transfer reconciliation failed';end if;
 end loop;
 if coalesce((l->>'transferTotal')::numeric,-1)<>(select coalesce(sum((z.value->>'amount')::numeric),0) from jsonb_array_elements(trans) z) then raise exception 'Transfer total mismatch';end if;
 return new;
end$$;
drop trigger if exists n51_ledger_guard on ninety_private.rooms;
create trigger n51_ledger_guard before update of host_ledger on ninety_private.rooms for each row execute function ninety_private.n51_ledger_guard();
revoke all on function public.ninety_create_v51(jsonb,jsonb),public.ninety_bonus_v51(uuid,text,text,jsonb),public.ninety_action_v51(uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.ninety_create_v51(jsonb,jsonb),public.ninety_bonus_v51(uuid,text,text,jsonb),public.ninety_action_v51(uuid,text,text,jsonb) to authenticated;
-- Private helpers never callable through PostgREST, even if a schema is exposed later.
revoke all on all functions in schema ninety_private from public,anon,authenticated;

-- ===== 05: upgrade-v5.2.sql =====
-- Apply after V5.1. Includes the V5.1.1 create-room hotfix; preserves V5.1 bonus and ledger functions.
do $$ begin if to_regprocedure('public.ninety_action_v51(uuid,text,text,jsonb)') is null then raise exception 'Install V5.1 first'; end if; end $$;
create or replace function public.ninety_create_v43(p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; rid uuid; audio text:=coalesce(p->'settings'->>'n43Audio','host'); auto_pause text:=coalesce(p->'settings'->>'n43AutoPause','off'); request_key text:=nullif(p->>'requestId',''); existing ninety_private.rooms%rowtype; tokens jsonb;
begin
 if not public.ninety_is_host() then raise exception 'Host only';end if;
 if audio not in ('host','players','everyone','silent') or auto_pause not in ('on','off') then raise exception 'Invalid live settings';end if;
 if request_key is not null then
  if length(request_key)>100 then raise exception 'Invalid room request ID';end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||':'||request_key,0));
  select * into existing from ninety_private.rooms r where r.host_id=auth.uid() and r.request_id=request_key;
  if found then
   if existing.closed or existing.expires<=clock_timestamp() then raise exception 'This game request is already closed. Create a fresh game.';end if;
   -- A retry must refer to the same roster, tickets, rules and prizes.
   if existing.games is distinct from p->'games' or existing.prizes is distinct from p->'prizes' or (select count(*) from ninety_private.players q where q.room_id=existing.id)<>jsonb_array_length(p->'players') or exists(select 1 from jsonb_array_elements(p->'players') as j(item) where not exists(select 1 from ninety_private.players q where q.room_id=existing.id and q.phone=j.item->>'phone' and q.name=j.item->>'name' and q.ticket=j.item->'ticket')) or exists(select 1 from jsonb_each_text(existing.settings) k where k.value is distinct from p->'settings'->>k.key) then raise exception 'This game request has different rules or players. Start a fresh game.';end if;
   select jsonb_object_agg(q.phone,q.token::text) into tokens from ninety_private.players q where q.room_id=existing.id;
   return jsonb_build_object('room',existing.id,'code',existing.code,'host','host','tokens',tokens,'published',not exists(select 1 from ninety_private.players q where q.room_id=existing.id and q.encoded is null));
  end if;
 end if;
 result:=public.ninety_create_v42(p);rid:=(result->>'room')::uuid;
 update ninety_private.rooms set settings=settings||jsonb_build_object('n43Audio',audio,'n43AutoPause',auto_pause,'notificationTheme',case when p->'settings'->>'notificationTheme' in ('default','neon','royal','aurora','matrix','obsidian','sunrise') then p->'settings'->>'notificationTheme' else 'default' end,'adminPopupDuration',case when coalesce(p->'settings'->>'adminPopupDuration','') ~ '^([1-9]|[12][0-9]|30)$' then p->'settings'->>'adminPopupDuration' else '5' end,'playerPopupDuration',case when coalesce(p->'settings'->>'playerPopupDuration','') ~ '^([1-9]|[12][0-9]|30)$' then p->'settings'->>'playerPopupDuration' else '5' end) where id=rid;
 if p->'settings' ? 'n52Countdown' then
  if coalesce(p->'settings'->>'n52Countdown','') not in ('3','5','10','15','20') then raise exception 'Invalid cinematic countdown';end if;
  update ninety_private.rooms set settings=settings||jsonb_build_object('n52Countdown',p->'settings'->>'n52Countdown') where id=rid;
 end if;
 if request_key is not null then update ninety_private.rooms set request_id=request_key where id=rid;end if;
 return result;
end;$$;


create or replace function public.ninety_action(rid uuid, action text, invitation text, p jsonb default '{}'::jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare r ninety_private.rooms%rowtype; q ninety_private.players%rowtype; host boolean; typ text; n int; idx int; latest int; eligible boolean; changed boolean:=false; mode text; win text; delay_s int; roster jsonb; result jsonb; new_valid boolean:=false; pending_keys int[]; oldlist jsonb; nowtime timestamptz:=clock_timestamp();
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 select * into r from ninety_private.rooms where id=rid for update;
 if not found then raise exception 'Room not found'; end if;
 nowtime:=clock_timestamp();
 if r.protocol<>41 then return ninety_private.legacy_action(rid,action,invitation,p); end if;
 host:=public.ninety_is_host() and r.host_id=auth.uid() and invitation='host';
 if not host then
  if not coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then raise exception 'Guest session required'; end if;
  select * into q from ninety_private.players where room_id=rid and token::text=lower(invitation) for update;
  if not found or q.guest_id is distinct from auth.uid() then raise exception 'Invalid or already used invitation'; end if;
  if q.guest_id is null and (r.closed or r.expires<=nowtime) then raise exception 'Room closed'; end if;
  q.guest_id:=auth.uid(); q.seen_at:=nowtime;
  -- Pending marks are never valid and cannot be promoted by a later call.
  select coalesce(array_agg(key::int),'{}'::int[]) into pending_keys from jsonb_each_text(q.pending) where value::timestamptz<=nowtime;
  if cardinality(pending_keys)>0 then
   select coalesce(array_agg(v),'{}'::int[]) into q.marks from unnest(q.marks) v where not v=any(pending_keys);
   q.pending:=q.pending-array(select v::text from unnest(pending_keys) v); changed:=true;
  end if;
 end if;
 mode:=coalesce(r.settings->>'n41Validation','delayed'); win:=coalesce(r.settings->>'n41Window','anytime'); delay_s:=coalesce((r.settings->>'n41Delay')::int,3);
 latest:=r.called[cardinality(r.called)];
 -- Pause only once per continuous outage; an explicit resume is respected.
 if action='state' and host and not r.closed and r.expires>nowtime and r.started_at<=nowtime and coalesce(r.settings->>'n43AutoPause','off')='on' then
  if exists(select 1 from ninety_private.players x where x.room_id=rid and x.ready and x.seen_at<nowtime-interval '45 seconds') then
   if not r.outage_latched then r.outage_latched:=true;r.paused:=true;r.next_call_at:=null;changed:=true;end if;
  elsif r.outage_latched then r.outage_latched:=false;changed:=true;end if;
 end if;
 if action<>'state' then
  if r.closed or r.expires<=nowtime then raise exception 'Room closed or expired'; end if;
  case action
   when 'ready' then
    if host or r.started_at is not null then raise exception 'Lobby only'; end if;
    q.ready:=true; changed:=true;
   when 'start' then
    if not host then raise exception 'Host only'; end if;
    if r.started_at is null then
     if exists(select 1 from ninety_private.players x where x.room_id=rid and x.encoded is null) then raise exception 'Publish tickets first'; end if;
     if not coalesce((p->>'force')::boolean,false) and exists(select 1 from ninety_private.players x where x.room_id=rid and (x.guest_id is null or not x.ready or x.seen_at is null or x.seen_at<=nowtime-interval '15 seconds')) then raise exception 'Players still waiting'; end if;
     r.started_at:=nowtime+case when coalesce(r.settings->>'n41Opening','off')='on' then make_interval(secs=>case when r.settings->>'n52Countdown' in ('3','5','10','15','20') then (r.settings->>'n52Countdown')::int else 12 end) else interval '0 seconds' end; changed:=true;
    end if;
   when 'pause' then
    if not host or r.started_at is null then raise exception 'Host only during game'; end if;
    r.paused:=true;r.next_call_at:=null;changed:=true;
   when 'resume' then
    if not host or r.started_at is null then raise exception 'Host only during game'; end if;
    r.paused:=false;r.pause_requests:='[]'::jsonb;r.next_call_at:=null;r.auto_seconds:=0;changed:=true;
   when 'pause_request' then
    if host or r.started_at is null then raise exception 'Player only during game'; end if;
    if not r.pause_requests ? q.name then r.pause_requests:=r.pause_requests||jsonb_build_array(q.name);changed:=true;end if;
   when 'announcement' then
    if not host or length(trim(coalesce(p->>'text',''))) not between 1 and 240 then raise exception 'Invalid announcement'; end if;
    r.announcement:=jsonb_build_object('text',trim(p->>'text'),'at',nowtime);changed:=true;
   when 'reaction' then
    if host or r.started_at is null or coalesce(p->>'emoji','') not in ('👏','😂','🎉','❤️','🙌','😮') then raise exception 'Invalid reaction'; end if;
    if q.last_reaction is null or q.last_reaction<nowtime-interval '2 seconds' then
     q.last_reaction:=nowtime;
     r.reaction_events:=r.reaction_events||jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'name',q.name,'emoji',p->>'emoji','at',nowtime));
     if jsonb_array_length(r.reaction_events)>60 then r.reaction_events:=r.reaction_events-0;end if;
     r.reactions:=jsonb_set(r.reactions,array[p->>'emoji'],to_jsonb(coalesce((r.reactions->>(p->>'emoji'))::bigint,0)+1),true);changed:=true;
    end if;
   when 'schedule' then
    if not host or r.started_at is null or r.paused then raise exception 'Game unavailable'; end if;
    if coalesce(p->>'seconds','') !~ '^[0-9]{1,3}$' or (p->>'seconds')::int>120 then raise exception 'Invalid interval';end if;
    r.auto_seconds:=(p->>'seconds')::int;r.next_call_at:=case when r.auto_seconds>0 then nowtime+make_interval(secs=>r.auto_seconds) else null end;changed:=true;
   when 'draw' then
    if not host then raise exception 'Host only'; end if;
    if r.started_at is null or nowtime<r.started_at then raise exception 'Wait for the opening countdown'; end if;
    if r.paused then raise exception 'Game paused';end if;
    if cardinality(r.called)>=90 then raise exception 'All numbers called'; end if;
    r.called:=array_append(r.called,r.deck[cardinality(r.called)+1]);r.next_call_at:=case when r.auto_seconds>0 and cardinality(r.called)<90 then nowtime+make_interval(secs=>r.auto_seconds) else null end; changed:=true;
   when 'close' then
    if not host then raise exception 'Host only'; end if; r.closed:=true;r.next_call_at:=null; changed:=true;
   when 'mark' then
    if host or r.paused or r.started_at is null or nowtime<r.started_at then raise exception 'Game not started'; end if;
    if coalesce(p->>'number','') !~ '^[0-9]{1,2}$' then raise exception 'Invalid number'; end if;
    n:=(p->>'number')::int;
    if n<1 or not exists(select 1 from jsonb_array_elements(q.ticket) rr cross join lateral jsonb_array_elements_text(rr.value) v where v.value::int=n) then raise exception 'Number not on ticket'; end if;
    if not (p ? 'marked') or jsonb_typeof(p->'marked')<>'boolean' then raise exception 'Invalid marking action'; end if;
    if not (p->>'marked')::boolean then
     q.marks:=array_remove(q.marks,n);q.valid_marks:=array_remove(q.valid_marks,n);q.pending:=q.pending-n::text;changed:=true;
    elsif not n=any(q.marks) then
     idx:=array_position(r.called,n);
     eligible:=idx is not null and (win='anytime' or win='recent' and idx>cardinality(r.called)-3 or win='current' and idx=cardinality(r.called));
     if eligible then q.marks:=array_append(q.marks,n);q.valid_marks:=array_append(q.valid_marks,n);new_valid:=true;changed:=true;
     elsif q.blocked_until is null or q.blocked_until<=nowtime then
      select coalesce(array_agg(v),'{}'::timestamptz[]) into q.invalid_times from unnest(q.invalid_times) v where v>nowtime-interval '2 seconds';
      q.invalid_times:=array_append(q.invalid_times,nowtime);
      if cardinality(q.invalid_times)>=5 then q.blocked_until:=nowtime+interval '3 seconds'; end if;
      if mode<>'instant' then q.marks:=array_append(q.marks,n); if mode='delayed' then q.pending:=q.pending||jsonb_build_object(n::text,nowtime+make_interval(secs=>delay_s)); end if; changed:=true; end if;
     end if;
    end if;
    -- Automatic pattern evaluation from confirmed marks, not client-supplied claims.
    if latest is not null and new_valid then
     for typ in select value from jsonb_array_elements_text(r.games) order by case value when 'house1' then 0 when 'house2' then 2 else 1 end loop
      if not ninety_private.won(q.ticket,q.valid_marks,typ) then continue; end if;
      if typ='house2' and (not r.winners ? 'house1' or r.winners->'house1'->'list' ? q.name or r.winners->'house1'->'winningNumbers' ? latest::text) then continue; end if;
      if not r.winners ? typ then
       r.winners:=r.winners||jsonb_build_object(typ,jsonb_build_object('list',jsonb_build_array(q.name),'winningNumbers',jsonb_build_object(latest::text,jsonb_build_array(q.name))));changed:=true;
      elsif r.winners->typ->'winningNumbers' ? latest::text and not (r.winners->typ->'list' ? q.name) then
       oldlist:=r.winners->typ->'list'||jsonb_build_array(q.name);
       r.winners:=jsonb_set(jsonb_set(r.winners,array[typ,'list'],oldlist),array[typ,'winningNumbers',latest::text],oldlist);changed:=true;
      end if;
     end loop;
    end if;
   when 'claim' then raise exception 'Automatic verification enabled; update your client';
   else raise exception 'Invalid action';
  end case;
 end if;
 if not host then update ninety_private.players set guest_id=q.guest_id,seen_at=q.seen_at,ready=q.ready,marks=q.marks,valid_marks=q.valid_marks,pending=q.pending,invalid_times=q.invalid_times,blocked_until=q.blocked_until,last_reaction=q.last_reaction where room_id=rid and phone=q.phone; end if;
 if changed then r.revision:=r.revision+1; update ninety_private.rooms set called=r.called,winners=r.winners,closed=r.closed,revision=r.revision,started_at=r.started_at,paused=r.paused,outage_latched=r.outage_latched,pause_requests=r.pause_requests,announcement=r.announcement,reactions=r.reactions,reaction_events=r.reaction_events,auto_seconds=r.auto_seconds,next_call_at=r.next_call_at where id=rid; end if;
 select coalesce(jsonb_agg(jsonb_build_object('name',x.name,'joined',x.guest_id is not null,'ready',x.ready,'online',coalesce(x.seen_at>nowtime-interval '15 seconds',false),'status',case when x.guest_id is null then 'Not joined' when x.seen_at is null or x.seen_at<nowtime-interval '45 seconds' then 'Offline' when x.seen_at<nowtime-interval '15 seconds' then 'Reconnecting' when r.started_at is not null then 'Online' when x.ready then 'Ready' else 'Joined' end) order by x.name),'[]'::jsonb) into roster from ninety_private.players x where x.room_id=rid;
 result:=jsonb_build_object('protocol',41,'room',rid,'called',r.called,'winners',r.winners,'closed',r.closed or r.expires<=nowtime,'revision',r.revision,'startedAt',r.started_at,'settings',r.settings,'roster',roster,'serverNow',nowtime,'paused',r.paused,'announcement',r.announcement,'reactions',r.reactions,'reactionEvents',r.reaction_events,'nextCallAt',r.next_call_at,'finale',r.finale);
 if host then result:=result||jsonb_build_object('pauseRequests',r.pause_requests);end if;
 if not host then result:=result||jsonb_build_object('name',q.name,'ticket',q.ticket,'games',r.games,'prizes',r.prizes,'marks',q.marks,'ready',q.ready); end if;
 return result;
end; $$;




-- Include the V5.1.1 ambiguous-column hotfix in this migration.
create or replace function public.ninety_create_v51(p jsonb, bonus jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare outp jsonb; rid uuid; r ninety_private.rooms%rowtype; old jsonb; cfg jsonb:=bonus-'players'; a jsonb; q jsonb; v jsonb; g text; typ text; i int:=0; n int; budget int; total bigint:=0; special_sum bigint:=0;
begin
 if not public.ninety_is_host() then raise exception 'Host only';end if;
 if jsonb_typeof(bonus) is distinct from 'object' or pg_column_size(bonus)>2000000 or jsonb_typeof(bonus->'players') is distinct from 'array' or jsonb_typeof(cfg->'enabled') is distinct from 'array' or jsonb_typeof(cfg->'budgets') is distinct from 'object' or jsonb_typeof(cfg->'survey') is distinct from 'boolean' then raise exception 'Invalid bonus configuration';end if;
 perform ninety_private.n51_int(cfg->'kitty',0,100000000);perform ninety_private.n51_int(cfg->'skillPool',0,100000000);perform ninety_private.n51_int(cfg->'attempts',1,5);perform ninety_private.n51_int(cfg->'miniDelay',1,3600);perform ninety_private.n51_int(cfg->'specialDelay',1,3600);perform ninety_private.n51_int(cfg->'laterDelay',1,3600);
 perform ninety_private.n51_int(cfg->'mathTime',5,30);perform ninety_private.n51_int(cfg->'mathCount',3,10);perform ninety_private.n51_int(cfg->'mathWin',1,(cfg->>'mathCount')::int);perform ninety_private.n51_int(cfg->'starTotal',5,20);perform ninety_private.n51_int(cfg->'starWin',1,(cfg->>'starTotal')::int);perform ninety_private.n51_int(cfg->'memoryTime',20,120);perform ninety_private.n51_int(cfg->'colorTime',10,60);perform ninety_private.n51_int(cfg->'quizTime',5,60);perform ninety_private.n51_int(cfg->'quizWin',1,10);
 if coalesce(cfg->>'mathDifficulty','') not in ('easy','medium','tough') or coalesce(cfg->>'starDifficulty','') not in ('easy','medium','tough') or coalesce(cfg->>'metroDifficulty','') not in ('easy','medium','hard') or coalesce(cfg->>'memoryTiles','') not in ('8','12','16','20') then raise exception 'Invalid bonus difficulty';end if;
 for g in select value from jsonb_array_elements_text(cfg->'enabled') loop if g not in ('quickmath','catchstar','memorymatch','colorreflex','quiz','speedtap','oddspark','metroflash') then raise exception 'Invalid mini-game';end if;end loop;
 if (select count(distinct value) from jsonb_array_elements_text(cfg->'enabled'))<>jsonb_array_length(cfg->'enabled') then raise exception 'Duplicate mini-game';end if;
 if (cfg->>'skillPool')::int>0 and not exists(select 1 from jsonb_array_elements_text(cfg->'enabled') as enabled_game(game_code) where enabled_game.game_code<>'quiz' or not (cfg->>'survey')::boolean) then raise exception 'Skill budget requires a prize game';end if;
 outp:=public.ninety_create_v43(p);rid:=(outp->>'room')::uuid;select * into r from ninety_private.rooms where id=rid for update;
 select config into old from ninety_private.bonus_rooms_v51 where room_id=rid;
 if found then
  if old is distinct from bonus then raise exception 'Bonus configuration changed; create a new room';end if;
  return outp||jsonb_build_object('bonusVersion',51);
 end if;
 if r.started_at is not null or exists(select 1 from ninety_private.players x where x.room_id=rid and x.encoded is not null) then raise exception 'Existing rooms cannot be converted; create a fresh room';end if;
 if jsonb_array_length(bonus->'players')<>(select count(*) from ninety_private.players where room_id=rid) then raise exception 'Bonus roster mismatch';end if;
 insert into ninety_private.bonus_rooms_v51 values(rid,bonus);
 for a in select value from jsonb_array_elements(bonus->'players') loop
  i:=i+1;
  if jsonb_typeof(a->'questions') is distinct from 'array' or jsonb_array_length(a->'questions')>500 or jsonb_typeof(a->'special') is distinct from 'object' then raise exception 'Invalid player activities';end if;
  if cfg->'enabled' ? 'quiz' then
   if jsonb_array_length(a->'questions')=0 or (not (cfg->>'survey')::boolean and jsonb_array_length(a->'questions')<(cfg->>'quizWin')::int) then raise exception 'Not enough quiz/survey questions for a player';end if;
   for q in select value from jsonb_array_elements(a->'questions') loop
    if jsonb_typeof(q->'question') is distinct from 'string' or length(q->>'question') not between 1 and 4000 or jsonb_typeof(q->'options') is distinct from 'array' or jsonb_array_length(q->'options') not between 2 and 20 then raise exception 'Invalid question';end if;
    for v in select value from jsonb_array_elements(q->'options') loop if jsonb_typeof(v)<>'string' or length(v#>>'{}') not between 1 and 2000 then raise exception 'Invalid question option';end if;end loop;
    if not (cfg->>'survey')::boolean then perform ninety_private.n51_int(q->'correct',0,jsonb_array_length(q->'options')-1);end if;
   end loop;
  end if;
  for typ,v in select key,value from jsonb_each(a->'special') loop if typ not in ('golden','diamond','silver','bronze') then raise exception 'Invalid special ticket';end if;perform ninety_private.n51_int(v,0,100000000);end loop;
  insert into ninety_private.bonus_seats_v51(room_id,phone,position,questions,special) values(rid,a->>'phone',i,a->'questions',a->'special');
 end loop;
 for typ in select unnest(array['golden','diamond','silver','bronze']) loop
  budget:=ninety_private.n51_int(cfg->'budgets'->typ,0,100000000);
  select coalesce(sum(coalesce((x.special->>typ)::bigint,0)),0) into special_sum from ninety_private.bonus_seats_v51 x where x.room_id=rid;
  if special_sum<>budget then raise exception 'Special-ticket allocations do not match budget';end if;total:=total+budget;
 end loop;
 if total+(cfg->>'skillPool')::bigint+(select coalesce(sum(value::bigint),0) from jsonb_each_text(r.prizes))>(cfg->>'kitty')::bigint then raise exception 'Prize budgets exceed kitty';end if;
 return outp||jsonb_build_object('bonusVersion',51);
end$$;
revoke all on function public.ninety_create_v51(jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.ninety_create_v51(jsonb,jsonb) to authenticated;

-- Continuous-play links are private and are removed when either room is purged.
alter table ninety_private.rooms add column if not exists round_number integer not null default 1;
create table if not exists ninety_private.round_links_v52(
 previous_room uuid primary key references ninety_private.rooms(id) on delete cascade,
 next_room uuid unique not null references ninety_private.rooms(id) on delete cascade,
 auto_ready boolean not null default false,
 check(previous_room<>next_room)
);
alter table ninety_private.round_links_v52 enable row level security;
revoke all on ninety_private.round_links_v52 from public,anon,authenticated;

-- A single successor per completed room. Serialize concurrent replay requests,
-- and retain the existing V5.1 validation and idempotent creation path.
create or replace function public.ninety_create_replay_v52(previous_id uuid,p jsonb,bonus jsonb,automatic boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare old_room ninety_private.rooms%rowtype; next_room_id uuid; linked ninety_private.round_links_v52%rowtype;
 created jsonb; new_room ninety_private.rooms%rowtype; old_bonus jsonb; request_key text:=nullif(p->>'requestId',''); allow_auto boolean:=false;
begin
 if not public.ninety_is_host() then raise exception 'Host only';end if;
 select r.* into old_room from ninety_private.rooms r where r.id=previous_id and r.host_id=auth.uid() for update;
 if not found or old_room.completed_at is null or not old_room.closed or old_room.cancelled_at is not null or old_room.host_ledger is null then raise exception 'Finish and publish the previous game first';end if;
 if request_key is null or length(request_key)>100 then raise exception 'Replay request ID required';end if;
 if jsonb_typeof(p->'players') is distinct from 'array' or jsonb_array_length(p->'players')<>(select count(*) from ninety_private.players q where q.room_id=previous_id) or exists(select 1 from jsonb_array_elements(p->'players') as j(item) where not exists(select 1 from ninety_private.players q where q.room_id=previous_id and q.phone=j.item->>'phone' and q.name=j.item->>'name')) then raise exception 'Replay requires the same team. Create a separate game to change players.';end if;
 select l.* into linked from ninety_private.round_links_v52 l where l.previous_room=previous_id;
 if found then
  select r.* into new_room from ninety_private.rooms r where r.id=linked.next_room;
  if not found or new_room.request_id is distinct from request_key then raise exception 'The next round already exists. Resume its saved host game instead of creating a duplicate.';end if;
  created:=public.ninety_create_v51(p,bonus);
  if created->>'room' is distinct from linked.next_room::text then raise exception 'Replay room mismatch';end if;
  return created||jsonb_build_object('round',new_room.round_number,'autoReady',linked.auto_ready);
 end if;
 if exists(select 1 from ninety_private.rooms r where r.host_id=auth.uid() and r.request_id=request_key) then raise exception 'Replay request belongs to another game';end if;
 created:=public.ninety_create_v51(p,bonus);next_room_id:=(created->>'room')::uuid;
 select r.* into new_room from ninety_private.rooms r where r.id=next_room_id for update;
 select b.config into old_bonus from ninety_private.bonus_rooms_v51 b where b.room_id=previous_id;
 -- Auto-ready is allowed only for an unchanged format, budget and rules.
 -- The first V5.2 replay from V5.1 may have a different countdown; that
 -- presentation preference is not a change to the prize or game rules.
 allow_auto:=coalesce(automatic,false) and old_room.games=new_room.games and old_room.prizes=new_room.prizes
   and (old_room.settings-'n52Countdown')=(new_room.settings-'n52Countdown')
   and old_bonus is not null and (old_bonus-'players')=(bonus-'players');
 update ninety_private.rooms r set round_number=old_room.round_number+1 where r.id=next_room_id;
 -- Keep guest ownership, never reuse invitation tokens or carry marks/rewards.
 -- The guest must prove ownership of the old AND new seat before obtaining its new invitation.
 update ninety_private.players n set guest_id=o.guest_id,ready=false,seen_at=null
 from ninety_private.players o where o.room_id=previous_id and n.room_id=next_room_id and n.phone=o.phone and n.name=o.name;
 insert into ninety_private.round_links_v52(previous_room,next_room,auto_ready) values(previous_id,next_room_id,coalesce(allow_auto,false));
 return created||jsonb_build_object('round',old_room.round_number+1,'autoReady',coalesce(allow_auto,false));
end$$;

-- Guest handoff: old token alone is insufficient. Both seat owners must match
-- the current anonymous Supabase session. The endpoint returns only that seat.
create or replace function public.ninety_next_round_v52(rid uuid,invitation text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare seat ninety_private.players%rowtype; next_seat ninety_private.players%rowtype; new_room ninety_private.rooms%rowtype; linked ninety_private.round_links_v52%rowtype;
begin
 if auth.uid() is null or not coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then raise exception 'Guest session required';end if;
 select q.* into seat from ninety_private.players q where q.room_id=rid and q.token::text=lower(invitation) and q.guest_id=auth.uid();
 if not found then raise exception 'Invalid invitation or guest session';end if;
 select l.* into linked from ninety_private.round_links_v52 l where l.previous_room=rid;
 if not found then return null;end if;
 select r.* into new_room from ninety_private.rooms r where r.id=linked.next_room and r.expires>clock_timestamp() and r.cancelled_at is null;
 if not found then return null;end if;
 select q.* into next_seat from ninety_private.players q where q.room_id=new_room.id and q.phone=seat.phone and q.name=seat.name and q.guest_id=auth.uid();
 if not found or next_seat.encoded is null then return null;end if;
 return jsonb_build_object('room',new_room.id,'code',new_room.code,'token',next_seat.token::text,'encoded',next_seat.encoded,'round',new_room.round_number,'autoReady',linked.auto_ready and new_room.started_at is null and not new_room.closed);
end$$;

-- Keep every V5.1 action and server reward check in place.
create or replace function public.ninety_action_v52(rid uuid,action text,invitation text,p jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare answer jsonb; rn integer;
begin
 answer:=public.ninety_action_v51(rid,action,invitation,p);
 select r.round_number into rn from ninety_private.rooms r where r.id=rid;
 return answer||jsonb_build_object('round',coalesce(rn,1));
end$$;
revoke all on function public.ninety_create_replay_v52(uuid,jsonb,jsonb,boolean),public.ninety_next_round_v52(uuid,text),public.ninety_action_v52(uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.ninety_create_replay_v52(uuid,jsonb,jsonb,boolean),public.ninety_next_round_v52(uuid,text),public.ninety_action_v52(uuid,text,text,jsonb) to authenticated;


-- ===== 06: upgrade-v5.3.sql =====
-- Install after V5.2. Presentation preferences only.
do $$ begin if to_regprocedure('public.ninety_create_replay_v52(uuid,jsonb,jsonb,boolean)') is null then raise exception 'Install V5.2 first'; end if; end $$;
create or replace function public.ninety_create_v43(p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; rid uuid; audio text:=coalesce(p->'settings'->>'n43Audio','host'); auto_pause text:=coalesce(p->'settings'->>'n43AutoPause','off'); request_key text:=nullif(p->>'requestId',''); existing ninety_private.rooms%rowtype; tokens jsonb;
begin
 if not public.ninety_is_host() then raise exception 'Host only';end if;
 if audio not in ('host','players','everyone','silent') or auto_pause not in ('on','off') then raise exception 'Invalid live settings';end if;
 if request_key is not null then
  if length(request_key)>100 then raise exception 'Invalid room request ID';end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||':'||request_key,0));
  select * into existing from ninety_private.rooms r where r.host_id=auth.uid() and r.request_id=request_key;
  if found then
   if existing.closed or existing.expires<=clock_timestamp() then raise exception 'This game request is already closed. Create a fresh game.';end if;
   -- A retry must refer to the same roster, tickets, rules and prizes.
   if existing.games is distinct from p->'games' or existing.prizes is distinct from p->'prizes' or (select count(*) from ninety_private.players q where q.room_id=existing.id)<>jsonb_array_length(p->'players') or exists(select 1 from jsonb_array_elements(p->'players') as j(item) where not exists(select 1 from ninety_private.players q where q.room_id=existing.id and q.phone=j.item->>'phone' and q.name=j.item->>'name' and q.ticket=j.item->'ticket')) or exists(select 1 from jsonb_each_text(existing.settings) k where k.value is distinct from p->'settings'->>k.key) then raise exception 'This game request has different rules or players. Start a fresh game.';end if;
   select jsonb_object_agg(q.phone,q.token::text) into tokens from ninety_private.players q where q.room_id=existing.id;
   return jsonb_build_object('room',existing.id,'code',existing.code,'host','host','tokens',tokens,'published',not exists(select 1 from ninety_private.players q where q.room_id=existing.id and q.encoded is null));
  end if;
 end if;
 result:=public.ninety_create_v42(p);rid:=(result->>'room')::uuid;
 update ninety_private.rooms set settings=settings||jsonb_build_object('n43Audio',audio,'n43AutoPause',auto_pause,'notificationTheme',case when p->'settings'->>'notificationTheme' in ('default','neon','royal','aurora','matrix','obsidian','sunrise','velvet','pearl','prismflash') then p->'settings'->>'notificationTheme' else 'default' end,'adminPopupDuration',case when coalesce(p->'settings'->>'adminPopupDuration','') ~ '^([1-9]|[12][0-9]|30)$' then p->'settings'->>'adminPopupDuration' else '5' end,'playerPopupDuration',case when coalesce(p->'settings'->>'playerPopupDuration','') ~ '^([1-9]|[12][0-9]|30)$' then p->'settings'->>'playerPopupDuration' else '5' end) where id=rid;
 if p->'settings' ? 'n52Countdown' then
  if coalesce(p->'settings'->>'n52Countdown','') not in ('3','5','10','15','20') then raise exception 'Invalid cinematic countdown';end if;
  update ninety_private.rooms set settings=settings||jsonb_build_object('n52Countdown',p->'settings'->>'n52Countdown') where id=rid;
 end if;
 if p->'settings' ? 'n41CinematicStyle' then
  if coalesce(p->'settings'->>'n41CinematicStyle','') not in ('signature','orbit','marquee','midnight') then raise exception 'Invalid cinematic style';end if;
  update ninety_private.rooms set settings=settings||jsonb_build_object('n41CinematicStyle',p->'settings'->>'n41CinematicStyle') where id=rid;
 end if;
 if p->'settings' ? 'n41AudioDefault' then
  if coalesce(p->'settings'->>'n41AudioDefault','') not in ('on','off') then raise exception 'Invalid player caller default';end if;
  update ninety_private.rooms set settings=settings||jsonb_build_object('n41AudioDefault',p->'settings'->>'n41AudioDefault') where id=rid;
 end if;
 if request_key is not null then update ninety_private.rooms set request_id=request_key where id=rid;end if;
 return result;
end;$$;

create or replace function public.ninety_create_replay_v52(previous_id uuid,p jsonb,bonus jsonb,automatic boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare old_room ninety_private.rooms%rowtype; next_room_id uuid; linked ninety_private.round_links_v52%rowtype;
 created jsonb; new_room ninety_private.rooms%rowtype; old_bonus jsonb; request_key text:=nullif(p->>'requestId',''); allow_auto boolean:=false;
begin
 if not public.ninety_is_host() then raise exception 'Host only';end if;
 select r.* into old_room from ninety_private.rooms r where r.id=previous_id and r.host_id=auth.uid() for update;
 if not found or old_room.completed_at is null or not old_room.closed or old_room.cancelled_at is not null or old_room.host_ledger is null then raise exception 'Finish and publish the previous game first';end if;
 if request_key is null or length(request_key)>100 then raise exception 'Replay request ID required';end if;
 if jsonb_typeof(p->'players') is distinct from 'array' or jsonb_array_length(p->'players')<>(select count(*) from ninety_private.players q where q.room_id=previous_id) or exists(select 1 from jsonb_array_elements(p->'players') as j(item) where not exists(select 1 from ninety_private.players q where q.room_id=previous_id and q.phone=j.item->>'phone' and q.name=j.item->>'name')) then raise exception 'Replay requires the same team. Create a separate game to change players.';end if;
 select l.* into linked from ninety_private.round_links_v52 l where l.previous_room=previous_id;
 if found then
  select r.* into new_room from ninety_private.rooms r where r.id=linked.next_room;
  if not found or new_room.request_id is distinct from request_key then raise exception 'The next round already exists. Resume its saved host game instead of creating a duplicate.';end if;
  created:=public.ninety_create_v51(p,bonus);
  if created->>'room' is distinct from linked.next_room::text then raise exception 'Replay room mismatch';end if;
  return created||jsonb_build_object('round',new_room.round_number,'autoReady',linked.auto_ready);
 end if;
 if exists(select 1 from ninety_private.rooms r where r.host_id=auth.uid() and r.request_id=request_key) then raise exception 'Replay request belongs to another game';end if;
 created:=public.ninety_create_v51(p,bonus);next_room_id:=(created->>'room')::uuid;
 select r.* into new_room from ninety_private.rooms r where r.id=next_room_id for update;
 select b.config into old_bonus from ninety_private.bonus_rooms_v51 b where b.room_id=previous_id;
 -- Auto-ready is allowed only for an unchanged format, budget and rules.
 -- The first V5.2 replay from V5.1 may have a different countdown; that
 -- presentation preference is not a change to the prize or game rules.
 allow_auto:=coalesce(automatic,false) and old_room.games=new_room.games and old_room.prizes=new_room.prizes
   and (old_room.settings-ARRAY['n52Countdown','n41CinematicStyle','n41AudioDefault'])=(new_room.settings-ARRAY['n52Countdown','n41CinematicStyle','n41AudioDefault'])
   and old_bonus is not null and (old_bonus-'players')=(bonus-'players');
 update ninety_private.rooms r set round_number=old_room.round_number+1 where r.id=next_room_id;
 -- Keep guest ownership, never reuse invitation tokens or carry marks/rewards.
 -- The guest must prove ownership of the old AND new seat before obtaining its new invitation.
 update ninety_private.players n set guest_id=o.guest_id,ready=false,seen_at=null
 from ninety_private.players o where o.room_id=previous_id and n.room_id=next_room_id and n.phone=o.phone and n.name=o.name;
 insert into ninety_private.round_links_v52(previous_room,next_room,auto_ready) values(previous_id,next_room_id,coalesce(allow_auto,false));
 return created||jsonb_build_object('round',old_room.round_number+1,'autoReady',coalesce(allow_auto,false));
end$$;

-- ===== 07: upgrade-v5.4.sql =====
-- V5.4 recovery preview. Install after V5.3; test in staging first.
do $$ begin
 if to_regprocedure('public.ninety_create_replay_v52(uuid,jsonb,jsonb,boolean)') is null or to_regprocedure('public.ninety_bonus_v51(uuid,text,text,jsonb)') is null then raise exception 'Install V5.3 and its prerequisites first'; end if;
end $$;
alter table ninety_private.rooms add column if not exists n54_waiting_expiry timestamptz;
-- Keep the old expiry for history and restore a finite retention window on closure.
create or replace function ninety_private.n54_room_expiry() returns trigger language plpgsql set search_path='' as $$
begin
 if new.protocol=41 and new.started_at is not null and not new.closed then
  new.n54_waiting_expiry:=coalesce(new.n54_waiting_expiry,new.expires);
  new.expires:='infinity'::timestamptz;
 elsif new.protocol=41 and new.closed and new.expires='infinity'::timestamptz then
  new.expires:=greatest(coalesce(new.n54_waiting_expiry,clock_timestamp()),clock_timestamp()+interval '7 days');
 end if;
 return new;
end $$;
drop trigger if exists n54_room_expiry on ninety_private.rooms;
create trigger n54_room_expiry before update of started_at,closed,expires on ninety_private.rooms for each row execute function ninety_private.n54_room_expiry();
-- Do not silently resurrect rooms already expired when the upgrade is installed.
update ninety_private.rooms set expires=expires where protocol=41 and started_at is not null and not closed and expires>clock_timestamp();
create or replace function public.ninety_extend_v54(rid uuid,hours integer) returns jsonb language plpgsql security definer set search_path='' as $$
declare r ninety_private.rooms%rowtype;
begin
 if not public.ninety_is_host() then raise exception 'Host only';end if;
 if hours is null or hours not between 1 and 168 then raise exception 'Choose 1–168 hours';end if;
 select x.* into r from ninety_private.rooms x where x.id=rid and x.host_id=auth.uid() for update;
 if not found or r.closed or r.protocol<>41 then raise exception 'Room unavailable';end if;
 update ninety_private.rooms x set expires=greatest(case when isfinite(r.expires) then r.expires else clock_timestamp() end,clock_timestamp()+make_interval(hours=>hours)), revision=x.revision+1 where x.id=rid returning x.* into r;
 return jsonb_build_object('activeProtected',not isfinite(r.expires),'expires',case when isfinite(r.expires) then r.expires else null end);
end $$;
-- One pending request per seat. Only authenticated guests holding the exact invitation can request.
create table if not exists ninety_private.n54_transfers(
 room_id uuid not null, phone text not null, request_id uuid not null unique default gen_random_uuid(),
 old_guest uuid not null, new_guest uuid not null, requested_at timestamptz not null default clock_timestamp(),
 primary key(room_id,phone), foreign key(room_id,phone) references ninety_private.players(room_id,phone) on delete cascade);
alter table ninety_private.n54_transfers enable row level security;
revoke all on ninety_private.n54_transfers from public,anon,authenticated;
create or replace function public.ninety_request_transfer_v54(code text,invitation text) returns text language plpgsql security definer set search_path='' as $$
declare r ninety_private.rooms%rowtype; q ninety_private.players%rowtype; t ninety_private.n54_transfers%rowtype; uid uuid:=auth.uid();
begin
 if uid is null or not coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then raise exception 'Guest session required';end if;
 select x.* into r from ninety_private.rooms x where x.code=ninety_request_transfer_v54.code and x.protocol=41 for update;
 if not found or r.closed or r.expires<=clock_timestamp() then raise exception 'Room unavailable';end if;
 select x.* into q from ninety_private.players x where x.room_id=r.id and x.token::text=lower(invitation) for update;
 if not found or q.encoded is null or q.guest_id is null then raise exception 'Invitation unavailable';end if;
 if q.guest_id=uid then return 'approved';end if;
 if exists(select 1 from ninety_private.players x where x.room_id=r.id and x.guest_id=uid) then raise exception 'This session already owns a different ticket';end if;
 select x.* into t from ninety_private.n54_transfers x where x.room_id=r.id and x.phone=q.phone;
 if found and t.requested_at>clock_timestamp()-interval '5 minutes' then
  if t.new_guest=uid and t.old_guest=q.guest_id then return 'pending';end if;
  raise exception 'A request is already pending. Ask your host to review it.';
 end if;
 insert into ninety_private.n54_transfers(room_id,phone,old_guest,new_guest) values(r.id,q.phone,q.guest_id,uid)
 on conflict(room_id,phone) do update set request_id=gen_random_uuid(),old_guest=excluded.old_guest,new_guest=excluded.new_guest,requested_at=clock_timestamp();
 return 'pending';
end $$;
create or replace function public.ninety_transfers_v54(rid uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not public.ninety_is_host() or not exists(select 1 from ninety_private.rooms r where r.id=rid and r.host_id=auth.uid()) then raise exception 'Host only';end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('id',t.request_id,'name',q.name,'at',t.requested_at) order by t.requested_at),'[]'::jsonb) from ninety_private.n54_transfers t join ninety_private.players q on q.room_id=t.room_id and q.phone=t.phone where t.room_id=rid and t.old_guest=q.guest_id and t.requested_at>clock_timestamp()-interval '5 minutes');
end $$;
create or replace function public.ninety_decide_transfer_v54(rid uuid,request uuid,approve boolean) returns boolean language plpgsql security definer set search_path='' as $$
declare r ninety_private.rooms%rowtype; t ninety_private.n54_transfers%rowtype; q ninety_private.players%rowtype;
begin
 if not public.ninety_is_host() then raise exception 'Host only';end if;
 select x.* into r from ninety_private.rooms x where x.id=rid and x.host_id=auth.uid() for update;
 if not found or r.closed or r.expires<=clock_timestamp() then raise exception 'Room unavailable';end if;
 select x.* into t from ninety_private.n54_transfers x where x.room_id=rid and x.request_id=request for update;
 if not found or t.requested_at<=clock_timestamp()-interval '5 minutes' then raise exception 'Request expired';end if;
 select x.* into q from ninety_private.players x where x.room_id=rid and x.phone=t.phone for update;
 if not found or q.guest_id is distinct from t.old_guest then raise exception 'Ticket access changed';end if;
 if approve is true then
  if exists(select 1 from ninety_private.players x where x.room_id=rid and x.guest_id=t.new_guest) then raise exception 'New session already has a ticket';end if;
  -- Preserve all marks, attempts, winnings, encoded ticket, and token. Old guest loses access.
  update ninety_private.players x set guest_id=t.new_guest,seen_at=null,ready=false where x.room_id=rid and x.phone=t.phone;
  update ninety_private.rooms x set revision=x.revision+1 where x.id=rid;
 end if;
 delete from ninety_private.n54_transfers x where x.request_id=request;
 return true;
end $$;
revoke all on function public.ninety_extend_v54(uuid,integer),public.ninety_request_transfer_v54(text,text),public.ninety_transfers_v54(uuid),public.ninety_decide_transfer_v54(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.ninety_extend_v54(uuid,integer),public.ninety_request_transfer_v54(text,text),public.ninety_transfers_v54(uuid),public.ninety_decide_transfer_v54(uuid,uuid,boolean) to authenticated;
notify pgrst,'reload schema';

-- ===== 08: upgrade-v5.4.1.sql =====
-- Lightweight host recovery. Install AFTER upgrade-v5.4.sql. Staging first.
do $$begin
 if to_regprocedure('public.ninety_extend_v54(uuid,integer)') is null or to_regprocedure('public.ninety_action_v52(uuid,text,text,jsonb)') is null then raise exception 'Install V5.4 and its prerequisites first'; end if;
end$$;
create table if not exists ninety_private.host_recovery_v541 (
 room_id uuid primary key references ninety_private.rooms(id) on delete cascade,
 config jsonb not null, controller uuid not null,
 saved_at timestamptz not null default clock_timestamp());
alter table ninety_private.host_recovery_v541 enable row level security;
revoke all on ninety_private.host_recovery_v541 from public,anon,authenticated;
-- Backup once; retries never replace a previous backup or seize controls.
create or replace function public.ninety_backup_v541(rid uuid, cfg jsonb, controller_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare r ninety_private.rooms%rowtype;
begin
 if not public.ninety_is_host() or controller_id is null then raise exception 'Host only';end if;
 select x.* into r from ninety_private.rooms x where x.id=rid and x.host_id=auth.uid() for update;
 if not found or r.protocol<>41 or r.closed or r.cancelled_at is not null or r.completed_at is not null then raise exception 'Unfinished Connected room required';end if;
 if jsonb_typeof(cfg) is distinct from 'object' or octet_length(cfg::text)>131072 or cfg->>'gameSessionId' is distinct from r.request_id or cfg->>'sequenceMode' is distinct from 'manual' or cfg->>'fundVersion' is distinct from '2' then raise exception 'Invalid recovery configuration';end if;
 if cfg ?| array['players','tickets','calledNumbers','winners','connectedManual','predeterminedSequence','miniGameVerifiedCodes','autoPlayInterval','password','passKey1','passKey2'] then raise exception 'Recovery configuration contains excluded data';end if;
 if not exists(select 1 from ninety_private.bonus_rooms_v51 b where b.room_id=rid) then raise exception 'Only current automatic-verification rooms are supported';end if;
 insert into ninety_private.host_recovery_v541(room_id,config,controller) values(rid,cfg,controller_id) on conflict(room_id) do nothing;
 return exists(select 1 from ninety_private.host_recovery_v541 h where h.room_id=rid and h.controller=controller_id);
end$$;
-- History is still fetched once, with a small availability flag.
create or replace function public.ninety_history_v541() returns jsonb language plpgsql security definer set search_path='' as $$
declare items jsonb;
begin
 if not public.ninety_is_host() then raise exception 'Host only';end if;
 items:=public.ninety_history_v437();
 return (select coalesce(jsonb_agg(j.value||jsonb_build_object('recoverable',exists(select 1 from ninety_private.host_recovery_v541 h where h.room_id=(j.value->>'id')::uuid) and j.value->>'status' in ('Waiting','Active','Paused','Expired')) order by j.ord),'[]'::jsonb) from jsonb_array_elements(items) with ordinality j(value,ord));
end$$;
-- Read-only preparation: no controller change until client validates the reconstruction.
create or replace function public.ninety_restore_v541(rid uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare r ninety_private.rooms%rowtype; cfg jsonb; roster jsonb; tokens jsonb; published boolean; live_state jsonb;
begin
 if not public.ninety_is_host() then raise exception 'Host only';end if;
 select x.* into r from ninety_private.rooms x where x.id=rid and x.host_id=auth.uid() for update;
 if not found or r.protocol<>41 or r.closed or r.cancelled_at is not null or r.completed_at is not null then raise exception 'Unfinished Connected room required';end if;
 if r.expires<=clock_timestamp() then raise exception 'Extend invitation validity first';end if;
 select h.config into cfg from ninety_private.host_recovery_v541 h where h.room_id=rid;
 if not found then raise exception 'No recovery configuration. Open the original host browser and enable cloud recovery.';end if;
 select jsonb_agg(jsonb_build_object('name',q.name,'phone',q.phone,'ticket',q.ticket) order by b.position),jsonb_object_agg(q.phone,q.token::text),bool_and(q.encoded is not null) into roster,tokens,published from ninety_private.players q join ninety_private.bonus_seats_v51 b on b.room_id=q.room_id and b.phone=q.phone where q.room_id=rid;
 if roster is null or jsonb_array_length(roster)<>(select count(*) from ninety_private.players q where q.room_id=rid) then raise exception 'Incomplete recovery roster';end if;
 live_state:=public.ninety_action_v52(rid,'state','host','{}'::jsonb);
 return jsonb_build_object('config',cfg,'players',roster,'games',r.games,'prizes',r.prizes,'access',jsonb_build_object('room',r.id,'code',r.code,'host','host','tokens',tokens,'published',published,'round',r.round_number,'bonusVersion',51,'closed',false,'startedAt',r.started_at,'n541Recovery',true),'state',live_state);
end$$;
-- Explicit host handoff, no changes to player identities, tickets, calls or winnings.
create or replace function public.ninety_takeover_v541(rid uuid, controller_id uuid) returns boolean language plpgsql security definer set search_path='' as $$
declare r ninety_private.rooms%rowtype;
begin
 if not public.ninety_is_host() or controller_id is null then raise exception 'Host only';end if;
 select x.* into r from ninety_private.rooms x where x.id=rid and x.host_id=auth.uid() for update;
 if not found or r.closed or r.expires<=clock_timestamp() then raise exception 'Room unavailable';end if;
 update ninety_private.host_recovery_v541 h set controller=controller_id where h.room_id=rid;
 if not found then raise exception 'No recovery configuration';end if;
 update ninety_private.rooms x set auto_seconds=0,next_call_at=null,revision=x.revision+1 where x.id=rid;
 return true;
end$$;
-- Draw guard applies even to older RPCs when recovery is enabled. Other rooms are unaffected.
create or replace function ninety_private.n541_draw_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.called is distinct from old.called and exists(select 1 from ninety_private.host_recovery_v541 h where h.room_id=old.id and h.controller::text is distinct from current_setting('ninety.recovery_controller',true)) then raise exception 'Calling controls belong to another host workspace. Open the latest NINETY and take over controls.';end if;
 return new;
end$$;
drop trigger if exists n541_draw_guard on ninety_private.rooms;
create trigger n541_draw_guard before update of called on ninety_private.rooms for each row execute function ninety_private.n541_draw_guard();
create or replace function public.ninety_host_action_v541(rid uuid, action text, p jsonb, controller_id uuid, expected_calls integer) returns jsonb language plpgsql security definer set search_path='' as $$
declare r ninety_private.rooms%rowtype; owner_id uuid;
begin
 if not public.ninety_is_host() then raise exception 'Host only';end if;
 select x.* into r from ninety_private.rooms x where x.id=rid and x.host_id=auth.uid() for update;
 if not found then raise exception 'Room unavailable';end if;
 select h.controller into owner_id from ninety_private.host_recovery_v541 h where h.room_id=rid;
 if found then
  if action<>'state' and owner_id is distinct from controller_id then raise exception 'Controls moved to another host workspace. Take over controls to continue';end if;
  if action='draw' and expected_calls is distinct from cardinality(r.called) then raise exception 'Number already advanced. Wait for the latest game state';end if;
  perform set_config('ninety.recovery_controller',controller_id::text,true);
 end if;
 return public.ninety_action_v52(rid,action,'host',coalesce(p,'{}'::jsonb));
end$$;
-- Release the extra configuration after finalisation/cancellation; ledger/history stay intact.
create or replace function ninety_private.n541_cleanup() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.completed_at is not null or new.cancelled_at is not null then delete from ninety_private.host_recovery_v541 h where h.room_id=new.id;end if;
 return new;
end$$;
drop trigger if exists n541_cleanup on ninety_private.rooms;
create trigger n541_cleanup after update of completed_at,cancelled_at on ninety_private.rooms for each row execute function ninety_private.n541_cleanup();
revoke all on function public.ninety_backup_v541(uuid,jsonb,uuid),public.ninety_history_v541(),public.ninety_restore_v541(uuid),public.ninety_takeover_v541(uuid,uuid),public.ninety_host_action_v541(uuid,text,jsonb,uuid,integer) from public,anon,authenticated;
grant execute on function public.ninety_backup_v541(uuid,jsonb,uuid),public.ninety_history_v541(),public.ninety_restore_v541(uuid),public.ninety_takeover_v541(uuid,uuid),public.ninety_host_action_v541(uuid,text,jsonb,uuid,integer) to authenticated;
notify pgrst,'reload schema';

-- ===== 09: upgrade-v5.4.2.sql =====
-- NINETY V5.4.2: extend existing reaction allowlist, no tables or storage changes.
DO $patch$
DECLARE
  ddl text;
  old_list text := $old$('👏','😂','🎉','❤️','🙌','😮')$old$;
  new_list text := $new$('👏','😂','🎉','❤️','🙌','😮','🔥','😍','🤩')$new$;
BEGIN
  IF to_regprocedure('public.ninety_restore_v541(uuid)') IS NULL THEN
    RAISE EXCEPTION 'Install V5.4.1 first';
  END IF;
  ddl := pg_get_functiondef('public.ninety_action(uuid,text,text,jsonb)'::regprocedure);
  IF strpos(ddl,new_list)>0 THEN RETURN; END IF;
  IF (length(ddl)-length(replace(ddl,old_list,'')))/length(old_list) <> 1 THEN
    RAISE EXCEPTION 'Unexpected reaction allowlist; no changes made';
  END IF;
  EXECUTE replace(ddl,old_list,new_list);
END
$patch$;

-- ===== 10: upgrade-v5.4.4.sql =====
-- NINETY V5.4.4: authenticated host ownership; install after V5.4.2.
-- Existing recovery data, policies, grants, and settlement functions retained.
do $$begin
 if to_regprocedure('public.ninety_host_action_v541(uuid,text,jsonb,uuid,integer)') is null then raise exception 'Install V5.4.1 and V5.4.2 first';end if;
end$$;
create or replace function public.ninety_backup_v541(rid uuid, cfg jsonb, controller_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare r ninety_private.rooms%rowtype;
begin
 if not public.ninety_is_host() or controller_id is null then raise exception 'Host only';end if;
 select x.* into r from ninety_private.rooms x where x.id=rid and x.host_id=auth.uid() for update;
 if not found or r.protocol<>41 or r.closed or r.cancelled_at is not null or r.completed_at is not null then raise exception 'Unfinished Connected room required';end if;
 if jsonb_typeof(cfg) is distinct from 'object' or octet_length(cfg::text)>131072 or cfg->>'gameSessionId' is distinct from r.request_id or cfg->>'sequenceMode' is distinct from 'manual' or cfg->>'fundVersion' is distinct from '2' then raise exception 'Invalid recovery configuration';end if;
 if cfg ?| array['players','tickets','calledNumbers','winners','connectedManual','predeterminedSequence','miniGameVerifiedCodes','autoPlayInterval','password','passKey1','passKey2'] then raise exception 'Recovery configuration contains excluded data';end if;
 if not exists(select 1 from ninety_private.bonus_rooms_v51 b where b.room_id=rid) then raise exception 'Only current automatic-verification rooms are supported';end if;
 insert into ninety_private.host_recovery_v541(room_id,config,controller) values(rid,cfg,controller_id) on conflict(room_id) do nothing;
 return exists(select 1 from ninety_private.host_recovery_v541 h where h.room_id=rid );
end$$;
create or replace function public.ninety_takeover_v541(rid uuid, controller_id uuid) returns boolean language plpgsql security definer set search_path='' as $$
declare r ninety_private.rooms%rowtype;
begin
 if not public.ninety_is_host() or controller_id is null then raise exception 'Host only';end if;
 select x.* into r from ninety_private.rooms x where x.id=rid and x.host_id=auth.uid() for update;
 if not found or r.closed or r.expires<=clock_timestamp() then raise exception 'Room unavailable';end if;
 if not exists(select 1 from ninety_private.host_recovery_v541 h where h.room_id=rid) then raise exception 'No recovery configuration';end if;
 update ninety_private.rooms x set auto_seconds=0,next_call_at=null,revision=x.revision+1 where x.id=rid;
 return true;
end$$;
-- Recovery rooms still reject draws through legacy endpoints without a checked state.
create or replace function ninety_private.n541_draw_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.called is distinct from old.called and exists(select 1 from ninety_private.host_recovery_v541 h where h.room_id=old.id) then
  if not public.ninety_is_host() or old.host_id is distinct from auth.uid() or current_setting('ninety.checked_draw_room',true) is distinct from old.id::text or current_setting('ninety.checked_draw_count',true) is distinct from cardinality(old.called)::text then
   raise exception 'Use the latest NINETY to call numbers with the current game state';
  end if;
 end if;
 return new;
end$$;
create or replace function public.ninety_host_action_v541(rid uuid, action text, p jsonb, controller_id uuid, expected_calls integer) returns jsonb language plpgsql security definer set search_path='' as $$
declare r ninety_private.rooms%rowtype; answer jsonb;
begin
 if not public.ninety_is_host() then raise exception 'Host only';end if;
 select x.* into r from ninety_private.rooms x where x.id=rid and x.host_id=auth.uid() for update;
 if not found then raise exception 'Room unavailable';end if;
 -- A concurrent close or retry returns the current closed state; finalisation is separately idempotent.
 if action='close' and r.closed then return public.ninety_action_v52(rid,'state','host','{}'::jsonb);end if;
 if action='draw' then
  if expected_calls is distinct from cardinality(r.called) then raise exception 'Number already advanced. Wait for the latest game state';end if;
  perform set_config('ninety.checked_draw_room',rid::text,true);
  perform set_config('ninety.checked_draw_count',expected_calls::text,true);
 end if;
 answer:=public.ninety_action_v52(rid,action,'host',coalesce(p,'{}'::jsonb));
 if action='draw' then
  perform set_config('ninety.checked_draw_room','',true);
  perform set_config('ninety.checked_draw_count','',true);
 end if;
 return answer;
end$$;
notify pgrst,'reload schema';

-- ===== 11: upgrade-v5.5.sql =====
-- NINETY V5.5. Apply after V5.4.4; finish active rooms first.
do $$begin if to_regprocedure('public.ninety_host_action_v541(uuid,text,jsonb,uuid,integer)') is null then raise exception 'Install V5.4.4 first';end if;end$$;
create or replace function ninety_private.n541_draw_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.called is distinct from old.called and (old.auto_seconds>0 and old.next_call_at is not null or exists(select 1 from ninety_private.host_recovery_v541 h where h.room_id=old.id)) then
  if not public.ninety_is_host() or old.host_id is distinct from auth.uid() or current_setting('ninety.checked_draw_room',true) is distinct from old.id::text or current_setting('ninety.checked_draw_count',true) is distinct from cardinality(old.called)::text then
   raise exception 'Use the latest NINETY to call numbers with the current game state';
  end if;
  if old.auto_seconds>0 and old.next_call_at is not null and clock_timestamp()<old.next_call_at then raise exception 'Wait for the configured calling interval';end if;
 end if;
 return new;
end$$;
create or replace function public.ninety_host_action_v541(rid uuid, action text, p jsonb, controller_id uuid, expected_calls integer) returns jsonb language plpgsql security definer set search_path='' as $$
declare r ninety_private.rooms%rowtype; answer jsonb;
begin
 if not public.ninety_is_host() then raise exception 'Host only';end if;
 select x.* into r from ninety_private.rooms x where x.id=rid and x.host_id=auth.uid() for update;
 if not found then raise exception 'Room unavailable';end if;
 -- A concurrent close or retry returns the current closed state; finalisation is separately idempotent.
 if action='close' and r.closed then return public.ninety_action_v52(rid,'state','host','{}'::jsonb);end if;
 if action='draw' then
  if coalesce(p->>'automatic','false')='true' and (r.auto_seconds<=0 or r.next_call_at is null or r.paused) then raise exception 'Automatic calling stopped';end if;
  if r.next_call_at is not null and r.auto_seconds>0 and clock_timestamp()<r.next_call_at then raise exception 'Wait for the configured calling interval';end if;
  if expected_calls is distinct from cardinality(r.called) then raise exception 'Number already advanced. Wait for the latest game state';end if;
  perform set_config('ninety.checked_draw_room',rid::text,true);
  perform set_config('ninety.checked_draw_count',expected_calls::text,true);
 end if;
 if action='schedule' and r.next_call_at is not null and r.auto_seconds>0 and coalesce(p->>'seconds','0')<>'0' then
  return public.ninety_action_v52(rid,'state','host','{}'::jsonb);
 end if;
 answer:=public.ninety_action_v52(rid,action,'host',coalesce(p,'{}'::jsonb));
 if action='draw' then
  perform set_config('ninety.checked_draw_room','',true);
  perform set_config('ninety.checked_draw_count','',true);
 end if;
 return answer;
end$$;
create or replace function public.ninety_create_v43(p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb; rid uuid; audio text:=coalesce(p->'settings'->>'n43Audio','host'); auto_pause text:=coalesce(p->'settings'->>'n43AutoPause','off'); request_key text:=nullif(p->>'requestId',''); existing ninety_private.rooms%rowtype; tokens jsonb;
begin
 if not public.ninety_is_host() then raise exception 'Host only';end if;
 if audio not in ('host','players','everyone','silent') or auto_pause not in ('on','off') then raise exception 'Invalid live settings';end if;
 if request_key is not null then
  if length(request_key)>100 then raise exception 'Invalid room request ID';end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||':'||request_key,0));
  select * into existing from ninety_private.rooms r where r.host_id=auth.uid() and r.request_id=request_key;
  if found then
   if existing.closed or existing.expires<=clock_timestamp() then raise exception 'This game request is already closed. Create a fresh game.';end if;
   -- A retry must refer to the same roster, tickets, rules and prizes.
   if existing.games is distinct from p->'games' or existing.prizes is distinct from p->'prizes' or (select count(*) from ninety_private.players q where q.room_id=existing.id)<>jsonb_array_length(p->'players') or exists(select 1 from jsonb_array_elements(p->'players') as j(item) where not exists(select 1 from ninety_private.players q where q.room_id=existing.id and q.phone=j.item->>'phone' and q.name=j.item->>'name' and q.ticket=j.item->'ticket')) or exists(select 1 from jsonb_each_text(existing.settings) k where k.value is distinct from p->'settings'->>k.key) then raise exception 'This game request has different rules or players. Start a fresh game.';end if;
   select jsonb_object_agg(q.phone,q.token::text) into tokens from ninety_private.players q where q.room_id=existing.id;
   return jsonb_build_object('room',existing.id,'code',existing.code,'host','host','tokens',tokens,'published',not exists(select 1 from ninety_private.players q where q.room_id=existing.id and q.encoded is null));
  end if;
 end if;
 result:=public.ninety_create_v42(p);rid:=(result->>'room')::uuid;
 update ninety_private.rooms set settings=settings||jsonb_build_object('n43Audio',audio,'n43AutoPause',auto_pause,'notificationTheme',case when p->'settings'->>'notificationTheme' in ('default','neon','royal','aurora','matrix','obsidian','sunrise','velvet','pearl','prismflash') then p->'settings'->>'notificationTheme' else 'default' end,'adminPopupDuration',case when coalesce(p->'settings'->>'adminPopupDuration','') ~ '^([1-9]|[12][0-9]|30)$' then p->'settings'->>'adminPopupDuration' else '5' end,'playerPopupDuration',case when coalesce(p->'settings'->>'playerPopupDuration','') ~ '^([1-9]|[12][0-9]|30)$' then p->'settings'->>'playerPopupDuration' else '5' end) where id=rid;
 if p->'settings' ? 'n52Countdown' then
  if coalesce(p->'settings'->>'n52Countdown','') not in ('3','5','10','15','20') then raise exception 'Invalid cinematic countdown';end if;
  update ninety_private.rooms set settings=settings||jsonb_build_object('n52Countdown',p->'settings'->>'n52Countdown') where id=rid;
 end if;
 if p->'settings' ? 'n41CinematicStyle' then
  if coalesce(p->'settings'->>'n41CinematicStyle','') not in ('signature','orbit','marquee','midnight') then raise exception 'Invalid cinematic style';end if;
  update ninety_private.rooms set settings=settings||jsonb_build_object('n41CinematicStyle',p->'settings'->>'n41CinematicStyle') where id=rid;
 end if;
 if p->'settings' ? 'n41AudioDefault' then
  if coalesce(p->'settings'->>'n41AudioDefault','') not in ('on','off') then raise exception 'Invalid player caller default';end if;
  update ninety_private.rooms set settings=settings||jsonb_build_object('n41AudioDefault',p->'settings'->>'n41AudioDefault') where id=rid;
 end if;
 if length(trim(coalesce(p->'settings'->>'n55ClubLabel','')))>0 then
  if length(p->'settings'->>'n55ClubLabel')>100 or (p->'settings'->>'n55ClubLabel') ~ '[<>[:cntrl:]]' then raise exception 'Invalid club name';end if;
  update ninety_private.rooms set settings=settings||jsonb_build_object('n55ClubLabel',p->'settings'->>'n55ClubLabel') where id=rid;
 end if;
 if request_key is not null then update ninety_private.rooms set request_id=request_key where id=rid;end if;
 return result;
end;$$;

create or replace function public.ninety_club_stats_v55(club_label text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare roster jsonb; result jsonb;
begin
 if not public.ninety_is_host() then raise exception 'Host only';end if;
 select l.payload into roster from ninety_private.host_library l where l.host_id=auth.uid() and l.kind='team' and l.label=club_label;
 if roster is null or jsonb_typeof(roster)<>'array' or jsonb_array_length(roster)>50 then raise exception 'Club unavailable';end if;
 with members as (select x.value->>'phone' phone,x.value->>'name' name from jsonb_array_elements(roster) x),
 appearances as (select p.phone,r.id,r.completed_at,(select count(*) from jsonb_each(r.winners) w where jsonb_typeof(w.value->'list')='array' and (w.value->'list') ? p.name) wins
 from ninety_private.rooms r join ninety_private.players p on p.room_id=r.id join members m on m.phone=p.phone
 where r.host_id=auth.uid() and r.completed_at is not null and r.cancelled_at is null),
 totals as (select phone,count(*) games,count(*) filter(where wins>0) winning_games,sum(wins) wins,max(completed_at) last_played from appearances group by phone)
 select jsonb_build_object('games',(select count(distinct id) from appearances),'wins',(select coalesce(sum(wins),0) from appearances),'members',coalesce(jsonb_agg(jsonb_build_object('name',m.name,'phoneSuffix',right(m.phone,4),'games',coalesce(t.games,0),'winningGames',coalesce(t.winning_games,0),'wins',coalesce(t.wins,0),'lastPlayed',t.last_played) order by coalesce(t.wins,0) desc,coalesce(t.games,0) desc,m.name),'[]'::jsonb)) into result from members m left join totals t on t.phone=m.phone;
 return result;
end$$;
revoke all on function public.ninety_club_stats_v55(text) from public,anon;
grant execute on function public.ninety_club_stats_v55(text) to authenticated;

notify pgrst,'reload schema';

-- ===== 12: upgrade-v5.5.6.sql =====
-- NINETY V5.5.6: host-only, read-only Smart Play simulation.
-- Install after V5.5. Finish active games first. No new tables, columns or state mutations.
CREATE OR REPLACE FUNCTION public.ninety_smart_insights_v556(rid uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE
 r ninety_private.rooms%ROWTYPE;
 response jsonb;
 player_count integer;
BEGIN
 IF NOT public.ninety_is_host() THEN RAISE EXCEPTION 'Host only'; END IF;
 SELECT * INTO r FROM ninety_private.rooms WHERE id=rid AND host_id=auth.uid();
 IF NOT FOUND THEN RAISE EXCEPTION 'Room unavailable'; END IF;
 IF r.settings->>'n41Game' IS DISTINCT FROM 'smart'
    OR coalesce(r.settings->>'n41Coverage','random') NOT IN ('majority','inclusive','everyone') THEN
   RAISE EXCEPTION 'Predictions are available only for disclosed curated Smart Play';
 END IF;
 IF r.closed THEN RAISE EXCEPTION 'Game is already closed'; END IF;
 IF cardinality(r.deck) IS DISTINCT FROM 90 OR EXISTS (
   SELECT 1 FROM ninety_private.players q WHERE q.room_id=rid AND q.encoded IS NULL
 ) THEN RAISE EXCEPTION 'Publish tickets first'; END IF;
 SELECT count(*) INTO player_count FROM ninety_private.players q WHERE q.room_id=rid;
 IF player_count<2 THEN RAISE EXCEPTION 'At least two registered players required'; END IF;
 -- Reuse the production pattern helper. Compute the first eligible completion on the
 -- existing deck, not a new deck. Include ties. House 2 must be on a later call and
 -- excludes all House 1 winners. Do not return the deck, number, or completion index.
 WITH positions AS MATERIALIZED (
   SELECT array_agg(v.ord::integer ORDER BY v.n) AS pos
   FROM unnest(r.deck) WITH ORDINALITY AS v(n,ord)
 ), patterns AS MATERIALIZED (
   SELECT g.value AS typ,g.ord,coalesce((r.prizes->>g.value)::integer,0) AS budget
   FROM jsonb_array_elements_text(r.games) WITH ORDINALITY AS g(value,ord)
 ), requirements AS MATERIALIZED (
   SELECT q.phone,q.name,g.typ,ninety_private.pattern_req(q.ticket,g.typ) AS nums
   FROM ninety_private.players q CROSS JOIN patterns g WHERE q.room_id=rid
 ), finished AS MATERIALIZED (
   SELECT req.phone,req.name,req.typ,
     (SELECT CASE req.typ
         WHEN 'firstFive' THEN (array_agg(z.pos[u.n] ORDER BY z.pos[u.n]))[5]
         WHEN 'lucky7' THEN (array_agg(z.pos[u.n] ORDER BY z.pos[u.n]))[7]
         ELSE max(z.pos[u.n]) END FROM unnest(req.nums) AS u(n)) AS finish
   FROM requirements req CROSS JOIN positions z WHERE cardinality(req.nums)>0
 ), first_house AS (
   SELECT min(f.finish) AS finish FROM finished f WHERE f.typ='house1'
 ), eligible AS (
   SELECT f.* FROM finished f CROSS JOIN first_house h
   WHERE f.finish IS NOT NULL AND (f.typ<>'house2' OR (
     h.finish IS NOT NULL AND f.finish>h.finish AND NOT EXISTS (
       SELECT 1 FROM finished h1 WHERE h1.typ='house1' AND h1.phone=f.phone AND h1.finish=h.finish
     )
   ))
 ), ranked AS (
   SELECT e.*,dense_rank() OVER(PARTITION BY e.typ ORDER BY e.finish) AS place FROM eligible e
 ), simulated AS (
   SELECT g.typ,g.ord,g.budget,coalesce((SELECT jsonb_agg(x.name ORDER BY x.phone)
     FROM ranked x WHERE x.typ=g.typ AND x.place=1),'[]'::jsonb) AS names
   FROM patterns g
 )
 SELECT jsonb_build_object('coverage',r.settings->>'n41Coverage','players',player_count,
   'patterns',coalesce(jsonb_agg(jsonb_build_object('type',s.typ,'budget',s.budget,'winners',s.names) ORDER BY s.ord),'[]'::jsonb))
 INTO response FROM simulated s;
 RETURN response;
END;
$$;
REVOKE ALL ON FUNCTION public.ninety_smart_insights_v556(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ninety_smart_insights_v556(uuid) TO authenticated;

-- ===== 13: upgrade-v5.5.7.sql =====
-- NINETY V5.5.7: club attribution and period leaderboard. Apply after V5.5.6.
-- Finish active games before applying. No changes to prize, claims or settlement functions.
do $$begin
 if to_regprocedure('public.ninety_club_stats_v55(text)') is null or to_regclass('ninety_private.round_links_v52') is null then raise exception 'Install V5.5 and its prerequisites first';end if;
end$$;
-- Stable identifier survives renaming and is not reused after deleting/recreating a club.
alter table ninety_private.host_library add column if not exists n557_club_id uuid not null default gen_random_uuid();
do $$begin
 if not exists(select 1 from information_schema.columns where table_schema='ninety_private' and table_name='rooms' and column_name='n557_club_id') then
  alter table ninety_private.rooms add column n557_club_id uuid;
  -- One-time best-effort attribution using an explicit historical label, not roster overlap.
  update ninety_private.rooms r set n557_club_id=l.n557_club_id
  from ninety_private.host_library l
  where l.host_id=r.host_id and l.kind='team' and l.label=r.settings->>'n55ClubLabel';
 end if;
end$$;
-- Separate room metadata: never modifies settings used by idempotency comparisons.
create or replace function ninety_private.n557_tag_club() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.n557_club_id is null and nullif(new.settings->>'n55ClubLabel','') is not null then
  if tg_op='INSERT' then
   select l.n557_club_id into new.n557_club_id from ninety_private.host_library l where l.host_id=new.host_id and l.kind='team' and l.label=new.settings->>'n55ClubLabel';
  elsif new.settings->>'n55ClubLabel' is distinct from old.settings->>'n55ClubLabel' then
   select l.n557_club_id into new.n557_club_id from ninety_private.host_library l where l.host_id=new.host_id and l.kind='team' and l.label=new.settings->>'n55ClubLabel';
  end if;
 end if;
 return new;
end$$;
drop trigger if exists n557_tag_club on ninety_private.rooms;
create trigger n557_tag_club before insert or update of settings on ninety_private.rooms for each row execute function ninety_private.n557_tag_club();
-- Explicit same-team replay inherits the previous club if no other club was selected.
create or replace function ninety_private.n557_replay_club() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update ninety_private.rooms n set n557_club_id=o.n557_club_id
 from ninety_private.rooms o where o.id=new.previous_room and n.id=new.next_room and n.host_id=o.host_id and n.n557_club_id is null and o.n557_club_id is not null;
 return new;
end$$;
drop trigger if exists n557_replay_club on ninety_private.round_links_v52;
create trigger n557_replay_club after insert on ninety_private.round_links_v52 for each row execute function ninety_private.n557_replay_club();
-- Current-member ranking, strictly by attributed club; period boundaries in IST.
create or replace function public.ninety_club_stats_v557(club_label text,period text default 'all') returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare roster jsonb; club uuid; result jsonb; start_at timestamptz; end_at timestamptz; local_now timestamp:=now() at time zone 'Asia/Kolkata';
begin
 if not public.ninety_is_host() then raise exception 'Host only';end if;
 if period is null or period not in ('all','month','last_month','year','last_year') then raise exception 'Invalid leaderboard period';end if;
 select l.payload,l.n557_club_id into roster,club from ninety_private.host_library l where l.host_id=auth.uid() and l.kind='team' and l.label=club_label;
 if roster is null or jsonb_typeof(roster)<>'array' or jsonb_array_length(roster)>50 then raise exception 'Club unavailable';end if;
 if period='month' then start_at:=date_trunc('month',local_now) at time zone 'Asia/Kolkata';end_at:=(date_trunc('month',local_now)+interval '1 month') at time zone 'Asia/Kolkata';
 elsif period='last_month' then start_at:=(date_trunc('month',local_now)-interval '1 month') at time zone 'Asia/Kolkata';end_at:=date_trunc('month',local_now) at time zone 'Asia/Kolkata';
 elsif period='year' then start_at:=date_trunc('year',local_now) at time zone 'Asia/Kolkata';end_at:=(date_trunc('year',local_now)+interval '1 year') at time zone 'Asia/Kolkata';
 elsif period='last_year' then start_at:=(date_trunc('year',local_now)-interval '1 year') at time zone 'Asia/Kolkata';end_at:=date_trunc('year',local_now) at time zone 'Asia/Kolkata';end if;
 with members as (select distinct on (x.value->>'phone') x.value->>'phone' phone,x.value->>'name' name from jsonb_array_elements(roster) x order by x.value->>'phone'),
 club_rooms as (select r.id,r.completed_at,r.winners from ninety_private.rooms r where r.host_id=auth.uid() and r.n557_club_id=club and r.completed_at is not null and r.cancelled_at is null and (start_at is null or r.completed_at>=start_at) and (end_at is null or r.completed_at<end_at)),
 appearances as (select p.phone,r.id,r.completed_at,(select count(*) from jsonb_each(r.winners) w where jsonb_typeof(w.value->'list')='array' and (w.value->'list') ? p.name) wins from club_rooms r join ninety_private.players p on p.room_id=r.id join members m on m.phone=p.phone),
 totals as (select phone,count(*) games,count(*) filter(where wins>0) winning_games,sum(wins) wins,max(completed_at) last_played from appearances group by phone)
 select jsonb_build_object('period',period,'games',(select count(*) from club_rooms),'wins',(select coalesce(sum(wins),0) from appearances),'members',coalesce(jsonb_agg(jsonb_build_object('name',m.name,'phoneSuffix',right(m.phone,4),'games',coalesce(t.games,0),'winningGames',coalesce(t.winning_games,0),'wins',coalesce(t.wins,0),'lastPlayed',t.last_played) order by coalesce(t.wins,0) desc,coalesce(t.games,0) desc,m.name),'[]'::jsonb)) into result from members m left join totals t on t.phone=m.phone;
 return result;
end$$;
revoke all on function ninety_private.n557_tag_club(),ninety_private.n557_replay_club() from public,anon,authenticated;
revoke all on function public.ninety_club_stats_v557(text,text) from public,anon;
grant execute on function public.ninety_club_stats_v557(text,text) to authenticated;
notify pgrst,'reload schema';

-- Previous V5.5 readiness checks (preserved)
DO $$ BEGIN
 IF to_regclass('ninety_private.host_recovery_v541') IS NULL OR to_regprocedure('public.ninety_restore_v541(uuid)') IS NULL OR to_regprocedure('public.ninety_action_v52(uuid,text,text,jsonb)') IS NULL OR to_regprocedure('public.ninety_host_action_v541(uuid,text,jsonb,uuid,integer)') IS NULL THEN RAISE EXCEPTION 'NINETY installation incomplete'; END IF;
 IF strpos(pg_get_functiondef('public.ninety_action(uuid,text,text,jsonb)'::regprocedure),$emoji$('👏','😂','🎉','❤️','🙌','😮','🔥','😍','🤩')$emoji$)=0 THEN RAISE EXCEPTION 'Reaction upgrade missing'; END IF;
 IF strpos(pg_get_functiondef('public.ninety_host_action_v541(uuid,text,jsonb,uuid,integer)'::regprocedure),'ninety.checked_draw_count')=0 THEN RAISE EXCEPTION 'Host guard upgrade missing'; END IF;
 IF to_regprocedure('public.ninety_club_stats_v55(text)') IS NULL OR strpos(pg_get_functiondef('public.ninety_host_action_v541(uuid,text,jsonb,uuid,integer)'::regprocedure),'Wait for the configured calling interval')=0 THEN RAISE EXCEPTION 'V5.5 upgrade missing'; END IF;
END $$;

-- Final V5.5.7 checks: all RPC names referenced in the V5.5.7 HTML, latest signatures,
-- attribution columns/triggers, private schema access and RLS.
DO $$ DECLARE missing text; BEGIN
 IF NOT coalesce((public.ninety_health_v435()->>'ready')::boolean,false) THEN RAISE EXCEPTION 'Base readiness check failed'; END IF;
 SELECT string_agg(x.name, ', ') INTO missing FROM unnest(ARRAY[
  'ninety_action_v52',
  'ninety_backup_v541',
  'ninety_bonus_v51',
  'ninety_cancel_v437',
  'ninety_club_stats_v557',
  'ninety_complete_v437',
  'ninety_create_replay_v52',
  'ninety_create_v51',
  'ninety_decide_transfer_v54',
  'ninety_extend_v54',
  'ninety_health_v435',
  'ninety_history_v541',
  'ninety_host_action_v541',
  'ninety_is_host',
  'ninety_join_v42',
  'ninety_ledger_v43',
  'ninety_library_v42',
  'ninety_next_round_v52',
  'ninety_publish',
  'ninety_purge_challenge_v437',
  'ninety_purge_history_v437',
  'ninety_request_transfer_v54',
  'ninety_reset_v42',
  'ninety_restore_v541',
  'ninety_smart_insights_v556',
  'ninety_stats_v43',
  'ninety_takeover_v541',
  'ninety_transfers_v54'
 ]) AS x(name) WHERE NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname=x.name AND has_function_privilege('authenticated',p.oid,'EXECUTE'));
 IF missing IS NOT NULL THEN RAISE EXCEPTION 'Missing authenticated RPCs: %', missing; END IF;
 IF to_regprocedure('public.ninety_smart_insights_v556(uuid)') IS NULL OR to_regprocedure('public.ninety_club_stats_v557(text,text)') IS NULL THEN RAISE EXCEPTION 'V5.5.6 / V5.5.7 RPCs missing'; END IF;
 IF has_function_privilege('anon','public.ninety_smart_insights_v556(uuid)','EXECUTE') OR has_function_privilege('anon','public.ninety_club_stats_v557(text,text)','EXECUTE') THEN RAISE EXCEPTION 'Latest host RPC permissions incorrect'; END IF;
 IF (SELECT count(*) FROM information_schema.columns WHERE table_schema='ninety_private' AND table_name IN ('rooms','host_library') AND column_name='n557_club_id' AND data_type='uuid') <> 2 THEN RAISE EXCEPTION 'Club attribution columns missing'; END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='ninety_private.rooms'::regclass AND tgname='n557_tag_club' AND tgenabled<>'D') OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='ninety_private.round_links_v52'::regclass AND tgname='n557_replay_club' AND tgenabled<>'D') THEN RAISE EXCEPTION 'Club attribution triggers missing or disabled'; END IF;
 IF has_schema_privilege('anon','ninety_private','USAGE') OR has_schema_privilege('authenticated','ninety_private','USAGE') THEN RAISE EXCEPTION 'Private schema unexpectedly exposed'; END IF;
 IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='ninety_private' AND c.relkind IN ('r','p') AND NOT c.relrowsecurity) THEN RAISE EXCEPTION 'Private table RLS not enabled'; END IF;
END $$;
NOTIFY pgrst, 'reload schema';
COMMIT;
SELECT 'NINETY V5.5.7 master installation complete' AS status,
       public.ninety_health_v435() AS base_schema_health,
       true AS latest_schema_checks_passed;
