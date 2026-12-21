-- Dashboard filters, report history and foreign key lookups.
create index items_owner on public.items(owner);
create index plans_owner_payer on public.plans(owner, payer);
create index payments_owner on public.payments(owner);
create index payment_events_payment on public.payment_events(payment);
create index reports_owner_created on public.reports(owner, created_at desc);
create index receipts_owner_received on public.receipts(owner, received desc);
create index prefills_item on public.prefills(item);
create index prefills_plan on public.prefills(plan) where plan is not null;

-- Only database triggers should call these routines.
revoke execute on function public.protect_item(), public.pending_guard(),
  public.plan_events() from public, anon, authenticated, service_role;
