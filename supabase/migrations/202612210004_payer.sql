alter table public.plans add column access_token uuid not null unique default gen_random_uuid(),
 add column last_setup text;
-- The owning nonprofit can copy its links. Anonymous clients only use the Edge Function.
create function public.checkout_link(payment uuid) returns uuid language sql security definer set search_path='' as $$
 select p.access_token from public.plans p join public.payments r on r.plan=p.id where r.id=payment
$$;
create function public.payer_action(req jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 p public.plans; r public.payments; action text:=req->>'action'; today date:=public.billing_day();
 balance int; amount int; term int; minimum int; account text; result jsonb;
begin
 select * into strict p from public.plans where access_token=(req->>'token')::uuid and item is not null for update;
 select i.minimum,o.stripe_account into minimum,account from public.items i join public.organizations o on i.owner=o.id where i.id=p.item;
 balance:=p.price-p.paid;
 result:=jsonb_build_object('account',account,'plan',p.id,'customer',p.customer);
 if action='view' then
  return jsonb_build_object('account',account,'item',(select name from public.items where id=p.item),
   'organization',(select name from public.organizations where id=p.owner),'status',p.status,
   'price',p.price,'paid',p.paid,'rate',p.installment,'months',p.installments_left,'minimum',minimum,
   'next',p.next_due,'missed',p.failures>0,'history',coalesce((select jsonb_agg(jsonb_build_object(
   'date',coalesce(recorded,created_at::date),'amount',amounts.amount,'state',case when state='cancelled' and kind='billing' then 'failed' else state end,
   'kind',kind) order by created_at desc) from public.payments amounts where plan=p.id),'[]'));
 end if;
 if p.status in ('draft','paid') then raise exception 'Unavailable'; end if;
 if action='pay' then
  amount:=(req->>'amount')::int;
  if amount is null or amount>balance or amount<=0 or (amount<500 and amount<>balance) then raise exception 'Invalid payment'; end if;
  select * into r from public.payments where plan=p.id and state='pending';
  if found then
   if r.kind<>'manual' or r.amount<>amount or r.created_at<now()-interval '22 hours' then raise exception 'Payment pending'; end if;
  else
   insert into public.payments(id,plan,owner,amount) values((req->>'attempt')::uuid,p.id,p.owner,amount) returning * into r;
  end if;
  return result||jsonb_build_object('payment',r.id,'amount',r.amount,'fee',r.fee);
 end if;
 if exists(select from public.payments where plan=p.id and state='pending' and (kind='billing' or action not in ('pause','cancel'))) then raise exception 'Payment pending'; end if;
 if action='cancel' then
  update public.plans set status='cancelled',next_due=null,failures=0 where id=p.id;
 elsif action='pause' and p.status='active' then
  update public.plans set status='paused',next_due=null where id=p.id;
 elsif action='resume' and p.status='paused' then
  update public.plans set status='active',failures=0,anchor_day=extract(day from today),
   cycle=(today+interval '1 month')::date,next_due=(today+interval '1 month')::date where id=p.id;
 elsif action='change' and p.status in ('active','paused') and p.failures=0 then
  if req->>'unit'='months' then
   term:=(req->>'value')::int;
   amount:=round(balance::numeric/nullif(term,0));
  else
   amount:=(req->>'value')::int;
   term:=ceil(balance::numeric/nullif(amount,0));
  end if;
  if amount is null or term is null or term not between 2 and 120 or amount<minimum or amount::bigint*(term-1)>=balance then raise exception 'Invalid schedule'; end if;
  update public.plans set installment=amount,installments_left=term where id=p.id;
 elsif action in ('setup','replace') and p.customer is not null and p.status in ('active','paused','stopped') then
  if action='setup' then return result; end if;
  if req->>'customer' is distinct from p.customer or req->>'card' is null or req->>'setup' is null then raise exception 'Card mismatch'; end if;
  if p.last_setup=req->>'setup' then return result; end if;
  update public.plans set payment_method=req->>'card',last_setup=req->>'setup' where id=p.id;
  if p.failures>0 and p.status<>'paused' then
   update public.plans set status='active',next_due=today,
    cycle=case when today>=public.month_after(cycle,anchor_day) then today else cycle end where id=p.id;
   return result||jsonb_build_object('retry',true);
  end if;
 else raise exception 'Unsupported change';
 end if;
 return result;
end $$;
revoke all on function public.payer_action(jsonb),public.checkout_link(uuid) from public,anon,authenticated;
grant execute on function public.payer_action(jsonb),public.checkout_link(uuid) to service_role;
