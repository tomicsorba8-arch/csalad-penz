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

commit;
