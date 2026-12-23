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
