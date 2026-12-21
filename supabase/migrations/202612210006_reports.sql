create table public.report_settings(
 owner uuid primary key references public.organizations,
 destination text not null default 'demo',
 secret text not null default gen_random_uuid()::text||gen_random_uuid()::text
);
create table public.reports(
 id uuid primary key, owner uuid not null references public.organizations,
 payload jsonb not null, created_at timestamptz not null default clock_timestamp(),
 attempts int not null default 0, due timestamptz default now(), delivered timestamptz,
 last_result text
);
create index report_due on public.reports(due);
create table public.receipts(
 id uuid primary key default gen_random_uuid(),owner uuid not null references public.organizations,
 payload jsonb not null,received timestamptz default now()
);
alter table public.report_settings enable row level security;
alter table public.reports enable row level security;
alter table public.receipts enable row level security;
revoke all on public.report_settings,public.reports,public.receipts from public,anon,authenticated;
grant select on public.report_settings,public.reports,public.receipts to authenticated;
create policy settings_read on public.report_settings for select to authenticated using(owner=auth.uid());
create policy reports_read on public.reports for select to authenticated using(owner=auth.uid());
create policy receipts_read on public.receipts for select to authenticated using(owner=auth.uid());

create function public.plan_events() returns trigger language plpgsql security definer set search_path='' as $$
declare kinds text[]:='{}'; kind text; eid uuid;
begin
 if new.status='draft' then return new; end if;
 if old.status='draft' then kinds:=array_append(kinds,'started'); end if;
 if new.paid>old.paid then kinds:=array_append(kinds,'paid'); end if;
 if new.paid<old.paid then kinds:=array_append(kinds,'refunded'); end if;
 if new.failures>old.failures then kinds:=array_append(kinds,'failed'); end if;
 if new.status<>old.status then
  kind:=case when new.status='paid' then 'paid_off'
    when new.status in ('cancelled','refunded') then 'cancelled'
    when new.status in ('paused','forgiven') then new.status
    when new.status='active' and old.status in ('paused','stopped') then 'resumed' end;
  if kind is not null then kinds:=array_append(kinds,kind); end if;
 end if;
 if new.installment<>old.installment or (new.installments_left<>old.installments_left and new.paid=old.paid and old.status<>'refunding')
  or (new.last_setup is distinct from old.last_setup) then kinds:=array_append(kinds,'changed'); end if;
 foreach kind in array kinds loop
  eid:=gen_random_uuid();
  insert into public.report_settings(owner) values(new.owner) on conflict do nothing;
  insert into public.reports(id,owner,payload) values(eid,new.owner,jsonb_build_object(
   'id',eid,'event',kind,'reference',new.reference,'price',new.price,'paid',new.paid,
   'left',case when new.status='refunded' then 0 else new.price-new.paid-new.sponsored end,
   'status',new.status,'next_payment',new.next_due));
 end loop;
 return new;
end $$;
create trigger plan_events after update on public.plans for each row execute function public.plan_events();

create function public.report_job(req jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare op text:=req->>'op'; actor uuid:=(req->>'actor')::uuid; r public.reports; cfg public.report_settings;
begin
 if op='claim' then
  select * into r from public.reports where due<=clock_timestamp() and (actor is null or owner=actor)
   order by due,created_at limit 1 for update skip locked;
  if not found then return null; end if;
  update public.reports set attempts=attempts+1,due=clock_timestamp()+interval '2 minutes' where id=r.id;
  select * into strict cfg from public.report_settings where owner=r.owner;
  return jsonb_build_object('payload',r.payload,'owner',r.owner,'attempt',r.attempts+1,'url',cfg.destination,'secret',cfg.secret);
 elsif op='finish' then
  update public.reports set last_result=req->>'result',
   delivered=case when req->>'result'='Delivered' then now() else null end,
   due=case when req->>'result'='Delivered' then null else now()+interval '1 minute'*power(2,least(attempts-1,10)) end
   where id=(req->>'id')::uuid and attempts=(req->>'attempt')::int;
 elsif op='resend' then
  update public.reports set due=now(),delivered=null where id=(req->>'id')::uuid and owner=actor;
  if not found then raise exception 'Report unavailable'; end if;
 elsif op='receive' then
  insert into public.receipts(owner,payload) values(actor,req->'payload');
 elsif op='settings' then
  insert into public.report_settings(owner,destination) values(actor,req->>'url')
   on conflict(owner) do update set destination=excluded.destination;
 elsif op='secret' then
  return (select to_jsonb(secret) from public.report_settings where owner=actor);
 else raise exception 'Unknown operation';
 end if;
 return '{}';
end $$;
revoke all on function public.report_job(jsonb) from public,anon,authenticated;
grant execute on function public.report_job(jsonb) to service_role;
