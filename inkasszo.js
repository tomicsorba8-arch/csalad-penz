// Inkaszolt jegyek: napi Be / Ki táblázat (Jukán vagy Vígh), a végösszeg megy a busz-bevételbe.
// A vázlat a böngészőben (localStorage) marad, amíg el nem mentik vagy el nem vetik.

const NEVEK = ['Jukán', 'Vígh']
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
.ink-ossz { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; padding: 14px 6px 2px; }
.ink-ossz b { font-size: 24px; font-weight: 800; letter-spacing: -.8px; }
.ink-kartya .ink-gombok { margin: 12px 6px 0; }
.ink-mutat { margin-top: 0; font-size: 13px; }
.ink-mutat th, .ink-mutat td { text-align: right; padding: 8px 2px; white-space: nowrap; }
.ink-mutat th:first-child, .ink-mutat td:first-child { text-align: left; width: 72px; }
.ink-mutat tfoot td { font-weight: 800; border-bottom: 0; border-top: 1px solid var(--ink); }
</style>`

// --- számolás (egész baniban, hogy ne legyen tizedes-hiba) ---
const bani = n => Math.round((Number(n) || 0) * 100)
const szamSzoveg = b => new Intl.NumberFormat('hu-HU', { maximumFractionDigits: 2 }).format(b / 100)
const kitoltott = s => String(s.be ?? '').trim() !== '' || String(s.ki ?? '').trim() !== ''

function kovetkezoNap(datum) {
  const d = new Date(datum + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

function rovidDatum(datum) {
  const d = new Date(datum + 'T12:00:00')
  return Number.isNaN(d.getTime()) ? 'dátum?' : d.toLocaleDateString('hu-HU', { month: 'short', day: 'numeric' })
}

const ertek = (szam, v) => String(v ?? '').trim() === '' ? 0 : szam(v)
const sorNapi = (szam, s) => bani(ertek(szam, s.be)) - bani(ertek(szam, s.ki))   // hibás beírás 0-nak számít
const osszBani = (szam, sorok) => sorok.filter(kitoltott).reduce((o, s) => o + sorNapi(szam, s), 0)

// vázlat (szövegek) -> menthető sor, vagy { hiba }
export function inkasszoOsszeallit(nev, sorok, szam) {
  const kesz = sorok.filter(kitoltott)
  if (!kesz.length) return { hiba: 'Írj be legalább egy sort' }
  const ki = []
  for (const s of kesz) {
    if (!s.datum) return { hiba: 'Minden kitöltött sorhoz kell dátum' }
    const be = ertek(szam, s.be), kiadas = ertek(szam, s.ki)
    if (!Number.isFinite(be) || !Number.isFinite(kiadas)) return { hiba: `Hibás szám (${rovidDatum(s.datum)})` }
    if (be < 0 || kiadas < 0) return { hiba: `Nem lehet negatív szám (${rovidDatum(s.datum)})` }
    ki.push({ datum: s.datum, be: bani(be) / 100, ki: bani(kiadas) / 100 })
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
  const a = { nev: NEVEK.includes(v?.nev) ? v.nev : null, sorok: Array.isArray(v?.sorok) ? v.sorok.filter(s => s && typeof s === 'object') : [] }
  if (!a.sorok.some(kitoltott)) a.sorok = []
  if (!a.sorok.length) a.sorok.push({ datum: ma(), be: '', ki: '' })
  potol(a.sorok, ma)
  return a
}
function potol(sorok, ma) {
  const u = sorok.at(-1)
  if (!kitoltott(u)) return false
  sorok.push({ datum: kovetkezoNap(u.datum || ma()), be: '', ki: '' })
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
  const sorHtml = (s, i) => `<tr data-i="${i}">
    <td class="ink-d"><div class="ink-datum"><span>${esc(rovidDatum(s.datum))}</span><input type="date" data-m="datum" value="${esc(s.datum)}" aria-label="Dátum"></div></td>
    <td><input data-m="be" inputmode="decimal" autocomplete="off" value="${esc(s.be)}" aria-label="Be"></td>
    <td><input data-m="ki" inputmode="decimal" autocomplete="off" value="${esc(s.ki)}" aria-label="Ki"></td>
    <td class="ink-n">${esc(napiSzoveg(s))}</td>
  </tr>`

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

  const beir = e => {
    const m = e.target.dataset.m; if (!m) return
    const tr = e.target.closest('tr'), i = Number(tr.dataset.i), s = a.sorok[i]
    if (s[m] === e.target.value) return
    s[m] = e.target.value
    if (m === 'datum') {
      tr.querySelector('.ink-datum span').textContent = rovidDatum(s.datum)
      // a még üres utolsó sor dátuma követi az előtte lévőt
      const kov = a.sorok[i + 1]
      if (kov && i + 2 === a.sorok.length && !kitoltott(kov) && s.datum) {
        kov.datum = kovetkezoNap(s.datum)
        const r = tbody.rows[i + 1]
        r.querySelector('[data-m=datum]').value = kov.datum
        r.querySelector('.ink-datum span').textContent = rovidDatum(kov.datum)
      }
    }
    tr.querySelector('.ink-n').textContent = napiSzoveg(s)
    if (potol(a.sorok, ma)) tbody.insertAdjacentHTML('beforeend', sorHtml(a.sorok.at(-1), a.sorok.length - 1))
    osszFrissit()
    ment(a)
  }
  tbody.oninput = beir
  tbody.onchange = beir
  // asztali böngészőben a láthatatlan dátummező kattintásra nem nyitja meg magától a naptárt
  tbody.onclick = e => { if (e.target.dataset.m === 'datum') try { e.target.showPicker() } catch { } }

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

  ablak(`${STILUS}
    <h3>Inkaszolt jegyek${nev ? ' · ' + esc(nev) : ''}</h3>
    ${sorok.length ? `<table class="ink-tabla ink-mutat">
      <thead><tr><th>Dátum</th><th>Be</th><th>Ki</th><th>Napi</th></tr></thead>
      <tbody>${sorok.map(s => `<tr>
        <td>${esc(rovidDatum(s.datum))}</td><td>${esc(szamSzoveg(bani(s.be)))}</td><td>${esc(szamSzoveg(bani(s.ki)))}</td>
        <td><b>${esc(szamSzoveg(bani(s.be) - bani(s.ki)))}</b></td></tr>`).join('')}</tbody>
      <tfoot><tr><td>Összesen</td><td>${esc(szamSzoveg(be))}</td><td>${esc(szamSzoveg(ki))}</td><td>${esc(szamSzoveg(be - ki))}</td></tr></tfoot>
    </table>` : `<p class="cimke">Ehhez a beíráshoz nincs táblázat. Összeg: <b>${esc(penz(t.osszeg))}</b></p>`}
    <div class="ablak-gombok">${torol ? '<button type="button" class="gomb ki" data-torles>Törlés</button>' : ''}<button class="gomb fo" value="ok">Bezárás</button></div>`, (_, gomb) => (gomb === 'torol' ? torol() : undefined))
}
