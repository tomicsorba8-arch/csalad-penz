-- Saját (privát) pénz: mindenki csak a SAJÁT sorait látja, a család többi tagja sem.
create table if not exists public.sajat_tetelek (
  id bigint generated always as identity primary key,
  tulaj uuid not null default auth.uid() references public.profilok(id) on delete cascade,
  datum date not null default current_date,
  irany text not null check (irany in ('be','ki')),
  osszeg numeric(12,2) not null check (osszeg > 0),
  zseb text not null check (zseb in ('mind','dolgozott','3d')),   -- a 3d a dolgozott része
  tipus text not null default '',
  megjegyzes text not null default '',
  letrehozva timestamptz not null default now()
);
create index if not exists sajat_tetelek_tulaj on public.sajat_tetelek (tulaj, datum desc);

-- havonta egy sor: mikor és mennyi ösztöndíj jön; a "mind" egyenlegbe a dátum napján számít bele
create table if not exists public.sajat_osztondij (
  tulaj uuid not null default auth.uid() references public.profilok(id) on delete cascade,
  honap text not null check (honap ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  datum date not null,
  osszeg numeric(12,2) not null check (osszeg > 0),
  primary key (tulaj, honap)
);

alter table public.sajat_tetelek enable row level security;
alter table public.sajat_osztondij enable row level security;
drop policy if exists sajat_tetel_enyem on public.sajat_tetelek;
create policy sajat_tetel_enyem on public.sajat_tetelek for all to authenticated
  using (tulaj = auth.uid() and public.szerepem() = 'csalad') with check (tulaj = auth.uid() and public.szerepem() = 'csalad');
drop policy if exists sajat_osztondij_enyem on public.sajat_osztondij;
create policy sajat_osztondij_enyem on public.sajat_osztondij for all to authenticated
  using (tulaj = auth.uid() and public.szerepem() = 'csalad') with check (tulaj = auth.uid() and public.szerepem() = 'csalad');

revoke all on public.sajat_tetelek, public.sajat_osztondij from anon, authenticated;
grant select, insert, update, delete on public.sajat_tetelek, public.sajat_osztondij to authenticated;
