-- Irodai cégek: ki mennyit fizet havonta. Privát: mindenki csak a SAJÁT sorait látja (mint a sajat_* tábláknál).
-- A schema.sql után kell lefuttatni. Többször is lefuttatható.
begin;

create table if not exists public.iroda_cegek (
  id bigint generated always as identity primary key,
  tulaj uuid not null default auth.uid() references public.profilok(id) on delete cascade,
  nev text not null check (length(trim(nev)) > 0),
  letrehozva timestamptz not null default now()
);

create table if not exists public.iroda_honapok (
  tulaj uuid not null default auth.uid() references public.profilok(id) on delete cascade,
  ceg_id bigint not null references public.iroda_cegek(id) on delete cascade,
  honap text not null check (honap ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  datum date,
  konyveles numeric(12,2) not null default 0 check (konyveles >= 0),
  egyeb numeric(12,2) not null default 0 check (egyeb >= 0),
  sikerdij numeric(12,2) not null default 0 check (sikerdij >= 0),
  implementalas numeric(12,2) not null default 0 check (implementalas >= 0),
  konvencio numeric(12,2) not null default 0 check (konvencio >= 0),
  befizette boolean not null default false,
  primary key (ceg_id, honap)
);

alter table public.iroda_honapok add column if not exists konyveles_fizetve boolean not null default false;
alter table public.iroda_honapok add column if not exists egyeb_fizetve boolean not null default false;
alter table public.iroda_honapok add column if not exists sikerdij_fizetve boolean not null default false;
alter table public.iroda_honapok add column if not exists implementalas_fizetve boolean not null default false;
alter table public.iroda_honapok add column if not exists konvencio_fizetve boolean not null default false;
-- a régi egyetlen „befizette” jelölés átvitele tételenként
update public.iroda_honapok set konyveles_fizetve = konyveles > 0, egyeb_fizetve = egyeb > 0, sikerdij_fizetve = sikerdij > 0, implementalas_fizetve = implementalas > 0, konvencio_fizetve = konvencio > 0, befizette = false where befizette;

alter table public.iroda_cegek enable row level security;
alter table public.iroda_honapok enable row level security;
drop policy if exists iroda_ceg_enyem on public.iroda_cegek;
create policy iroda_ceg_enyem on public.iroda_cegek for all to authenticated
  using (tulaj = auth.uid() and public.szerepem() = 'csalad') with check (tulaj = auth.uid() and public.szerepem() = 'csalad');
drop policy if exists iroda_honap_enyem on public.iroda_honapok;
create policy iroda_honap_enyem on public.iroda_honapok for all to authenticated
  using (tulaj = auth.uid() and public.szerepem() = 'csalad')
  with check (tulaj = auth.uid() and public.szerepem() = 'csalad'
    and exists (select 1 from public.iroda_cegek c where c.id = iroda_honapok.ceg_id and c.tulaj = auth.uid()));

revoke all on public.iroda_cegek, public.iroda_honapok from anon, authenticated;
grant select, insert, update, delete on public.iroda_cegek, public.iroda_honapok to authenticated;

commit;
