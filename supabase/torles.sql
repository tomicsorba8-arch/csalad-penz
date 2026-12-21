-- Törlés naplózva: a törölt tétel átkerül a torolt_tetelek táblába (ki, mikor törölte), és onnan nem lehet törölni.
create table if not exists public.torolt_tetelek (
  id bigint generated always as identity primary key,
  tetel_id bigint not null,
  adat jsonb not null,
  torolte uuid default auth.uid() references public.profilok(id),
  torolte_nev text,
  torolve timestamptz not null default now()
);
alter table public.torolt_tetelek enable row level security;
drop policy if exists torolt_olvas on public.torolt_tetelek;
create policy torolt_olvas on public.torolt_tetelek for select using (public.szerepem() = 'csalad');
revoke all on public.torolt_tetelek from anon, authenticated;
grant select on public.torolt_tetelek to authenticated;

-- tételeket közvetlenül már nem lehet törölni, csak a naplózó függvénnyel
drop policy if exists tetel_csalad on public.tetelek;
drop policy if exists tetel_olvas on public.tetelek;
drop policy if exists tetel_ir on public.tetelek;
drop policy if exists tetel_modosit on public.tetelek;
create policy tetel_olvas on public.tetelek for select using (public.szerepem() = 'csalad');
create policy tetel_ir on public.tetelek for insert with check (public.szerepem() = 'csalad');
create policy tetel_modosit on public.tetelek for update using (public.szerepem() = 'csalad') with check (public.szerepem() = 'csalad');
revoke delete on public.tetelek from authenticated;

create or replace function public.tetel_torles(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare r public.tetelek;
begin
  if public.szerepem() is distinct from 'csalad' then raise exception 'Nincs jogod törölni'; end if;
  select * into r from public.tetelek where id = p_id;
  if not found then raise exception 'Nincs ilyen tétel'; end if;
  insert into public.torolt_tetelek (tetel_id, adat, torolte, torolte_nev)
    values (r.id, to_jsonb(r), auth.uid(), (select nev from public.profilok where id = auth.uid()));
  delete from public.tetelek where id = p_id;
end $$;
revoke all on function public.tetel_torles(bigint) from public, anon;
grant execute on function public.tetel_torles(bigint) to authenticated;
