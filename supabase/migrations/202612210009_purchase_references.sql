-- Existing plans keep their references, payment history and access tokens.
alter table public.plans add constraint plans_item_email_reference_key unique(item,email,reference);
alter table public.plans drop constraint plans_item_email_key;

create or replace function public.reserve_checkout(req jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 l public.prefills; purchase_ref text;
 i public.items; p public.plans; r public.payments;
 token uuid:=(req->>'token')::uuid;
 addr text:=lower(trim(req->>'email'));
 due int:=(req->>'today')::int;
begin
 -- A signed checkout gets its reference from the locked server record only.
 if req->>'op'='reserve' then
  select * into strict l from public.prefills where id=(req->>'id')::uuid for update;
  purchase_ref:=trim(l.details->>'reference');
  if l.item is distinct from (req->>'item')::uuid or
     l.details->>'email' is distinct from addr or l.details->>'name' is distinct from req->>'name'
     or nullif(purchase_ref,'') is null then raise exception 'Link mismatch'; end if;
 end if;
 select * into strict i from public.items where id=(req->>'item')::uuid for update;
 if i.archived or public.public_item(i.id) is distinct from req->'snapshot'
 or not ((req->>'method')=any(i.methods)) or due<500 or due>i.price then
  raise exception 'Checkout changed. Refresh and try again.';
 end if;
 -- The item lock serializes reservations, including first use of competing links.
 if purchase_ref is null then
  select x.* into p from public.plans x where x.item=i.id and x.email=addr
   and not exists(select from public.prefills f where f.plan=x.id) for update;
 else
  select * into p from public.plans where item=i.id and email=addr and reference=purchase_ref for update;
  if found and p.id is distinct from l.plan then
   raise exception 'Checkout already started';
  end if;
 end if;
 if p.id is null then
  insert into public.plans(owner,item,email,payer,price,method,installment,installments_left,reference)
  values(i.owner,i.id,addr,req->>'name',i.price,req->>'method',(req->>'rate')::int,(req->>'remaining')::int,
    coalesce(purchase_ref,upper(left(gen_random_uuid()::text,8))))
  returning * into p;
  insert into public.payments(id,plan,owner,amount) values(token,p.id,p.owner,due) returning * into r;
 else
  select * into r from public.payments where plan=p.id and id=token;
  if not found or p.status<>'draft' or r.state<>'pending' or due<>r.amount or p.method<>req->>'method'
    or p.installment<>(req->>'rate')::int or p.installments_left<>(req->>'remaining')::int
    or r.created_at<now()-interval '22 hours' then raise exception 'Checkout already started'; end if;
 end if;
 if purchase_ref is not null then
  update public.prefills set plan=p.id where id=l.id;
 end if;
 return jsonb_build_object('account',(select stripe_account from public.organizations where id=i.owner),
 'id',r.id,'plan',p.id,'amount',r.amount,'fee',r.fee,'email',p.email,'scheduled',p.installment>0);
end $$;

create or replace function public.link_job(req jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare l public.prefills; p public.plans; d jsonb:=req->'details';
begin
 if req->>'op'='create' then
  insert into public.prefills(item,details) select id,d from public.items
   where owner=(req->>'actor')::uuid and id=(req->>'item')::uuid and not archived and d->>'method'=any(methods)
   returning * into strict l;
  return to_jsonb(l);
 end if;
 if req->>'op'='read' then
  select * into strict l from public.prefills where id=(req->>'id')::uuid;
  select * into p from public.plans where id=l.plan and item=l.item;
  return to_jsonb(l)||jsonb_build_object('access',case when p.status<>'draft' then p.access_token end);
 end if;
 if req->>'op' is distinct from 'reserve' then raise exception 'Invalid operation'; end if;
 return public.reserve_checkout(req);
end $$;
