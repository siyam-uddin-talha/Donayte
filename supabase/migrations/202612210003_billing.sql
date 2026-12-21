alter table public.plans
 add column status text not null default 'draft' check(status in ('draft','active','manual','paused','cancelled','stopped','paid')),
 add column cycle date, add column next_due date,
 add column anchor_day integer, add column failures integer not null default 0;
alter table public.payments add column kind text not null default 'manual',
 add column lease_until timestamptz, add column recorded date;
create index due_plans on public.plans(next_due) where status='active';

-- Explicit test clock. Worker leases always use real time.
create table public.billing_clock(singleton boolean primary key default true check(singleton), today date);
alter table public.billing_clock enable row level security;
revoke all on public.billing_clock from public,anon,authenticated;
insert into public.billing_clock(today) values(null);
create function public.billing_day() returns date language sql stable security definer set search_path='' as $$
 select coalesce(today,(now() at time zone 'UTC')::date) from public.billing_clock
$$;
create function public.month_after(d date,anchor int) returns date language sql immutable set search_path='' as $$
 select least((date_trunc('month',d::timestamp)+interval '1 month')::date+anchor-1,
 (date_trunc('month',d::timestamp)+interval '2 months')::date-1)
$$;

update public.plans set status=case when paid=price then 'paid' when installment>0 then 'active' else 'manual' end,
 anchor_day=extract(day from public.billing_day()),
 cycle=(public.billing_day()+interval '1 month')::date,
 next_due=case when paid<price and installment>0 then (public.billing_day()+interval '1 month')::date end
 where paid>0;

create function public.take_bill(only_plan uuid default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.plans; r public.payments; due int;
begin
 select * into p from public.plans x where status='active' and next_due<=public.billing_day()
 and (only_plan is null or x.id=only_plan) and customer is not null and payment_method is not null
 and not exists(select from public.payments where plan=x.id and state='pending'
  and (kind<>'billing' or lease_until>now() or created_at<now()-interval '22 hours'))
 order by next_due,id limit 1 for update skip locked;
 if not found then return null; end if;
 select * into r from public.payments where plan=p.id and state='pending';
 if not found then
  due:=case when p.installments_left<=1 then p.price-p.paid else least(p.installment,p.price-p.paid) end;
  insert into public.payments(id,plan,owner,amount,kind) values(gen_random_uuid(),p.id,p.owner,due,'billing') returning * into r;
 elsif r.kind<>'billing' or r.lease_until>now() then return null;
 end if;
 update public.payments set lease_until=now()+interval '2 minutes' where id=r.id;
 return jsonb_build_object('payment',r.id,'amount',r.amount,'fee',r.fee,'customer',p.customer,'card',p.payment_method,
 'account',(select stripe_account from public.organizations where id=p.owner));
end $$;
revoke all on function public.take_bill(uuid),public.billing_day() from public,anon,authenticated;
grant execute on function public.take_bill(uuid),public.billing_day() to service_role;
create or replace function public.apply_event(evt jsonb) returns boolean language plpgsql security definer set search_path='' as $$
declare
 today date:=public.billing_day(); remaining int; next_cycle date;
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
 update public.payments set recorded=today,intent=evt->>'intent' where id=r.id;
 if kind='payment_intent.succeeded' then
  update public.payments set state='paid' where id=r.id;
  remaining:=p.price-p.paid-r.amount;
  if p.status='draft' then
   p.customer:=evt->>'customer'; p.payment_method:=evt->>'card';
   p.anchor_day:=extract(day from today);
   p.status:=case when p.installment>0 then 'active' else 'manual' end;
   if p.status='active' then p.cycle:=public.month_after(today,p.anchor_day); p.next_due:=p.cycle; end if;
  elsif r.kind='billing' then
   next_cycle:=public.month_after(p.cycle,p.anchor_day);
   if p.failures>=4 and today>=next_cycle then next_cycle:=public.month_after(next_cycle,p.anchor_day); end if;
   p.failures:=0; p.cycle:=next_cycle; p.next_due:=next_cycle;
   p.installments_left:=greatest(0,p.installments_left-1);
  elsif p.installment>0 then
   p.installments_left:=least(p.installments_left,ceil(remaining::numeric/p.installment)::int);
  end if;
  if remaining=0 then p.failures:=0; p.status:='paid'; p.next_due:=null; p.installments_left:=0; end if;
  update public.plans set paid=paid+r.amount,customer=p.customer,payment_method=p.payment_method,
   status=p.status,cycle=p.cycle,anchor_day=p.anchor_day,next_due=p.next_due,failures=p.failures,
   installments_left=p.installments_left where id=p.id;
  update public.items set locked=true where id=p.item;
 elsif kind='payment_intent.canceled' then
  update public.payments set state='cancelled' where id=r.id;
  if r.kind='billing' then
   update public.plans set failures=failures+1,
    next_due=case failures when 0 then cycle+3 when 1 then cycle+7 when 2 then cycle+14
     when 3 then public.month_after(cycle,anchor_day) else null end,
    status=case when failures>=4 then 'stopped' else status end where id=p.id;
  end if;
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
