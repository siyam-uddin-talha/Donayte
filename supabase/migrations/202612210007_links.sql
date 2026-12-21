create table public.prefills(
 id uuid primary key default gen_random_uuid(), item uuid not null references public.items on delete cascade,
 details jsonb not null, secret text not null default gen_random_uuid()::text||gen_random_uuid()::text,
 plan uuid references public.plans
);
alter table public.prefills enable row level security;
revoke all on public.prefills from public,anon,authenticated;
create function public.link_job(req jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare l public.prefills; p public.plans; res jsonb; d jsonb:=req->'details';
begin
 if req->>'op'='create' then
  insert into public.prefills(item,details) select id,d from public.items
   where owner=(req->>'actor')::uuid and id=(req->>'item')::uuid and not archived and d->>'method'=any(methods)
   returning * into strict l;
  return to_jsonb(l);
 end if;
 select * into strict l from public.prefills where id=(req->>'id')::uuid for update;
 select * into p from public.plans where id=l.plan and item=l.item;
 if req->>'op'='read' then
  return to_jsonb(l)||jsonb_build_object('access',case when p.status<>'draft' then p.access_token end);
 end if;
 if req->>'op'<>'reserve' or req->>'item' is distinct from l.item::text or
  l.details->>'email' is distinct from req->>'email' or l.details->>'name' is distinct from req->>'name' then raise exception 'Link mismatch'; end if;
 res:=public.reserve_checkout(req);
 update public.prefills set plan=(res->>'plan')::uuid where id=l.id;
 update public.plans set reference=l.details->>'reference' where id=(res->>'plan')::uuid and status='draft';
 return res;
end $$;
revoke all on function public.link_job(jsonb) from public,anon,authenticated;
grant execute on function public.link_job(jsonb) to service_role;
