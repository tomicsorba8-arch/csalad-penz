-- Családi pénzkövető – adatbázis (Supabase / Postgres)
-- Szerepek: 'csalad' = mindent lát; 'sofor' = csak a saját busz-bevételét; 'var' = még nincs jóváhagyva.
-- Az első regisztráló automatikusan 'csalad' (admin), a többieket a család hagyja jóvá az appban.

-- ---------- profilok ----------
create table if not exists public.profilok (
  id uuid primary key references auth.users(id) on delete cascade,
  nev text not null default '',
  email text,
  szerep text not null default 'var' check (szerep in ('csalad','sofor','var')),
  letrehozva timestamptz not null default now()
);
alter table public.profilok enable row level security;

create or replace function public.szerepem() returns text
language sql stable security definer set search_path = public as $$
  select szerep from public.profilok where id = auth.uid()
$$;

create or replace function public.uj_felhasznalo() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profilok (id, nev, email, szerep)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'nev', split_part(new.email, '@', 1)),
    new.email,
    case when exists (select 1 from public.profilok where szerep = 'csalad') then 'var' else 'csalad' end
  );
  return new;
end $$;

drop trigger if exists uj_felhasznalo on auth.users;
create trigger uj_felhasznalo after insert on auth.users
  for each row execute function public.uj_felhasznalo();

drop policy if exists profil_olvas on public.profilok;
create policy profil_olvas on public.profilok for select
  using (id = auth.uid() or public.szerepem() = 'csalad');
drop policy if exists profil_modosit on public.profilok;
create policy profil_modosit on public.profilok for update
  using (public.szerepem() = 'csalad') with check (public.szerepem() = 'csalad');

-- ---------- tételek (minden pénzmozgás: fiók, kártya, bank) ----------
create table if not exists public.tetelek (
  id bigint generated always as identity primary key,
  datum date not null default current_date,
  irany text not null check (irany in ('be','ki')),
  osszeg numeric(12,2) not null check (osszeg > 0),
  penznem text not null default 'RON',
  forras text not null default 'fiok' check (forras in ('fiok','kartya','bank')),
  ceg text not null default 'csalad' check (ceg in ('csalad','sajat_ceg','busz')),
  kategoria text not null default 'egyéb',
  megjegyzes text not null default '',
  szemely text,              -- Anya / Apa / Tomi: ki vette ki / tette be
  bank text,                 -- 'bt' / 'revolut' importnál
  import_kulcs text unique,  -- duplikált import ellen
  ki uuid default auth.uid() references public.profilok(id),
  letrehozva timestamptz not null default now()
);
alter table public.tetelek enable row level security;
drop policy if exists tetel_csalad on public.tetelek;
create policy tetel_csalad on public.tetelek for all
  using (public.szerepem() = 'csalad') with check (public.szerepem() = 'csalad');

-- ---------- fiók megszámolások ----------
create table if not exists public.szamolasok (
  id bigint generated always as identity primary key,
  ido timestamptz not null default now(),
  szamolt numeric(12,2) not null,
  vart numeric(12,2) not null,
  megjegyzes text not null default '',
  ki uuid default auth.uid() references public.profilok(id)
);
alter table public.szamolasok enable row level security;
drop policy if exists szamolas_csalad on public.szamolasok;
create policy szamolas_csalad on public.szamolasok for all
  using (public.szerepem() = 'csalad') with check (public.szerepem() = 'csalad');

-- ---------- busz napi bevétel (a sofőrök írják) ----------
create table if not exists public.busz_bevetel (
  id bigint generated always as identity primary key,
  datum date not null default current_date,
  osszeg numeric(12,2) not null check (osszeg >= 0),
  busz text not null default '',
  megjegyzes text not null default '',
  atveve boolean not null default false,   -- a család átvette-e a pénzt
  tipus text not null default 'napi' check (tipus in ('napi','kirandulas','abonament')),  -- napi járat / kirándulás / abonament
  sofor uuid not null default auth.uid() references public.profilok(id),
  letrehozva timestamptz not null default now()
);
alter table public.busz_bevetel enable row level security;
drop policy if exists busz_olvas on public.busz_bevetel;
create policy busz_olvas on public.busz_bevetel for select
  using (sofor = auth.uid() or public.szerepem() = 'csalad');
drop policy if exists busz_ir on public.busz_bevetel;
create policy busz_ir on public.busz_bevetel for insert
  with check (sofor = auth.uid() and public.szerepem() in ('sofor','csalad'));
drop policy if exists busz_modosit on public.busz_bevetel;
create policy busz_modosit on public.busz_bevetel for update
  using (public.szerepem() = 'csalad' or (sofor = auth.uid() and datum = current_date and not atveve))
  with check (public.szerepem() = 'csalad' or (sofor = auth.uid() and datum = current_date and not atveve));
drop policy if exists busz_torol on public.busz_bevetel;
create policy busz_torol on public.busz_bevetel for delete
  using (public.szerepem() = 'csalad' or (sofor = auth.uid() and datum = current_date and not atveve));

grant select, insert, update, delete on public.profilok, public.tetelek, public.szamolasok, public.busz_bevetel to authenticated;
revoke all on public.profilok, public.tetelek, public.szamolasok, public.busz_bevetel from anon;

-- migráció (meglévő adatbázishoz):
alter table public.tetelek add column if not exists szemely text;
alter table public.busz_bevetel add column if not exists tipus text not null default 'napi' check (tipus in ('napi','kirandulas','abonament'));

-- migráció: naplózott törlés (lásd torles.sql)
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

-- saját (privát) pénz, lásd sajat.sql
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

-- migráció: inkasszó (lásd inkasszo.sql) – jegy-beszedés): 'inkasszo' szerep (pl. Zsuzsi, nem családtag). Csak a saját busz-sorait és a saját profilját látja.
-- A lapok a busz_bevetel sorai: tipus = 'inkasszo', inkasszo = {ki, sorok:[{datum, be, ki}]}.
-- Többször is lefuttatható.
begin;

alter table public.busz_bevetel add column if not exists inkasszo jsonb;

-- a régi (automatikusan elnevezett) check szabályok cseréje
do $$
declare r record;
begin
  for r in
    select c.conrelid::regclass as tabla, c.conname
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and c.conkey = array[a.attnum]
    where c.contype = 'c'
      and ((c.conrelid = 'public.busz_bevetel'::regclass and a.attname = 'tipus')
        or (c.conrelid = 'public.profilok'::regclass and a.attname = 'szerep'))
  loop
    execute format('alter table %s drop constraint %I', r.tabla, r.conname);
  end loop;
end $$;

alter table public.busz_bevetel add constraint busz_bevetel_tipus_check check (tipus in ('napi','kirandulas','abonament','inkasszo'));
alter table public.profilok add constraint profilok_szerep_check check (szerep in ('csalad','sofor','inkasszo','var'));

-- beírni csak a saját nevében lehet; "átvéve" jelöléssel csak a család írhat be
drop policy if exists busz_ir on public.busz_bevetel;
create policy busz_ir on public.busz_bevetel for insert
  with check (sofor = auth.uid() and public.szerepem() in ('sofor','inkasszo','csalad')
    and (public.szerepem() = 'csalad' or not atveve));

commit;

-- mentett jegy-lap törlése: naplózva, és ha már a fiókban volt, onnan is kikerül
create or replace function public.busz_torles(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare r public.busz_bevetel; t public.tetelek; nev_ text;
begin
  select * into r from public.busz_bevetel where id = p_id for update;
  if not found or r.inkasszo is null then raise exception 'Nincs ilyen jegy-lap'; end if;
  if public.szerepem() is distinct from 'csalad'
     and not (public.szerepem() = 'inkasszo' and r.sofor = auth.uid() and not r.atveve) then
    raise exception 'Ezt már csak a család törölheti';
  end if;
  select nev into nev_ from public.profilok where id = r.sofor;
  select * into t from public.tetelek x
    where x.ceg = 'busz' and x.forras = 'fiok' and x.irany = 'be' and x.datum = r.datum and x.osszeg = r.osszeg
      and x.megjegyzes = 'Busz: ' || coalesce(nev_, '') || case when r.busz <> '' then ' – ' || r.busz else '' end
    order by abs(extract(epoch from (x.letrehozva - r.letrehozva))) limit 1;
  insert into public.torolt_tetelek (tetel_id, adat, torolte, torolte_nev)
    values (r.id, to_jsonb(r) || jsonb_build_object('beirta', nev_, 'fiok_tetel', case when t.id is null then null else to_jsonb(t) end),
            auth.uid(), (select nev from public.profilok where id = auth.uid()));
  if t.id is not null then delete from public.tetelek where id = t.id; end if;
  delete from public.busz_bevetel where id = r.id;
end $$;
revoke all on function public.busz_torles(bigint) from public, anon;
grant execute on function public.busz_torles(bigint) to authenticated;

-- jegy-lapot közvetlenül nem lehet törölni, csak a naplózó függvénnyel
drop policy if exists busz_torol on public.busz_bevetel;
create policy busz_torol on public.busz_bevetel for delete
  using (inkasszo is null and (public.szerepem() = 'csalad' or (sofor = auth.uid() and datum = current_date and not atveve)));

-- migráció: busz 2 (lásd busz2.sql)
-- Busz 2: "ki hozta a pénzt" mező, és minden busz-sor naplózva törölhető (nem csak a jegy-lapok).
-- Az inkasszo.sql után kell lefuttatni. Többször is lefuttatható.
begin;

-- ki hozta a pénzt (Jukán / Vígh / Sándor); a régi soroknál üres
alter table public.busz_bevetel add column if not exists szemely text;

-- busz-sor törlése naplózva. Család: bármelyiket; inkasszo: csak a saját, még át nem vett jegy-lapját; más: semmit.
create or replace function public.busz_torles(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare r public.busz_bevetel; t public.tetelek; nev_ text; szerep_ text := coalesce(public.szerepem(), '');
begin
  if szerep_ not in ('csalad', 'inkasszo') then raise exception 'Nincs jogod törölni'; end if;
  select * into r from public.busz_bevetel where id = p_id for update;
  if not found then raise exception 'Nincs ilyen busz-bevétel'; end if;
  if szerep_ = 'inkasszo' and (r.sofor is distinct from auth.uid() or r.inkasszo is null or r.atveve) then
    raise exception 'Ezt csak a család törölheti';
  end if;
  select nev into nev_ from public.profilok where id = r.sofor;
  -- csak átvett sornak van párja a fiókban; át nem vettnél egy másik, ugyanolyan beírás tételét törölnénk
  if r.atveve then
    select * into t from public.tetelek x
      where x.ceg = 'busz' and x.forras = 'fiok' and x.irany = 'be' and x.datum = r.datum and x.osszeg = r.osszeg
        and x.megjegyzes = 'Busz: ' || coalesce(nev_, '') || case when r.busz <> '' then ' – ' || r.busz else '' end
      order by abs(extract(epoch from (x.letrehozva - r.letrehozva))) limit 1;
  end if;
  insert into public.torolt_tetelek (tetel_id, adat, torolte, torolte_nev)
    values (r.id, to_jsonb(r) || jsonb_build_object('beirta', nev_, 'fiok_tetel', case when t.id is null then null else to_jsonb(t) end),
            auth.uid(), (select nev from public.profilok where id = auth.uid()));
  if t.id is not null then delete from public.tetelek where id = t.id; end if;
  delete from public.busz_bevetel where id = r.id;
end $$;
revoke all on function public.busz_torles(bigint) from public, anon;
grant execute on function public.busz_torles(bigint) to authenticated;

-- közvetlenül csak a sofőr törölhet: a saját, mai, még át nem vett, nem jegy-lap sorát; minden más a naplózó függvénnyel megy
drop policy if exists busz_torol on public.busz_bevetel;
create policy busz_torol on public.busz_bevetel for delete
  using (public.szerepem() = 'sofor' and sofor = auth.uid() and datum = current_date and not atveve and inkasszo is null);

commit;

-- migráció: irodai cégek (lásd irodacegek.sql)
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

-- fakturázási emlékeztető: lásd faktura.sql (a schema.sql és irodacegek.sql után futtatandó)
