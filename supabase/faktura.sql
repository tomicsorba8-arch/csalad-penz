-- Fakturázási emlékeztető. Az irodacegek.sql után kell lefuttatni, többször is lefuttatható.
begin;
alter table public.iroda_cegek add column if not exists fakturazas_datum date;

create table if not exists public.iroda_fakturak (
  tulaj uuid not null default auth.uid() references public.profilok(id) on delete cascade,
  ceg_id bigint not null references public.iroda_cegek(id) on delete cascade,
  honap text not null check (honap ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  token uuid not null default gen_random_uuid() unique,
  elkuldve timestamptz,
  fakturazva timestamptz,
  primary key (ceg_id, honap)
);
alter table public.iroda_fakturak enable row level security;
drop policy if exists iroda_faktura_enyem on public.iroda_fakturak;
create policy iroda_faktura_enyem on public.iroda_fakturak for all to authenticated
  using (tulaj = auth.uid() and public.szerepem() = 'csalad')
  with check (tulaj = auth.uid() and public.szerepem() = 'csalad'
    and exists (select 1 from public.iroda_cegek c where c.id = iroda_fakturak.ceg_id and c.tulaj = auth.uid()));
revoke all on public.iroda_fakturak from anon, authenticated;
grant select on public.iroda_fakturak to authenticated;
grant insert (ceg_id, honap, fakturazva), update (ceg_id, honap, fakturazva) on public.iroda_fakturak to authenticated;

-- az emailküldő azonosítása: itt csak a kulcsának a lenyomata (sha256) van, maga a kulcs nem
create table if not exists public.iroda_kuldo (hash text primary key);
alter table public.iroda_kuldo enable row level security;
revoke all on public.iroda_kuldo from anon, authenticated;

-- ma (vagy legfeljebb 2 napja) esedékes, még el nem küldött és le nem fakturázott emlékeztetők
create or replace function public.faktura_teendok(p_titok text)
returns table (ceg_id bigint, honap text, nev text, token uuid)
language sql security definer set search_path = public as $$
  insert into public.iroda_fakturak (tulaj, ceg_id, honap)
  select c.tulaj, c.id, to_char(e.nap, 'YYYY-MM')
    from public.iroda_cegek c
    cross join lateral (select (now() at time zone 'Europe/Bucharest')::date as ma) m
    cross join lateral (select date_trunc('month', m.ma)::date as elso) h
    cross join lateral (select h.elso + (least(extract(day from c.fakturazas_datum),
      extract(day from h.elso + interval '1 month - 1 day'))::int - 1) as nap) e
   where c.fakturazas_datum is not null and e.nap >= c.fakturazas_datum and m.ma - e.nap between 0 and 2
     and exists (select 1 from public.iroda_kuldo k where k.hash = encode(sha256(convert_to(p_titok, 'UTF8')), 'hex'))
  on conflict (ceg_id, honap) do nothing;

  select f.ceg_id, f.honap, c.nev, f.token
    from public.iroda_fakturak f join public.iroda_cegek c on c.id = f.ceg_id
   where f.elkuldve is null and f.fakturazva is null and c.fakturazas_datum is not null
     and f.honap = to_char(now() at time zone 'Europe/Bucharest', 'YYYY-MM')
     and exists (select 1 from public.iroda_kuldo k where k.hash = encode(sha256(convert_to(p_titok, 'UTF8')), 'hex'));
$$;

create or replace function public.faktura_elkuldve(p_titok text, p_ceg bigint, p_honap text) returns void
language sql security definer set search_path = public as $$
  update public.iroda_fakturak set elkuldve = now()
   where ceg_id = p_ceg and honap = p_honap
     and exists (select 1 from public.iroda_kuldo k where k.hash = encode(sha256(convert_to(p_titok, 'UTF8')), 'hex'));
$$;

-- az emailben lévő gomb: a kitalálhatatlan token egyetlen céget és hónapot jelöl meg
create or replace function public.faktura_jelol(p_token uuid)
returns table (nev text, honap text)
language sql security definer set search_path = public as $$
  with u as (
    update public.iroda_fakturak f set fakturazva = coalesce(f.fakturazva, now())
     where f.token = p_token returning f.ceg_id, f.honap
  )
  select c.nev, u.honap from u join public.iroda_cegek c on c.id = u.ceg_id;
$$;

revoke all on function public.faktura_teendok(text), public.faktura_elkuldve(text, bigint, text), public.faktura_jelol(uuid) from public;
grant execute on function public.faktura_teendok(text), public.faktura_elkuldve(text, bigint, text), public.faktura_jelol(uuid) to anon, authenticated;
commit;
