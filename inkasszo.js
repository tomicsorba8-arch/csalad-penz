// Inkaszolt jegyek: napi Be / Ki táblázat (Jukán vagy Vígh), a végösszeg megy a busz-bevételbe.
// A vázlat a böngészőben (localStorage) marad, amíg el nem mentik vagy el nem vetik.

const NEVEK = ['Jukán', 'Vígh']
// a "Ki" (elköltött pénz) kategóriái: mező a mentett sorban + felirat
const KATEGORIAK = [['uzemanyag', 'Üzemanyag'], ['ceges', 'Egyéb céges'], ['csaladi', 'Családi']]
const KULCS = 'inkasszo-vazlat'

let memoria = null        // tartalék, ha a localStorage nem elérhető
let mentesFolyik = false  // dupla beküldés ellen (újrarajzolás közben is)
let utolso = null         // a legutóbb kirajzolt kártya

const STILUS = `<style>
.ink-kartya { padding: 18px 10px; }
.ink-kartya h3, .ink-kartya .ink-fej { margin-left: 6px; margin-right: 6px; }
.ink-kartya label { margin-top: 8px; }
.ink-tabla { width: 100%; border-collapse: collapse; table-layout: fixed; margin-top: 14px; }
.ink-tabla th { font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: .8px; color: var(--dim); text-align: center; padding: 0 2px 7px; border-bottom: 1px solid var(--ink); }
.ink-tabla td { padding: 4px 2px; border-bottom: 1px solid var(--line); text-align: center; vertical-align: middle; }
.ink-tabla .ink-d { width: 70px; }
.ink-tabla .ink-n { width: 76px; text-align: right; font-weight: 700; font-size: 13.5px; white-space: nowrap; overflow: hidden; }
.ink-tabla input { padding: 9px 4px; text-align: center; border-radius: 9px; }
.ink-datum { position: relative; background: var(--soft); border: 1.5px solid transparent; border-radius: 9px; padding: 9px 0; font-size: 13px; font-weight: 600; white-space: nowrap; line-height: 24px; }
.ink-datum:focus-within { background: #fff; border-color: var(--ink); }
.ink-tabla .ink-datum input { position: absolute; inset: 0; width: 100%; height: 100%; min-width: 0; opacity: 0; padding: 0; -webkit-appearance: none; }
.ink-kib { display: block; width: 100%; background: var(--soft); border: 1.5px solid transparent; border-radius: 9px; padding: 9px 2px; font-size: 16px; line-height: 24px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ink-kib.ures-ki { color: var(--dim); font-weight: 600; padding: 9px 2px; }
.ink-kib[aria-expanded=true], .ink-kib:focus-visible { background: #fff; border-color: var(--ink); outline: none; }
.ink-tabla tr.nyitva td { border-bottom: 0; }
.ink-tabla .ink-reszlet td { padding: 2px 2px 10px; }
.ink-kartya .ink-kat { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin: 6px 0 0; padding-left: 6px; font-size: 14px; font-weight: 600; text-transform: none; letter-spacing: 0; color: var(--ink); }
.ink-tabla .ink-kat input { width: 130px; flex: none; text-align: right; padding: 9px 12px; }
.ink-ossz { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; padding: 14px 6px 2px; }
.ink-ossz b { font-size: 24px; font-weight: 800; letter-spacing: -.8px; }
.ink-kartya .ink-gombok { margin: 12px 6px 0; }
.ink-mutat { margin-top: 0; font-size: 13px; }
.ink-mutat th, .ink-mutat td { text-align: right; padding: 8px 2px; white-space: nowrap; }
.ink-mutat th:first-child, .ink-mutat td:first-child { text-align: left; width: 72px; }
.ink-mutat tr.van-bontas td { border-bottom: 0; padding-bottom: 2px; }
.ink-mutat .ink-bontas td { white-space: normal; padding-top: 0; font-size: 12px; color: var(--dim); }
.ink-katossz { margin: 14px 2px 0; font-size: 13px; }
.ink-katossz div { display: flex; justify-content: space-between; gap: 10px; padding: 4px 0; }
.ink-mutat tfoot td { font-weight: 800; border-bottom: 0; border-top: 1px solid var(--ink); }
</style>`

// --- számolás (egész baniban, hogy ne legyen tizedes-hiba) ---
const bani = n => Math.round((Number(n) || 0) * 100)
const szamSzoveg = b => new Intl.NumberFormat('hu-HU', { maximumFractionDigits: 2 }).format(b / 100)
const kitoltve = v => String(v ?? '').trim() !== ''
const kiKitoltott = s => KATEGORIAK.some(([m]) => kitoltve(s[m]))
const kitoltott = s => kitoltve(s.be) || kiKitoltott(s)

// a régi vázlatban csak egy "ki" összeg volt: az "Egyéb céges" lesz belőle
function ujSor(s) {
  const regi = !KATEGORIAK.some(([m]) => m in s)
  return { datum: s.datum ?? '', be: s.be ?? '', uzemanyag: s.uzemanyag ?? '', ceges: (regi ? s.ki : s.ceges) ?? '', csaladi: s.csaladi ?? '' }
}

function kovetkezoNap(datum) {
  const d = new Date(datum + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

function rovidDatum(datum) {
  const d = new Date(datum + 'T12:00:00')
  return Number.isNaN(d.getTime()) ? 'dátum?' : d.toLocaleDateString('hu-HU', { month: 'short', day: 'numeric' })
}

const ertek = (szam, v) => kitoltve(v) ? szam(v) : 0
const sorKi = (szam, s) => KATEGORIAK.reduce((o, [m]) => o + bani(ertek(szam, s[m])), 0)
const sorNapi = (szam, s) => bani(ertek(szam, s.be)) - sorKi(szam, s)   // hibás beírás 0-nak számít
const osszBani = (szam, sorok) => sorok.filter(kitoltott).reduce((o, s) => o + sorNapi(szam, s), 0)

// vázlat (szövegek) -> menthető sor, vagy { hiba }
export function inkasszoOsszeallit(nev, sorok, szam) {
  const kesz = sorok.map(ujSor).filter(kitoltott)
  if (!kesz.length) return { hiba: 'Írj be legalább egy sort' }
  const ki = []
  for (const s of kesz) {
    if (!s.datum) return { hiba: 'Minden kitöltött sorhoz kell dátum' }
    const mentendo = { datum: s.datum, be: 0, ki: sorKi(szam, s) / 100 }
    for (const [m, felirat] of [['be', 'Be'], ...KATEGORIAK]) {
      const n = ertek(szam, s[m])
      if (!Number.isFinite(n)) return { hiba: `Hibás szám: ${felirat} (${rovidDatum(s.datum)})` }
      if (n < 0) return { hiba: `Nem lehet negatív: ${felirat} (${rovidDatum(s.datum)})` }
      mentendo[m] = bani(n) / 100
    }
    ki.push(mentendo)
  }
  const ossz = ki.reduce((o, s) => o + bani(s.be) - bani(s.ki), 0)
  if (ossz < 0) return { hiba: 'Az összesen nem lehet negatív' }
  const datum = ki.map(s => s.datum).sort().at(-1)
  return { sor: { osszeg: ossz / 100, datum, busz: nev, megjegyzes: '', tipus: 'inkasszo', inkasszo: { ki: nev, sorok: ki } } }
}

// --- vázlat ---
function betolt(ma) {
  let v = memoria
  try { v = JSON.parse(localStorage.getItem(KULCS)) || memoria } catch { }
  const a = { nev: NEVEK.includes(v?.nev) ? v.nev : null, sorok: Array.isArray(v?.sorok) ? v.sorok.filter(s => s && typeof s === 'object').map(ujSor) : [] }
  if (!a.sorok.some(kitoltott)) a.sorok = []
  if (!a.sorok.length) a.sorok.push(ujSor({ datum: ma() }))
  potol(a.sorok, ma)
  return a
}
function potol(sorok, ma) {
  const u = sorok.at(-1)
  if (!kitoltott(u)) return false
  sorok.push(ujSor({ datum: kovetkezoNap(u.datum || ma()) }))
  return true
}
function ment(a) {
  memoria = a
  try { localStorage.setItem(KULCS, JSON.stringify(a)) } catch { }
}
function eldob() {
  memoria = null
  try { localStorage.removeItem(KULCS) } catch { }
}

export function inkasszoKartya(ctx, hely, mentes) {
  if (!hely) return
  const { esc, penz, ma, szam, uzen } = ctx
  utolso = { ctx, hely, mentes }
  const a = betolt(ma)

  const napiSzoveg = s => kitoltott(s) ? szamSzoveg(sorNapi(szam, s)) : ''
  const kiSzoveg = s => kiKitoltott(s) ? szamSzoveg(sorKi(szam, s)) : '+'
  const sorHtml = (s, i) => `<tr class="ink-sor" data-i="${i}">
    <td class="ink-d"><div class="ink-datum"><span>${esc(rovidDatum(s.datum))}</span><input type="date" data-m="datum" value="${esc(s.datum)}" aria-label="Dátum"></div></td>
    <td><input data-m="be" inputmode="decimal" autocomplete="off" value="${esc(s.be)}" aria-label="Be"></td>
    <td><button type="button" class="ink-kib${kiKitoltott(s) ? '' : ' ures-ki'}" aria-expanded="false" aria-label="Ki: ${esc(kiSzoveg(s))}">${esc(kiSzoveg(s))}</button></td>
    <td class="ink-n">${esc(napiSzoveg(s))}</td>
  </tr>`
  const reszletHtml = (s, i) => `<tr class="ink-reszlet" data-i="${i}"><td colspan="4">${KATEGORIAK.map(([m, felirat]) =>
    `<label class="ink-kat"><span>${felirat}</span><input data-m="${m}" inputmode="decimal" autocomplete="off" placeholder="0" value="${esc(s[m])}"></label>`).join('')}</td></tr>`

  hely.innerHTML = `${STILUS}
    <div class="kartya ink-kartya">
      <h3>Inkaszolt jegyek</h3>
      <div class="ink-fej">
        <label>Ki?</label>
        <div class="valaszto">${NEVEK.map(n => `<button type="button" data-nev="${n}" class="${n === a.nev ? 'aktiv' : ''}">${n}</button>`).join('')}</div>
      </div>
      <div class="ink-test" ${a.nev ? '' : 'hidden'}>
        <table class="ink-tabla">
          <thead><tr><th class="ink-d">Dátum</th><th>Be</th><th>Ki</th><th class="ink-n">Napi</th></tr></thead>
          <tbody>${a.sorok.map(sorHtml).join('')}</tbody>
        </table>
        <div class="ink-ossz"><span class="cimke">Összesen</span><b></b></div>
        <div class="gombsor ink-gombok">
          <button type="button" class="gomb ink-megse">Mégse</button>
          <button type="button" class="gomb fo ink-ment" ${mentesFolyik ? 'disabled' : ''}>Mentés</button>
        </div>
      </div>
    </div>`

  const q = s => hely.querySelector(s)
  const tbody = q('tbody')
  const osszFrissit = () => (q('.ink-ossz b').textContent = penz(osszBani(szam, a.sorok) / 100))
  osszFrissit()

  q('.valaszto').onclick = e => {
    const b = e.target.closest('button'); if (!b) return
    a.nev = b.dataset.nev
    hely.querySelectorAll('.valaszto button').forEach(x => x.classList.toggle('aktiv', x === b))
    q('.ink-test').hidden = false
    ment(a)
  }

  const foSor = i => tbody.querySelector(`.ink-sor[data-i="${i}"]`)

  // a "Ki" gomb a sor alatt nyitja a három kategóriát; egyszerre csak egy sor lehet nyitva
  const kiNyit = gomb => {
    const nyitva = gomb.getAttribute('aria-expanded') === 'true', tr = gomb.closest('tr'), i = Number(tr.dataset.i)
    tbody.querySelector('.ink-reszlet')?.remove()
    tbody.querySelector('.nyitva')?.classList.remove('nyitva')
    tbody.querySelector('.ink-kib[aria-expanded=true]')?.setAttribute('aria-expanded', 'false')
    if (nyitva) return
    gomb.setAttribute('aria-expanded', 'true')
    tr.classList.add('nyitva')
    tr.insertAdjacentHTML('afterend', reszletHtml(a.sorok[i], i))
    tr.nextElementSibling.querySelector('input').focus()
  }

  const beir = e => {
    const m = e.target.dataset.m; if (!m) return
    const i = Number(e.target.closest('tr').dataset.i), tr = foSor(i), s = a.sorok[i]
    if (s[m] === e.target.value) return
    s[m] = e.target.value
    if (m === 'datum') {
      tr.querySelector('.ink-datum span').textContent = rovidDatum(s.datum)
      // a még üres utolsó sor dátuma követi az előtte lévőt
      const kov = a.sorok[i + 1]
      if (kov && i + 2 === a.sorok.length && !kitoltott(kov) && s.datum) {
        kov.datum = kovetkezoNap(s.datum)
        const r = foSor(i + 1)
        r.querySelector('[data-m=datum]').value = kov.datum
        r.querySelector('.ink-datum span').textContent = rovidDatum(kov.datum)
      }
    }
    tr.querySelector('.ink-n').textContent = napiSzoveg(s)
    const kib = tr.querySelector('.ink-kib')
    kib.textContent = kiSzoveg(s)
    kib.setAttribute('aria-label', 'Ki: ' + kiSzoveg(s))
    kib.classList.toggle('ures-ki', !kiKitoltott(s))
    if (potol(a.sorok, ma)) tbody.insertAdjacentHTML('beforeend', sorHtml(a.sorok.at(-1), a.sorok.length - 1))
    osszFrissit()
    ment(a)
  }
  tbody.oninput = beir
  tbody.onchange = beir
  tbody.onclick = e => {
    const kib = e.target.closest('.ink-kib')
    if (kib) return kiNyit(kib)
    // asztali böngészőben a láthatatlan dátummező kattintásra nem nyitja meg magától a naptárt
    if (e.target.dataset.m === 'datum') try { e.target.showPicker() } catch { }
  }

  const megse = q('.ink-megse')
  let biztosIdo = null
  megse.onclick = () => {
    if (mentesFolyik) return
    if (a.sorok.some(kitoltott) && !biztosIdo) {
      megse.textContent = 'Biztos? Koppints újra'
      biztosIdo = setTimeout(() => { biztosIdo = null; megse.textContent = 'Mégse' }, 3000)
      return
    }
    clearTimeout(biztosIdo)
    eldob()
    inkasszoKartya(ctx, hely, mentes)
  }

  const gomb = q('.ink-ment')
  gomb.onclick = async () => {
    if (mentesFolyik) return
    const { sor, hiba } = inkasszoOsszeallit(a.nev, a.sorok, szam)
    if (hiba) return uzen(hiba, true)
    mentesFolyik = true
    gomb.disabled = megse.disabled = true
    let siker = false
    try { siker = (await mentes(sor)) === true }
    catch (e) { console.error(e); uzen('Nem sikerült menteni, próbáld újra', true) }
    finally {
      mentesFolyik = false
      if (siker) eldob()
      // ha közben az oldal újrarajzolta a kártyát, azt frissítjük
      if (siker || utolso.hely !== hely) inkasszoKartya(utolso.ctx, utolso.hely, utolso.mentes)
      else gomb.disabled = megse.disabled = false
    }
  }
}

export function inkasszoMutat(ctx, t, torol) {
  if (!t) return
  const { esc, penz, ablak } = ctx
  let ink = t.inkasszo
  if (typeof ink === 'string') try { ink = JSON.parse(ink) } catch { ink = null }
  const sorok = Array.isArray(ink?.sorok) ? ink.sorok.filter(s => s && typeof s === 'object') : []
  const nev = ink?.ki || t.busz || ''
  const ossz = m => sorok.reduce((o, s) => o + bani(s[m]), 0)
  const be = ossz('be'), ki = ossz('ki')
  // a régi lapokon nincs kategória, ott ezek üresek maradnak
  const bontas = s => KATEGORIAK.filter(([m]) => bani(s[m])).map(([m, felirat]) => `${felirat} ${szamSzoveg(bani(s[m]))}`).join(' · ')
  const katOssz = KATEGORIAK.map(([m, felirat]) => [felirat, ossz(m)]).filter(([, b]) => b)

  ablak(`${STILUS}
    <h3>Inkaszolt jegyek${nev ? ' · ' + esc(nev) : ''}</h3>
    ${sorok.length ? `<table class="ink-tabla ink-mutat">
      <thead><tr><th>Dátum</th><th>Be</th><th>Ki</th><th>Napi</th></tr></thead>
      <tbody>${sorok.map(s => `<tr${bontas(s) ? ' class="van-bontas"' : ''}>
        <td>${esc(rovidDatum(s.datum))}</td><td>${esc(szamSzoveg(bani(s.be)))}</td><td>${esc(szamSzoveg(bani(s.ki)))}</td>
        <td><b>${esc(szamSzoveg(bani(s.be) - bani(s.ki)))}</b></td></tr>${bontas(s) ? `<tr class="ink-bontas"><td colspan="4">${esc(bontas(s))}</td></tr>` : ''}`).join('')}</tbody>
      <tfoot><tr><td>Összesen</td><td>${esc(szamSzoveg(be))}</td><td>${esc(szamSzoveg(ki))}</td><td>${esc(szamSzoveg(be - ki))}</td></tr></tfoot>
    </table>${katOssz.length ? `<div class="ink-katossz">${katOssz.map(([felirat, b]) => `<div><span>${felirat}</span><b>${esc(szamSzoveg(b))}</b></div>`).join('')}</div>` : ''}` : `<p class="cimke">Ehhez a beíráshoz nincs táblázat. Összeg: <b>${esc(penz(t.osszeg))}</b></p>`}
    <div class="ablak-gombok">${torol ? '<button type="button" class="gomb ki" data-torles>Törlés</button>' : ''}<button class="gomb fo" value="ok">Bezárás</button></div>`, (_, gomb) => (gomb === 'torol' ? torol() : undefined))
}
