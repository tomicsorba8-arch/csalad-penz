-- Inkasszó (jegy-beszedés): 'inkasszo' szerep (pl. Zsuzsi, nem családtag). Csak a saját busz-sorait és a saját profilját látja.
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

commit;
