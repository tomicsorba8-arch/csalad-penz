// Saját pénz – privát oldal (csak a tulajdonosa látja, az RLS védi).
// Két zseb: 'mind' (szülinap, kapott pénz, ösztöndíj) és 'dolgozott' (munka), amin belül külön látszik a '3d'.
import { esedekes, kovetkezo, osztondijAblak } from './osztondij.js'

const ZSEBEK = { mind: 'Mind', dolgozott: 'Dolgozott', '3d': '3D' }
const TIPUSOK = ['Szülinap', 'Kapott', 'Egyéb']
const SZUROK = { osszes: 'Összes', mind: 'Mind', dolgozott: 'Dolgozott', '3d': '3D' }
let szuro = 'osszes'

// baniban (egész számként) összegzünk, hogy ne legyen kerekítési hiba
const bani = n => Math.round(Number(n) * 100)
const egyenleg = sorok => sorok.reduce((s, t) => s + (t.irany === 'be' ? 1 : -1) * bani(t.osszeg), 0)
const rovidDatum = d => new Date(d + 'T12:00:00').toLocaleDateString('hu-HU', { month: 'short', day: 'numeric' })

const latszik = t => szuro === 'osszes' || t.zseb === szuro || (szuro === 'dolgozott' && t.zseb === '3d')

export async function sajatOldal(ctx) {
  const { sb, $, esc, penz, datumSzoveg, ma } = ctx
  const [tetelek, osztondij] = await Promise.all([
    sb.from('sajat_tetelek').select('*').order('datum', { ascending: false }).order('id', { ascending: false }),
    sb.from('sajat_osztondij').select('*'),
  ])
  const hiba = tetelek.error || osztondij.error
  if (hiba) {
    console.error(hiba)
    $('#tartalom').innerHTML = `<div class="ures">Nem sikerült betölteni a saját pénzedet.<br>${esc(hiba.message || '')}</div>
      <button class="gomb" id="sajat-ujra">Újra</button>`
    $('#sajat-ujra').onclick = () => ctx.rajzol()
    return
  }

  const data = tetelek.data || [], osztondijak = osztondij.data || []
  const megjott = esedekes(osztondijak, ma()), jon = kovetkezo(osztondijak, ma())
  const zsebben = z => data.filter(t => t.zseb === z)
  const harom = zsebben('3d')
  const mind = egyenleg(zsebben('mind')) + megjott.reduce((s, o) => s + bani(o.osszeg), 0)
  const haromEgyenleg = egyenleg(harom)
  const dolgozott = egyenleg(zsebben('dolgozott')) + haromEgyenleg
  const haromSzerzett = egyenleg(harom.filter(t => t.irany === 'be'))
  const osztondijSzoveg = jon ? `Következő ösztöndíj: ${penz(jon.osszeg)} · ${rovidDatum(jon.datum)}`
    : osztondijak.length ? 'Nincs több beállított ösztöndíj' : 'Az ösztöndíj még nincs beállítva'

  $('#tartalom').innerHTML = `
    <div class="kartya" style="text-align:center">
      <div class="cimke">Összesen</div>
      <div class="nagy">${penz((mind + dolgozott) / 100)}</div>
    </div>
    <div class="kartya hero">
      <div class="cimke">Mind</div>
      <div class="nagy">${penz(mind / 100)}</div>
      <div class="cimke">${esc(osztondijSzoveg)}</div>
    </div>
    <div class="gombsor">
      <button class="gomb ki" data-uj="mind" data-irany="ki">− Kivettem</button>
      <button class="gomb be" data-uj="mind" data-irany="be">+ Betettem</button>
    </div>
    <button class="gomb" id="osztondij-beallit" style="margin-bottom:26px">Ösztöndíj beállítása</button>

    <div class="kartya hero">
      <div class="cimke">Dolgozott</div>
      <div class="nagy">${penz(dolgozott / 100)}</div>
      <div style="display:flex;align-items:center;gap:8px;margin-top:16px;padding:14px;border:1px solid #3a3a3a;border-radius:14px;background:#1c1c1c">
        <div style="flex:1;min-width:0">
          <div class="cimke">3D</div>
          <div style="font-size:22px;font-weight:700;letter-spacing:-.6px">${penz(haromEgyenleg / 100)}</div>
          <div class="cimke">Eddig szerzett: ${penz(haromSzerzett / 100)}</div>
        </div>
        <button class="halvany" data-uj="3d" data-irany="ki" aria-label="Kivettem a 3D pénzből" style="width:44px;height:44px;font-size:20px;padding:0">−</button>
        <button class="halvany" data-uj="3d" data-irany="be" aria-label="Betettem a 3D pénzhez" style="width:44px;height:44px;font-size:20px;padding:0">+</button>
      </div>
    </div>
    <div class="gombsor">
      <button class="gomb ki" data-uj="dolgozott" data-irany="ki">− Kivettem</button>
      <button class="gomb be" data-uj="dolgozott" data-irany="be">+ Betettem</button>
    </div>

    <h2>Mozgások</h2>
    <div class="valaszto" id="sajat-szuro" style="margin-bottom:12px">
      ${Object.entries(SZUROK).map(([k, n]) => `<button type="button" data-szuro="${k}">${n}</button>`).join('')}
    </div>
    <div class="kartya" id="sajat-lista"></div>`

  const listaRajz = () => {
    $('#sajat-szuro').querySelectorAll('button').forEach(b => {
      b.classList.toggle('aktiv', b.dataset.szuro === szuro)
      b.setAttribute('aria-pressed', b.dataset.szuro === szuro)
    })
    // az ösztöndíj a 'mind' zsebbe jön, dátum szerint a többi közé (a rendezés stabil, a napon belüli sorrend marad)
    const sorok = [...megjott.map(o => ({ ...o, osztondij: true, zseb: 'mind', irany: 'be', megjegyzes: 'Ösztöndíj' })), ...data]
      .filter(latszik).sort((a, b) => (a.datum < b.datum ? 1 : a.datum > b.datum ? -1 : 0))
    const hely = $('#sajat-lista')
    hely.innerHTML = sorok.length ? `<ul class="lista">${sorok.map(t => `
      <li ${t.osztondij ? `data-osztondij="${esc(t.honap)}" style="cursor:pointer"` : `data-id="${t.id}"`}>
        <div class="bal">
          <div class="fo-szoveg">${esc(t.megjegyzes || t.tipus || (t.irany === 'be' ? 'Bevétel' : 'Kivétel'))}</div>
          <div class="cimke"><span class="chip">${ZSEBEK[t.zseb]}</span>${t.tipus && t.megjegyzes ? esc(t.tipus) + ' · ' : ''}${datumSzoveg(t.datum)}</div>
        </div>
        <div class="jobb ${t.irany === 'be' ? 'zold' : 'piros'}">${t.irany === 'be' ? '+' : '−'}${penz(t.osszeg)}</div>
      </li>`).join('')}</ul>` : '<div class="ures">Itt még nincs mozgás</div>'
    hely.querySelectorAll('li[data-osztondij]').forEach(li => li.onclick = () => osztondijAblak(ctx, osztondijak))
    hely.querySelectorAll('li[data-id]').forEach(li => li.onclick = () => sajatAblak(ctx, data.find(t => t.id == li.dataset.id)))
    ctx.huzhatoLista(async id => {
      const { error } = await sb.from('sajat_tetelek').delete().eq('id', id)
      return { error }
    })
  }
  listaRajz()

  $('#sajat-szuro').onclick = e => {
    const b = e.target.closest('button'); if (!b || b.dataset.szuro === szuro) return
    szuro = b.dataset.szuro; listaRajz()
  }
  $('#osztondij-beallit').onclick = () => osztondijAblak(ctx, osztondijak)
  $('#tartalom').querySelectorAll('[data-uj]').forEach(b => b.onclick = () => sajatAblak(ctx, null, b.dataset.uj, b.dataset.irany))
}

function sajatAblak(ctx, t, zseb = 'mind', irany = 'be') {
  const { sb, esc, ma, szam, uzen, hibas } = ctx
  const uj = !t
  t = t || { irany, zseb, osszeg: '', tipus: '', megjegyzes: '', datum: ma() }
  const ki = t.irany === 'ki', mind = t.zseb === 'mind'
  const tipus = TIPUSOK.includes(t.tipus) ? t.tipus : 'Kapott'
  const valaszto = (nev, ertek, lista) => `<input type="hidden" name="${nev}" value="${esc(ertek)}">
    <div class="valaszto" data-nev="${nev}">${lista.map(([k, n]) => `<button type="button" data-ertek="${k}" class="${k === ertek ? 'aktiv' : ''}">${n}</button>`).join('')}</div>`

  ctx.ablak(`
    <h3>${ki ? '− Kivettem' : '+ Betettem'} · ${mind ? 'Mind' : 'Dolgozott'}</h3>
    ${mind ? '' : `<label>Melyikből?</label>${valaszto('zseb', t.zseb, [['dolgozott', 'Munka'], ['3d', '3D']])}`}
    <label>Összeg (lej)</label>
    <input name="osszeg" class="osszeg-mezo" inputmode="decimal" required placeholder="0" value="${esc(t.osszeg)}" ${uj ? 'autofocus' : ''}>
    ${mind && !ki ? `<label>Milyen pénz?</label>${valaszto('tipus', tipus, TIPUSOK.map(x => [x, x]))}` : ''}
    <label>${ki ? 'Mire vetted ki?' : 'Honnan jött?'}</label>
    <input name="megjegyzes" ${ki ? 'required' : ''} value="${esc(t.megjegyzes)}" placeholder="${ki ? 'pl. mozi' : mind ? 'pl. nagymamától' : 'pl. weboldal'}">
    <label>Dátum</label><input type="date" name="datum" value="${esc(t.datum)}">
    <div class="ablak-gombok">
      ${uj ? '<button type="button" class="gomb" data-megse>Mégse</button>' : '<button type="button" class="gomb ki" data-torles>Törlés</button>'}
      <button class="gomb fo" value="ok">Mentés</button>
    </div>
  `, async (f, gomb) => {
    if (gomb === 'torol') {
      const { error } = await sb.from('sajat_tetelek').delete().eq('id', t.id)
      if (hibas(error)) return false
      uzen('Törölve'); ctx.rajzol(); return
    }
    const osszeg = bani(szam(f.get('osszeg'))) / 100
    if (!(osszeg > 0)) { uzen('Adj meg egy összeget', true); return false }
    const megjegyzes = String(f.get('megjegyzes') || '').trim()
    if (ki && !megjegyzes) { uzen('Írd be, mire vetted ki', true); return false }
    const sor = { irany: t.irany, zseb: mind ? 'mind' : f.get('zseb') === '3d' ? '3d' : 'dolgozott', osszeg,
      tipus: mind && !ki ? f.get('tipus') : '', megjegyzes, datum: f.get('datum') || ma() }
    const { error } = uj ? await sb.from('sajat_tetelek').insert(sor) : await sb.from('sajat_tetelek').update(sor).eq('id', t.id)
    if (hibas(error)) return false
    uzen('Mentve ✓'); ctx.rajzol()
  })
}
