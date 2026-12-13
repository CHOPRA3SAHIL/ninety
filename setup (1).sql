-- NINETY V4 connected pilot. Run in a NEW Supabase project as database owner.
begin;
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
create or replace function public.ninety_publish(rid uuid, links jsonb) returns boolean language plpgsql security definer set search_path='' as $$
declare r ninety_private.rooms%rowtype; item record;
begin
 select * into r from ninety_private.rooms where id=rid for update;
 if not found or not public.ninety_is_host() or r.host_id<>auth.uid() or r.closed or r.expires<=now() or cardinality(r.called)>0 then raise exception 'Room unavailable for publishing'; end if;
 for item in select * from jsonb_each_text(links) loop
  if length(item.value)>100000 then raise exception 'Ticket too large'; end if;
  update ninety_private.players set encoded=item.value where room_id=rid and phone=item.key;
 end loop; return true;
end; $$;
create or replace function public.ninety_join(code text, invitation text) returns text language plpgsql security definer set search_path='' as $$
declare r ninety_private.rooms%rowtype; q ninety_private.players%rowtype;
begin
 if auth.uid() is null or not coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then raise exception 'Guest session required'; end if;
 select * into r from ninety_private.rooms x where x.code=ninety_join.code and x.expires>now() and not x.closed;
 if not found then raise exception 'Invalid room or invitation'; end if;
 select * into q from ninety_private.players where room_id=r.id and token::text=lower(invitation) for update;
 if not found or q.encoded is null or (q.guest_id is not null and q.guest_id<>auth.uid()) then raise exception 'Invalid or already used invitation'; end if;
 update ninety_private.players set guest_id=auth.uid() where room_id=r.id and phone=q.phone;
 return q.encoded;
end; $$;
create or replace function public.ninety_action(rid uuid, action text, invitation text, p jsonb default '{}'::jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare r ninety_private.rooms%rowtype; q ninety_private.players%rowtype; host boolean; typ text; marks int[]; nextn int; changed boolean:=false;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 select * into r from ninety_private.rooms where id=rid for update;
 if not found then raise exception 'Room not found'; end if;
 host:=public.ninety_is_host() and r.host_id=auth.uid() and invitation='host';
 if not host then
  if not coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then raise exception 'Guest session required'; end if;
  select * into q from ninety_private.players where room_id=rid and token::text=lower(invitation) for update;
  if not found or (q.guest_id is not null and q.guest_id<>auth.uid()) then raise exception 'Invalid or already used invitation'; end if;
  if q.guest_id is null then
   if r.closed or r.expires<=now() then raise exception 'Room closed'; end if;
   update ninety_private.players set guest_id=auth.uid() where room_id=rid and phone=q.phone;
  end if;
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
revoke all on function public.ninety_is_host(), public.ninety_create(jsonb), public.ninety_publish(uuid,jsonb), public.ninety_join(text,text), public.ninety_action(uuid,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.ninety_is_host(), public.ninety_create(jsonb), public.ninety_publish(uuid,jsonb), public.ninety_join(text,text), public.ninety_action(uuid,text,text,jsonb) to authenticated;
revoke all on all functions in schema ninety_private from public, anon, authenticated;
commit;
-- AFTER creating your host via Authentication > Users, run separately with YOUR email:
-- insert into ninety_private.hosts(id) select id from auth.users where email='YOUR_EMAIL' and is_anonymous is false on conflict do nothing;
