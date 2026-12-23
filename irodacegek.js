// Cégek befizetései (anya privát oldala): melyik cégnek havonta mennyit kell hoznia, és ki nem hozta még be.

const OSSZEGEK = ['konyveles', 'egyeb', 'sikerdij', 'implementalas', 'konvencio']
const MEZOK = [['konyveles', 'Könyvelés'], ['egyeb', 'Egyéb'], ['sikerdij', 'Sikerdíj'], ['implementalas', 'Implementálás']]
const HONAPOK = ['január', 'február', 'március', 'április', 'május', 'június', 'július', 'augusztus', 'szeptember', 'október', 'november', 'december']
const ketjegy = n => String(n).padStart(2, '0')

// összeadás egész baniban, hogy ne legyen kerekítési hiba
export const baniban = sor => OSSZEGEK.reduce((s, k) => s + Math.round((Number(sor?.[k]) || 0) * 100), 0)
const mezobe = n => Number(n) ? String(Number(n)).replace('.', ',') : ''

let honap = null      // a kiválasztott hónap, 'ÉÉÉÉ-HH'
let nyitott = null    // a megnyitott cég id-je (null = lista)
let vazlat = null     // még el nem mentett mezők: { kulcs, ertek: {} }
let kor = 0           // a késve megjövő válaszok eldobásához

const STILUS = `<style>
  .ceg-vissza { min-height: 40px; margin-bottom: 12px; }
  .ceg-lista { padding-block: 4px; }
  .ceg-sor { display: flex; align-items: center; justify-content: space-between; gap: 10px; width: 100%; min-height: 56px; padding: 11px 0; border: 0; border-bottom: 1px solid var(--line); background: none; text-align: left; }
  .ceg-sor:last-child { border-bottom: 0; }
  .ceg-nev { min-width: 0; overflow-wrap: anywhere; font-weight: 600; }
  .ceg-jobb { flex: none; text-align: right; font-weight: 700; }
  .ceg-jel { display: inline-block; font-size: 11px; font-weight: 700; padding: 2px 7px; border-radius: 6px; border: 1.5px solid var(--ink); }
  .ceg-nem { background: var(--ink); color: #fff; }
  .ceg-nincs { border-color: var(--line); color: var(--dim); }
  .ceg-osszesito div { display: flex; justify-content: space-between; gap: 10px; padding: 3px 0; }
  .ceg-osszesito b { font-size: 18px; }
  .ceg-cim { overflow-wrap: anywhere; }
  .ceg-konv { display: flex; justify-content: space-between; gap: 10px; margin: 16px 0 8px; }
  .ceg-ossz { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; margin: 18px 0 12px; font-size: 22px; font-weight: 800; }
  .ceg-tabla { width: 100%; border-collapse: collapse; }
  .ceg-tabla td { border-bottom: 1px solid var(--line); padding: 0; }
  .ceg-tabla tr:last-child td { border-bottom: 0; }
  .ceg-tabla button { width: 100%; min-height: 40px; border: 0; background: none; text-align: left; }
  .ceg-tabla td + td { text-align: right; padding-left: 10px; white-space: nowrap; font-weight: 700; }
  .ceg-tabla .ceg-akt { background: var(--soft2); }
  .ceg-ev { display: flex; align-items: center; justify-content: space-between; margin: 12px 0 6px; }
  .ceg-ev button { min-width: 44px; min-height: 40px; }
  .ceg-honapok { max-height: clamp(120px, calc(100dvh - 370px), 400px); overflow-y: auto; overscroll-behavior: contain; border-block: 1px solid var(--line); }
  .ceg-ho { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 5px 2px; }
  .ceg-ho label { margin: 0; }
  .ceg-ho input { flex: none; width: 140px; padding: 8px 12px; text-align: right; font-weight: 700; }
  .ceg-gyors { display: flex; gap: 8px; margin-top: 10px; }
  .ceg-gyors input { min-width: 0; padding: 9px 12px; }
  .ceg-gyors button { flex: none; }
</style>`

export async function cegekOldal(ctx, vissza) {
  const { sb, esc, penz, honapNev, hibas } = ctx
  const hely = ctx.$('#tartalom'), jel = hely.firstElementChild, enyem = ++kor
  const ma = ctx.ma()
  honap ||= ma.slice(0, 7)

  let q = sb.from('iroda_honapok').select('*')
  q = nyitott === null ? q.eq('honap', honap) : q.eq('ceg_id', nyitott)
  const [c, h] = await Promise.all([sb.from('iroda_cegek').select('id, nev'), q])
  if (enyem !== kor || hely.firstElementChild !== jel) return   // közben máshova koppintott
  if (hibas(c.error) || hibas(h.error)) return

  const ujra = () => cegekOldal(ctx, vissza)
  const ceg = c.data.find(x => x.id === nyitott)
  if (nyitott !== null && !ceg) { nyitott = null; return ujra() }

  const [ev, ho] = ma.split('-').map(Number)
  const valaszthato = Array.from({ length: 25 }, (_, i) => {
    const d = new Date(Date.UTC(ev, ho - 1 + i - 12, 1))
    return d.toISOString().slice(0, 7)
  })
  const valaszto = `<div class="szuro"><select id="ceg-honap" aria-label="Hónap">${valaszthato.map(x => `<option value="${x}" ${x === honap ? 'selected' : ''}>${honapNev(x)}</option>`).join('')}</select></div>`
  const allapot = s => !baniban(s) ? '<span class="ceg-jel ceg-nincs">nincs összeg</span>'
    : s.befizette ? '<span class="ceg-jel">✓ Befizette</span>' : '<span class="ceg-jel ceg-nem">Nem hozta be</span>'
  const kozos = () => {
    hely.querySelector('#ceg-honap').onchange = e => { honap = e.target.value; ujra() }
  }

  // ---------- céglista ----------
  if (!ceg) {
    const sorok = c.data.map(x => {
      const s = h.data.find(r => r.ceg_id === x.id)
      return { ...x, s, bani: baniban(s), tartozik: baniban(s) > 0 && !s.befizette }
    }).sort((a, b) => b.tartozik - a.tartozik || a.nev.localeCompare(b.nev, 'hu'))
    const ossz = sorok.reduce((n, x) => n + x.bani, 0)
    const hianyzik = sorok.reduce((n, x) => n + (x.tartozik ? x.bani : 0), 0)

    hely.innerHTML = `${STILUS}
      <button type="button" class="halvany ceg-vissza">‹ Iroda</button>
      <h2>Cégek befizetései</h2>
      ${valaszto}
      <div class="kartya ceg-osszesito">
        <div><span>Összesen fizetendő</span><b>${penz(ossz / 100)}</b></div>
        <div><span>Befizetve</span><b>${penz((ossz - hianyzik) / 100)}</b></div>
        <div><span>Még hiányzik</span><b>${penz(hianyzik / 100)}</b></div>
      </div>
      <button type="button" class="gomb fo" id="ceg-uj">+ Új cég</button>
      <div class="kartya ceg-lista" style="margin-top:12px">
        ${sorok.length ? sorok.map(x => `
          <button type="button" class="ceg-sor" data-ceg="${esc(x.id)}">
            <span class="ceg-nev">${esc(x.nev)}</span>
            <span class="ceg-jobb">${penz(x.bani / 100)}<br>${allapot(x.s)}</span>
          </button>`).join('') : '<div class="ures">Még nincs cég felvéve</div>'}
      </div>`
    kozos()
    hely.querySelector('.ceg-vissza').onclick = () => { kor++; vazlat = null; vissza() }
    hely.querySelector('#ceg-uj').onclick = () => ujCeg(ctx, ujra)
    hely.querySelectorAll('[data-ceg]').forEach(b => b.onclick = () => {
      nyitott = sorok.find(x => String(x.id) === b.dataset.ceg).id
      ujra()
    })
    return
  }

  // ---------- egy cég ----------
  const sorok = new Map(h.data.map(r => [r.honap, r]))
  const sor = sorok.get(honap)
  const kulcs = `${ceg.id}|${honap}`
  if (vazlat?.kulcs !== kulcs) vazlat = { kulcs, ertek: {} }
  const ertek = (nev, alap) => esc(vazlat.ertek[nev] ?? alap)

  hely.innerHTML = `${STILUS}
    <button type="button" class="halvany ceg-vissza">‹ Cégek</button>
    <h3 class="ceg-cim">${esc(ceg.nev)}</h3>
    ${valaszto}
    <form class="kartya" id="ceg-urlap" novalidate>
      <div>${allapot(sor)}</div>
      <label for="ceg-datum">Dátum</label>
      <input type="date" id="ceg-datum" name="datum" value="${ertek('datum', sor?.datum || ma)}">
      ${MEZOK.map(([k, nev]) => `<label for="ceg-${k}">${nev}</label>
        <input id="ceg-${k}" name="${k}" inputmode="decimal" autocomplete="off" placeholder="0" value="${ertek(k, mezobe(sor?.[k]))}">`).join('')}
      <div class="ceg-konv"><span>Konvenció</span><b>${penz(Number(sor?.konvencio) || 0)}</b></div>
      <button type="button" class="gomb" id="ceg-12">Konvenció – 12 hónap</button>
      <div class="ceg-ossz"><span>Összesen</span><span id="ceg-osszeg"></span></div>
      <button class="gomb fo">Mentés</button>
      <button type="button" class="gomb" id="ceg-fizet">${sor?.befizette ? 'Mégsem fizette be' : 'Befizette'}</button>
    </form>
    <h2>${ev}</h2>
    <div class="kartya">
      <table class="ceg-tabla">${HONAPOK.map((nev, i) => {
        const m = `${ev}-${ketjegy(i + 1)}`, s = sorok.get(m), b = baniban(s)
        return `<tr class="${m === honap ? 'ceg-akt' : ''}">
          <td><button type="button" data-honap="${m}">${nev}</button></td>
          <td>${b ? penz(b / 100) : '–'}</td>
          <td aria-label="${!b ? 'nincs összeg' : s.befizette ? 'befizette' : 'nem hozta be'}">${!b ? '' : s.befizette ? '✓' : '✗'}</td>
        </tr>`
      }).join('')}</table>
    </div>
    <button type="button" class="gomb" id="ceg-torol">Cég törlése</button>`
  kozos()

  const urlap = hely.querySelector('#ceg-urlap')
  const osszegez = () => {
    const s = { konvencio: sor?.konvencio }
    MEZOK.forEach(([k]) => { s[k] = ctx.szam(urlap.elements[k].value) })
    hely.querySelector('#ceg-osszeg').textContent = penz(baniban(s) / 100)
  }
  osszegez()
  urlap.oninput = e => { vazlat.ertek[e.target.name] = e.target.value; osszegez() }

  // a fizetés gomb a beírt összegeket is elmenti
  const ment = async (gomb, extra = {}) => {
    const adat = { ceg_id: ceg.id, honap, datum: urlap.elements.datum.value || null, ...extra }
    for (const [k, nev] of MEZOK) {
      const n = Math.round(ctx.szam(urlap.elements[k].value) * 100) / 100
      if (!(n >= 0 && n < 1e10)) { ctx.uzen(`Rossz összeg: ${nev}`, true); urlap.elements[k].focus(); return }
      adat[k] = n
    }
    gomb.disabled = true
    const { error } = await sb.from('iroda_honapok').upsert(adat, { onConflict: 'ceg_id,honap' })
    if (hibas(error)) { gomb.disabled = false; return }
    vazlat = null
    ctx.uzen('Mentve ✓'); ujra()
  }
  urlap.onsubmit = e => { e.preventDefault(); ment(urlap.querySelector('.fo')) }
  hely.querySelector('#ceg-fizet').onclick = e => ment(e.currentTarget, { befizette: !sor?.befizette })
  hely.querySelector('#ceg-12').onclick = () => konvencioAblak(ctx, ceg, sorok, ujra)
  hely.querySelector('.ceg-vissza').onclick = () => { nyitott = null; vazlat = null; ujra() }
  hely.querySelectorAll('[data-honap]').forEach(b => b.onclick = () => { honap = b.dataset.honap; ujra() })

  const torol = hely.querySelector('#ceg-torol')
  let biztos = null
  torol.onclick = async () => {
    if (!biztos) {
      torol.textContent = 'Biztos törlöd? Koppints újra'
      biztos = setTimeout(() => { biztos = null; torol.textContent = 'Cég törlése' }, 4000)
      return
    }
    clearTimeout(biztos); torol.disabled = true
    const { error } = await sb.from('iroda_cegek').delete().eq('id', ceg.id)
    if (hibas(error)) { torol.disabled = false; return }
    nyitott = null; vazlat = null
    ctx.uzen('Törölve'); ujra()
  }
}

function ujCeg(ctx, ujra) {
  ctx.ablak(`
    <h3>Új cég</h3>
    <label for="ceg-uj-nev">Név</label>
    <input id="ceg-uj-nev" name="nev" autocomplete="off" maxlength="120" autofocus>
    <div class="ablak-gombok"><button type="button" class="gomb" data-megse>Mégse</button><button class="gomb fo" value="ok">Mentés</button></div>
  `, async adat => {
    const nev = adat.get('nev').trim()
    if (!nev) { ctx.uzen('Írd be a cég nevét', true); return false }
    const { error } = await ctx.sb.from('iroda_cegek').insert({ nev })
    if (ctx.hibas(error)) return false
    ctx.uzen('Mentve ✓'); ujra()
  })
}

// előre beírható havi konvenció, évenként 12 mező
function konvencioAblak(ctx, ceg, sorok, ujra) {
  const { sb, $, esc, szam, uzen, hibas } = ctx
  const irt = new Map()   // amit átírtak: 'ÉÉÉÉ-HH' → szöveg
  let ev = Number(honap.slice(0, 4))

  ctx.ablak(`
    <h3 class="ceg-cim" tabindex="-1" autofocus style="outline:none">Konvenció – ${esc(ceg.nev)}</h3>
    <div class="ceg-gyors"><input id="ceg-gyors" inputmode="decimal" autocomplete="off" placeholder="Összeg" aria-label="Összeg mind a 12 hónapra"><button type="button" class="halvany" id="ceg-mind">Mind a 12 hónapra</button></div>
    <div class="ceg-ev">
      <button type="button" class="halvany" data-lep="-1" aria-label="Előző év">◀</button>
      <b aria-live="polite"></b>
      <button type="button" class="halvany" data-lep="1" aria-label="Következő év">▶</button>
    </div>
    <div class="ceg-honapok"></div>
    <div class="ablak-gombok"><button type="button" class="gomb" data-megse>Mégse</button><button class="gomb fo" value="ok">Mentés</button></div>
  `, async () => {
    if ($('#ceg-gyors').value.trim()) { uzen('Előbb koppints a „Mind a 12 hónapra” gombra, vagy töröld ki az összeget', true); return false }
    const ment = []
    for (const [h, szoveg] of irt) {
      const n = Math.round(szam(szoveg) * 100) / 100
      if (!(n >= 0 && n < 1e10)) { uzen(`Rossz összeg: ${ctx.honapNev(h)}`, true); return false }
      if (n !== (Number(sorok.get(h)?.konvencio) || 0)) ment.push({ ceg_id: ceg.id, honap: h, konvencio: n })
    }
    if (ment.length) {
      const { error } = await sb.from('iroda_honapok').upsert(ment, { onConflict: 'ceg_id,honap' })
      if (hibas(error)) return false
      uzen('Mentve ✓'); ujra()
    }
  })

  const f = $('#ablak-tartalom'), lista = f.querySelector('.ceg-honapok')
  const rajzolEv = () => {
    f.querySelector('.ceg-ev b').textContent = ev
    lista.innerHTML = HONAPOK.map((nev, i) => {
      const h = `${ev}-${ketjegy(i + 1)}`
      return `<div class="ceg-ho"><label for="ceg-k-${h}">${nev}</label>
        <input id="ceg-k-${h}" data-ho="${h}" inputmode="decimal" autocomplete="off" placeholder="0" value="${esc(irt.get(h) ?? mezobe(sorok.get(h)?.konvencio))}"></div>`
    }).join('')
  }
  rajzolEv()
  lista.addEventListener('input', e => irt.set(e.target.dataset.ho, e.target.value))
  f.querySelectorAll('[data-lep]').forEach(b => b.addEventListener('click', () => { ev += Number(b.dataset.lep); rajzolEv() }))
  f.querySelector('#ceg-mind').addEventListener('click', () => {
    const mezo = $('#ceg-gyors'), szoveg = mezo.value.trim()
    if (!(szam(szoveg) >= 0) || !szoveg) { uzen('Adj meg egy összeget', true); mezo.focus(); return }
    HONAPOK.forEach((_, i) => irt.set(`${ev}-${ketjegy(i + 1)}`, szoveg))
    mezo.value = ''
    rajzolEv()
  })
}
