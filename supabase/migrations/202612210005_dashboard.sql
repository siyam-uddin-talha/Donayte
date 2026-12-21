alter table public.plans drop constraint plans_status_check,
 add constraint plans_status_check check(status in ('draft','active','manual','paused','cancelled','stopped','paid','forgiven','refunded','refunding')),
 add column reference text not null default upper(left(gen_random_uuid()::text,8)),
 add column sponsored integer not null default 0 check(sponsored between 0 and price-paid),
 add column refund_mode text, add column prior_status text;
alter table public.payments drop constraint payments_state_check,
 add constraint payments_state_check check(state in ('pending','paid','cancelled','refunding','refunded')),
 add column refund_id text unique;
alter table public.payments drop column fee;
alter table public.payments add column fee integer generated always as
 (case when kind in ('cash','check','transfer') then 0 else round(amount::numeric*0.03)::int end) stored;

create function public.manage_plan(actor uuid,req jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 p public.plans; r public.payments; op text:=req->>'action'; total int; value int;
begin
 select * into strict p from public.plans where id=(req->>'id')::uuid and owner=actor and status<>'draft' for update;
 if op in ('pause','resume','change','cancel') then
  perform public.payer_action(jsonb_build_object('token',p.access_token,'action',op,'unit',req->>'unit','value',req->>'value'));
  return '{}';
 end if;
 if exists(select from public.payments where plan=p.id and state='pending') then raise exception 'Unsettled charge'; end if;
 if op='finish' then
  update public.payments set state='refunded',refund_id=req->>'refund'
   where plan=p.id and id=(req->>'payment')::uuid and state='refunding' and req->>'refund' is not null returning * into strict r;
  if not exists(select from public.payments where plan=p.id and state='refunding') then
   update public.plans set paid=paid-r.amount,status=case when refund_mode='all' then 'refunded' when prior_status='paid' then 'manual' else prior_status end,
    next_due=case when refund_mode='all' then null else next_due end,
    failures=case when refund_mode='all' then 0 else failures end,
    installments_left=case when installment>0 and refund_mode<>'all' then ceil((price-paid+r.amount)::numeric/installment) else 0 end,
    refund_mode=null,prior_status=null where id=p.id;
  else
   update public.plans set paid=paid-r.amount where id=p.id;
  end if;
  return '{}';
 end if;
 if p.status in ('forgiven','refunded') then raise exception 'Closed'; end if;
 if op in ('refund','all') then
  if p.status<>'refunding' then
   update public.payments set state='refunding' where plan=p.id and state='paid' and intent is not null
    and (op='all' or id=(req->>'payment')::uuid);
   if not found then
    if op='refund' then raise exception 'No refundable payment'; end if;
    update public.plans set status='refunded',next_due=null,failures=0 where id=p.id;
    return '[]';
   end if;
   update public.plans set prior_status=status,status='refunding',refund_mode=op where id=p.id;
  elsif op<>p.refund_mode then raise exception 'Refund in progress';
  end if;
  return (select jsonb_agg(jsonb_build_object('payment',x.id,'intent',x.intent,'account',o.stripe_account,'amount',x.amount))
   from public.payments x join public.organizations o on o.id=x.owner where x.plan=p.id and x.state='refunding');
 end if;
 if p.status in ('paid','refunding') then raise exception 'Unavailable'; end if;
 if op='forgive' then
  update public.plans set sponsored=price-paid,status='forgiven',next_due=null,failures=0 where id=p.id;
 elsif op='offline' and req->>'kind' in ('cash','check','transfer') then
  value:=(req->>'amount')::int;
  total:=p.paid+value;
  if value<=0 or total>p.price then raise exception 'Invalid amount'; end if;
  insert into public.payments(id,plan,owner,amount,state,kind,recorded)
   values((req->>'attempt')::uuid,p.id,p.owner,value,'paid',req->>'kind',public.billing_day());
  update public.plans set paid=total,
   installments_left=case when installment>0 then least(installments_left,ceil((price-total)::numeric/installment)) else 0 end,
   status=case when total=price then 'paid' else status end,
   failures=case when total=price then 0 else failures end,
   next_due=case when total=price then null else next_due end where id=p.id;
 else raise exception 'Unsupported action';
 end if;
 return '{}';
end $$;
revoke all on function public.manage_plan(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.manage_plan(uuid,jsonb) to service_role;
create or replace function public.payer_action(req jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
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
   'sponsored',p.sponsored,'price',p.price,'paid',p.paid,'rate',p.installment,'months',p.installments_left,'minimum',minimum,
   'next',p.next_due,'missed',p.failures>0,'history',coalesce((select jsonb_agg(jsonb_build_object(
   'date',coalesce(recorded,created_at::date),'amount',amounts.amount,'state',case when state='cancelled' and kind='billing' then 'failed' else state end,
   'kind',kind) order by created_at desc) from public.payments amounts where plan=p.id),'[]'));
 end if;
 if p.status in ('draft','paid','forgiven','refunded','refunding') then raise exception 'Unavailable'; end if;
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
