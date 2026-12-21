create table public.plans (
 id uuid primary key default gen_random_uuid(),
 owner uuid not null,
 item uuid,
 foreign key(item,owner) references public.items(id,owner),
 email text not null,
 payer text not null,
 price int not null check(price>=500),
 paid int not null default 0 check(paid between 0 and price),
 method text not null,
 installment int not null,
 installments_left int not null,
 customer text,
 payment_method text,
 unique(item,email),
 unique(id,owner)
);
create table public.payments (
 id uuid primary key,
 plan uuid not null,
 owner uuid not null,
 foreign key(plan,owner) references public.plans(id,owner),
 amount int not null check(amount>0),
 fee int generated always as (round(amount::numeric*0.03)::int) stored,
 state text not null default 'pending' check(state in ('pending','paid','cancelled')),
 intent text unique,
 created_at timestamptz not null default now()
);
create index payments_plan on public.payments(plan);
create table public.payment_events (
 event_id text primary key,
 payment uuid not null references public.payments,
 kind text not null
);
alter table public.plans enable row level security;
alter table public.payments enable row level security;
alter table public.payment_events enable row level security;
revoke all on public.plans,public.payments,public.payment_events from public,anon,authenticated;
grant select on public.plans,public.payments to authenticated;
create policy own_plans on public.plans for select to authenticated using(owner=auth.uid());
create policy own_payments on public.payments for select to authenticated using(owner=auth.uid());

-- Freeze the quoted item while a charge can still settle.
create function public.pending_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if not old.locked and new.price<>old.price and exists(select from public.plans where item=old.id) then
  raise exception 'Price is reserved by a checkout.';
 end if;
 return new;
end $$;
create trigger pending_guard before update on public.items for each row execute function public.pending_guard();

-- Internal calls only. Edge computes the schedule from a fresh public_item snapshot.
create function public.reserve_checkout(req jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 i public.items; p public.plans; r public.payments;
 token uuid:=(req->>'token')::uuid;
 addr text:=lower(trim(req->>'email'));
 due int:=(req->>'today')::int;
begin
 select * into strict i from public.items where id=(req->>'item')::uuid for update;
 if i.archived or public.public_item(i.id) is distinct from req->'snapshot'
 or not ((req->>'method')=any(i.methods)) or due<500 or due>i.price then
  raise exception 'Checkout changed. Refresh and try again.';
 end if;
 select * into p from public.plans where item=i.id and email=addr for update;
 if not found then
  insert into public.plans(owner,item,email,payer,price,method,installment,installments_left)
  values(i.owner,i.id,addr,req->>'name',i.price,req->>'method',(req->>'rate')::int,(req->>'remaining')::int)
  returning * into p;
  insert into public.payments(id,plan,owner,amount) values(token,p.id,p.owner,due) returning * into r;
 else
  select * into r from public.payments where plan=p.id and id=token;
  if not found or r.state<>'pending' or due<>r.amount or p.method<>req->>'method'
    or p.installment<>(req->>'rate')::int or p.installments_left<>(req->>'remaining')::int
    or r.created_at<now()-interval '22 hours' then raise exception 'Checkout already started'; end if;
 end if;
 return jsonb_build_object('account',(select stripe_account from public.organizations where id=i.owner),
 'id',r.id,'plan',p.id,'amount',r.amount,'fee',r.fee,'email',p.email,'scheduled',p.installment>0);
end $$;

-- Reusable balance reservation for a payment on an existing plan.
create function public.reserve_balance(target uuid,attempt uuid,requested int) returns int language plpgsql security definer set search_path='' as $$
declare p public.plans; available int; due int;
begin
 select * into strict p from public.plans where id=target for update;
 select p.price-p.paid-coalesce(sum(amount),0) into available from public.payments where plan=target and state='pending';
 due:=least(available,requested);
 if due<500 and due<>available or requested is null or due<=0 then return 0; end if;
 insert into public.payments(id,plan,owner,amount) values(attempt,p.id,p.owner,due);
 return due;
end $$;

create function public.apply_event(evt jsonb) returns boolean language plpgsql security definer set search_path='' as $$
declare
 r public.payments; p public.plans; kind text:=evt->>'kind';
begin
 select * into strict r from public.payments where id=(evt->>'payment')::uuid;
 -- Acquire locks in the same order as checkout.
 perform 1 from public.items where id=(select item from public.plans where id=r.plan) for update;
 select * into strict p from public.plans where id=r.plan for update;
 select * into strict r from public.payments where id=r.id for update;
 if (evt->>'amount')::int is distinct from r.amount or (evt->>'fee')::int is distinct from r.fee
 or evt->>'account' is distinct from (select stripe_account from public.organizations where id=p.owner)
 or evt->>'currency' is distinct from 'usd' or evt->>'intent' is null
 or (r.intent is not null and r.intent<>evt->>'intent') then raise exception 'Payment mismatch'; end if;
 insert into public.payment_events values(evt->>'id',r.id,kind) on conflict do nothing;
 if not found or r.state<>'pending' then return false; end if;
 update public.payments set intent=evt->>'intent' where id=r.id;
 if kind='payment_intent.succeeded' then
  update public.payments set state='paid' where id=r.id;
  update public.plans set paid=paid+r.amount,customer=evt->>'customer',payment_method=evt->>'card' where id=p.id;
  update public.items set locked=true where id=p.item;
 elsif kind='payment_intent.canceled' then
  update public.payments set state='cancelled' where id=r.id;
  -- A provider-confirmed cancellation of an unpaid draft frees the item and email.
  if p.paid=0 and not exists(select from public.payments where plan=p.id and state<>'cancelled') then
   update public.plans set item=null where id=p.id;
  end if;
 else
  -- A declined card may still retry the same intent. Retain its reservation.
  return false;
 end if;
 return true;
end $$;
revoke all on function public.reserve_checkout(jsonb),public.reserve_balance(uuid,uuid,int),public.apply_event(jsonb) from public,anon,authenticated;
grant execute on function public.reserve_checkout(jsonb),public.reserve_balance(uuid,uuid,int),public.apply_event(jsonb) to service_role;
grant execute on function public.public_item(uuid) to service_role;
