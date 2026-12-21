create or replace function public.take_bill(only_plan uuid default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.plans; r public.payments; due int;
begin
 select * into p from public.plans x where status='active' and next_due<=public.billing_day()
 and x.price-x.paid>=50
 and (x.installments_left<=1 or x.installment>=50)
 and (x.price-x.paid>=100 or x.price-x.paid<=x.installment or x.installments_left<=1)
 and (only_plan is null or x.id=only_plan) and customer is not null and payment_method is not null
 and not exists(select from public.payments where plan=x.id and state='pending'
  and (kind<>'billing' or lease_until>now() or created_at<now()-interval '22 hours'))
 order by next_due,id limit 1 for update skip locked;
 if not found then return null; end if;
 select * into r from public.payments where plan=p.id and state='pending';
 if not found then
  due:=case when p.installments_left<=1 then p.price-p.paid else least(p.installment,p.price-p.paid) end;
  -- An extra or offline payment may leave a sub-minimum last installment.
  -- Move cents to the last charge without increasing the current authorization.
  if p.price-p.paid-due between 1 and 49 then due:=p.price-p.paid-50; end if;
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
 eid uuid:=gen_random_uuid(); today date:=public.billing_day(); remaining int; next_cycle date;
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
 if kind='payment_intent.created' then return true; end if;
 if kind='payment_intent.payment_failed' then
  -- Manual attempts can still succeed. Billing failures are reported once at
  -- confirmed cancellation, where the retry date is also advanced.
  if r.kind='manual' then
   insert into public.report_settings(owner) values(p.owner) on conflict do nothing;
   insert into public.reports(id,owner,payload) values(eid,p.owner,jsonb_build_object(
    'id',eid,'event','failed','reference',p.reference,'price',p.price,'paid',p.paid,
    'left',p.price-p.paid-p.sponsored,'status',p.status,'next_payment',p.next_due));
  end if;
  return true;
 end if;
 update public.payments set recorded=today where id=r.id;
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
  if p.status='draft' and p.paid=0 and not exists(select from public.payments where plan=p.id and state<>'cancelled') then
   update public.plans set item=null where id=p.id;
  end if;
 else
  raise exception 'Unsupported payment event';
 end if;
 return true;
end $$;

-- Validate new schedule choices, including edits by payer and admin.
create function public.guard_card_schedule() returns trigger language plpgsql set search_path='' as $$
begin
 if new.installment>0 and (new.installment<50 or
    new.price-new.paid-new.installment::bigint*(new.installments_left-1)<50) then
  raise exception 'Card installments require at least 50 cents';
 end if;
 return new;
end $$;
create trigger guard_card_schedule before update of installment on public.plans
 for each row execute function public.guard_card_schedule();

create function public.guard_card_amount() returns trigger language plpgsql set search_path='' as $$
declare balance int;
begin
 if new.kind in ('manual','billing') then
  select price-paid into strict balance from public.plans where id=new.plan for update;
  if new.amount<50 or balance-new.amount between 1 and 49 then
   raise exception 'Card payment or remainder below 50 cents';
  end if;
 end if;
 return new;
end $$;
create trigger guard_card_amount before insert on public.payments
 for each row execute function public.guard_card_amount();
revoke execute on function public.guard_card_amount(),public.guard_card_schedule() from public,anon,authenticated;

-- No new provider intent is created during recovery. Unknown intents stay held.
create function public.stale_payments() returns jsonb language sql security definer set search_path='' as $$
 with candidates as (
  select id from public.payments where state='pending' and intent is not null
   and created_at<now()-interval '22 hours' and (lease_until is null or lease_until<=now())
  order by lease_until nulls first,created_at limit 5 for update skip locked
 ), claimed as (
  update public.payments set lease_until=now()+interval '10 minutes'
  where id in (select id from candidates) returning *
 )
 select coalesce(jsonb_agg(jsonb_build_object('account',o.stripe_account,'intent',r.intent,
  'payment',r.id,'amount',r.amount,'fee',r.fee)),'[]'::jsonb)
 from claimed r join public.organizations o on o.id=r.owner
$$;
revoke execute on function public.stale_payments() from public,anon,authenticated;
grant execute on function public.stale_payments() to service_role;

-- Never discard a real offline payment. If the balance cannot be collected
-- within the authorized schedule, leave it open without a fictitious due date.
create function public.guard_small_balance() returns trigger language plpgsql set search_path='' as $$
declare remaining int:=new.price-new.paid;
begin
 if new.status in ('active','paused','stopped') and remaining>0 and
  (remaining<50 or (new.installments_left>1 and (new.installment<50 or
   (remaining<100 and remaining>new.installment)))) then
  new.status:='manual'; new.next_due:=null; new.failures:=0; new.installments_left:=0;
 end if;
 return new;
end $$;
create trigger guard_small_balance before update of paid,status on public.plans
 for each row execute function public.guard_small_balance();
revoke execute on function public.guard_small_balance() from public,anon,authenticated;
