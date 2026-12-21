-- One authenticated owner per nonprofit for the trial.
create table public.organizations (
 id uuid primary key references auth.users,
 name text not null check(length(trim(name)) between 1 and 100),
 stripe_account text unique not null check(stripe_account ~ '^acct_[a-zA-Z0-9]+$')
);
create table public.items (
 id uuid primary key default gen_random_uuid(),
 owner uuid not null default auth.uid() references public.organizations,
 name text not null check(length(trim(name)) between 1 and 100),
 price integer not null check(price between 500 and 99999999),
 minimum integer not null check(minimum between 1 and price),
 methods text[] not null check(cardinality(methods)>0 and methods <@ array['full','split','monthly','later']),
 archived boolean not null default false,
 locked boolean not null default false,
 created_at timestamptz not null default now(),
 unique (id,owner)
);
alter table public.organizations enable row level security;
alter table public.items enable row level security;
create policy own_org on public.organizations for select to authenticated using(id=auth.uid());
create policy own_items on public.items to authenticated using(owner=auth.uid()) with check(owner=auth.uid());
revoke all on public.items, public.organizations from public, anon, authenticated;
grant select on public.organizations, public.items to authenticated;
grant insert(name,price,minimum,methods), update(name,price,minimum,methods,archived), delete on public.items to authenticated;

create function public.protect_item() returns trigger language plpgsql set search_path='' as $$
begin
 if old.locked and (tg_op='DELETE' or new.price<>old.price or not new.locked) then
   raise exception 'An item with payments cannot be deleted or repriced.';
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
create trigger protect_item before update or delete on public.items for each row execute function public.protect_item();

-- One RPC for the dashboard, executed with the caller's permissions.
create function public.item_api(action text, target uuid default null, fields jsonb default '{}')
returns jsonb language plpgsql security invoker set search_path='' as $$
declare f public.items; result public.items;
begin
 if action='list' then
  return jsonb_build_object('organization',(select name from public.organizations where id=auth.uid()),
   'items',coalesce((select jsonb_agg(i order by created_at desc) from public.items i),'[]'));
 end if;
 f:=jsonb_populate_record(null::public.items,fields);
 if action='create' then
  insert into public.items(name,price,minimum,methods) values(trim(f.name),f.price,f.minimum,f.methods) returning * into result;
 elsif action='duplicate' then
  insert into public.items(name,price,minimum,methods)
    select name,coalesce(f.price,price),minimum,methods from public.items where id=target returning * into result;
 elsif action='edit' then
  update public.items set name=trim(f.name),price=f.price,minimum=f.minimum,methods=f.methods where id=target returning * into result;
 elsif action='archive' then
  update public.items set archived=true where id=target returning * into result;
 elsif action='delete' then
  delete from public.items where id=target returning * into result;
 end if;
 if result.id is null then raise exception 'Item unavailable'; end if;
 return to_jsonb(result);
end $$;

create function public.public_item(target uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('name',i.name,'price',i.price,'minimum',i.minimum,'methods',i.methods,'organization',o.name,'account',o.stripe_account)
 from public.items i join public.organizations o on o.id=i.owner where i.id=target and not archived
$$;
revoke all on function public.item_api(text,uuid,jsonb),public.public_item(uuid) from public,anon,authenticated;
grant execute on function public.item_api(text,uuid,jsonb) to authenticated;
grant execute on function public.public_item(uuid) to anon,authenticated;
