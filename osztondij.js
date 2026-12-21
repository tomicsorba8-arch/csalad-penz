// Ösztöndíj: havonta egy sor (sajat_osztondij). A naptári napján magától beleszámít, akkor semmit nem kell beírni.

const HONAPOK = ['január', 'február', 'március', 'április', 'május', 'június', 'július', 'augusztus', 'szeptember', 'október', 'november', 'december']
const ketjegy = n => String(n).padStart(2, '0')

// ami már megjött (datum <= ma), a legújabb elöl
export const esedekes = (sorok, ma) => (sorok || []).filter(s => s.datum <= ma).sort((a, b) => b.datum.localeCompare(a.datum))

// a legközelebbi, ami még ezután jön
export const kovetkezo = (sorok, ma) => (sorok || []).filter(s => s.datum > ma).sort((a, b) => a.datum.localeCompare(b.datum))[0] || null

// '2027-02', 31 → '2027-02-28'
export function datumHonapban(honap, nap) {
  const [ev, ho] = honap.split('-').map(Number)
  const utolso = new Date(Date.UTC(ev, ho, 0)).getUTCDate()
  const n = Number(nap)
  return `${honap}-${ketjegy(Number.isInteger(n) && n >= 1 ? Math.min(n, utolso) : 1)}`
}

// a beállított nap a meglévő sorokból (a legnagyobb, mert a rövid hónapokban korábbra kerül)
function napSorokbol(sorok, ma) {
  const jovo = sorok.filter(s => s.datum > ma)
  const minta = jovo.length ? jovo : esedekes(sorok, ma).slice(0, 2)
  return Math.max(...minta.map(s => Number(s.datum.slice(8, 10))), 0) || 1
}

export function osztondijAblak(ctx, sorok) {
  const { sb, $, esc, szam, uzen, hibas, ablak, rajzol, honapNev } = ctx
  const ma = ctx.ma()
  const regi = new Map((sorok || []).map(s => [s.honap, { datum: s.datum, osszeg: Number(s.osszeg) }]))   // ami az adatbázisban van
  const vazlat = new Map([...regi].map(([h, s]) => [h, String(s.osszeg).replace('.', ',')]))               // amit a mezőkbe írtak (minden év)
  const alapNap = napSorokbol(sorok || [], ma)
  let ev = Number(ma.slice(0, 4))

  const honapSorok = () => HONAPOK.map((nev, i) => {
    const h = `${ev}-${ketjegy(i + 1)}`
    return `<div class="oszt-ho">
      <label for="oszt-${h}">${nev}${regi.get(h)?.datum <= ma ? ' <span class="cimke">· megjött</span>' : ''}</label>
      <input id="oszt-${h}" data-honap="${h}" inputmode="decimal" autocomplete="off" placeholder="–" aria-label="${esc(honapNev(h))}, összeg" value="${esc(vazlat.get(h) ?? '')}">
    </div>`
  }).join('')

  const mentes = async () => {
    const f = $('#ablak-tartalom')
    const hiba = (szoveg, mezo) => { uzen(szoveg, true); mezo?.focus(); return false }

    const napMezo = f.querySelector('#oszt-nap'), nap = Number(napMezo.value.trim())
    if (!Number.isInteger(nap) || nap < 1 || nap > 31) return hiba('A nap 1 és 31 között legyen', napMezo)
    const gyors = f.querySelector('#oszt-gyors')
    if (gyors.value.trim()) return hiba('Előbb koppints a „Mind a 12 hónapra” gombra, vagy töröld ki az összeget mellőle', gyors)

    const ment = [], torol = []
    for (const [h, szoveg] of [...vazlat].sort(([a], [b]) => a.localeCompare(b))) {
      const volt = regi.get(h)
      if (!szoveg.trim()) { if (volt) torol.push(h); continue }
      const osszeg = Math.round(szam(szoveg) * 100) / 100
      if (!(osszeg > 0 && osszeg < 1e10)) {
        if (!h.startsWith(ev + '-')) evre(Number(h.slice(0, 4)))
        return hiba(`Rossz összeg: ${honapNev(h)}`, f.querySelector(`[data-honap="${h}"]`))
      }
      // ami már megjött, annak a napja marad; a többi csak akkor mozdul, ha a napot átírták
      const datum = volt && (volt.datum <= ma || nap === alapNap) ? volt.datum : datumHonapban(h, nap)
      if (!volt || volt.osszeg !== osszeg || volt.datum !== datum) ment.push({ honap: h, datum, osszeg })
    }

    // a sikeres lépést a "regi" is megjegyzi, így hiba után az újrapróbálás csak a maradékot küldi
    if (ment.length) {
      const { error } = await sb.from('sajat_osztondij').upsert(ment, { onConflict: 'tulaj,honap' })
      if (hibas(error)) return false
      ment.forEach(s => regi.set(s.honap, { datum: s.datum, osszeg: s.osszeg }))
    }
    for (const h of torol) {
      const { error } = await sb.from('sajat_osztondij').delete().eq('honap', h)
      if (hibas(error)) return false
      regi.delete(h)
    }
    uzen('Mentve ✓'); rajzol()
  }

  ablak(`
    <style>
      .oszt-ev { display: flex; align-items: center; justify-content: space-between; margin: 14px 0 6px; }
      .oszt-ev button { min-width: 44px; min-height: 40px; }
      .oszt-ev b { font-size: 17px; }
      .oszt-honapok { position: relative; max-height: clamp(120px, calc(100dvh - 440px), 400px); overflow-y: auto; overscroll-behavior: contain; border-block: 1px solid var(--line); }
      .oszt-ho { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 5px 2px; }
      .oszt-ho label { margin: 0; font-size: 15px; font-weight: 600; text-transform: none; letter-spacing: 0; color: var(--ink); }
      .oszt-ho .cimke { font-weight: 400; }
      .oszt-ho input { flex: none; width: 128px; padding: 8px 12px; text-align: right; font-weight: 700; }
      .oszt-par { display: flex; align-items: center; gap: 10px; margin-top: 10px; }
      .oszt-par label { margin: 0; flex: 1; }
      .oszt-par input { padding: 9px 12px; min-width: 0; }
      .oszt-par #oszt-nap { flex: none; width: 72px; text-align: center; font-weight: 700; }
      .oszt-par button { flex: none; min-height: 44px; }
    </style>
    <h3 tabindex="-1" autofocus style="outline:none">Ösztöndíj</h3>
    <div class="cimke">Írd be, melyik hónapban mennyi jön. A napján magától hozzáadódik. Üres hónap = akkor nem jön.</div>
    <div class="oszt-par"><label for="oszt-nap">Hányadikán jön?</label><input id="oszt-nap" inputmode="numeric" autocomplete="off" maxlength="2" value="${alapNap}"></div>
    <div class="oszt-par"><input id="oszt-gyors" inputmode="decimal" autocomplete="off" placeholder="Összeg" aria-label="Összeg mind a 12 hónapra"><button type="button" class="halvany" id="oszt-mind">Mind a 12 hónapra</button></div>
    <div class="oszt-ev">
      <button type="button" class="halvany" data-lep="-1" aria-label="Előző év">◀</button>
      <b aria-live="polite"></b>
      <button type="button" class="halvany" data-lep="1" aria-label="Következő év">▶</button>
    </div>
    <div class="oszt-honapok"></div>
    <div class="ablak-gombok" style="margin-top:14px">
      <button type="button" class="gomb" data-megse>Mégse</button>
      <button class="gomb fo" value="ok">Mentés</button>
    </div>
  `, mentes)

  const f = $('#ablak-tartalom'), lista = f.querySelector('.oszt-honapok')
  function evre(uj) {
    ev = uj
    f.querySelector('.oszt-ev b').textContent = ev
    lista.innerHTML = honapSorok()
    lista.scrollTop = 0
  }
  evre(ev)
  lista.scrollTop = lista.querySelector(`[data-honap="${ma.slice(0, 7)}"]`).parentElement.offsetTop   // az aktuális hónap látsszon

  lista.addEventListener('input', e => vazlat.set(e.target.dataset.honap, e.target.value))
  f.querySelectorAll('[data-lep]').forEach(b => b.addEventListener('click', () => evre(ev + Number(b.dataset.lep))))
  f.querySelector('#oszt-mind').addEventListener('click', () => {
    const mezo = f.querySelector('#oszt-gyors'), szoveg = mezo.value.trim()
    if (!(szam(szoveg) > 0)) { uzen('Adj meg egy összeget', true); mezo.focus(); return }
    HONAPOK.forEach((_, i) => vazlat.set(`${ev}-${ketjegy(i + 1)}`, szoveg))
    mezo.value = ''
    evre(ev)
  })
}
