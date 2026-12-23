// Családi pénzkövető – v1
// Egy app, két szerep: 'csalad' (mindent lát) és 'sofor' (csak a saját napi busz-bevételét írja és látja).
// Adat: Supabase (Postgres + belépés). A publikus kulcs nyugodtan lehet itt, a táblákat RLS védi.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { csvBeolvas } from './csv.js'
import { sajatOldal } from './sajat.js?v=9'
import { inkasszoKartya, inkasszoMutat } from './inkasszo.js?v=3'
import { cegekOldal } from './irodacegek.js?v=1'

const sb = createClient('https://grvpdudomkdqbsourhfs.supabase.co', 'sb_publishable_pnW4EQBYLqQn9OysVCPllQ_zMxNPGhn')

const KATEGORIAK = ['élelmiszer', 'üzemanyag', 'rezsi', 'háztartás', 'javítás / szerviz', 'fizetés', 'cég bevétel', 'iroda bevétel',
  'busz bevétel', 'egészség', 'ruha', 'iskola', 'szórakozás', 'egyéb']
const CEGEK = { csalad: 'Család', sajat_ceg: 'Iroda', busz: 'Busz cég' }
const FORRASOK = { fiok: 'Fiók (készpénz)', kartya: 'Kártya', bank: 'Bank' }
const IMPORT_NAPOK = 14
const SZEMELYEK = ['Anya', 'Apa', 'Tomi']
const FIOKOK = ['Tomi', 'Apa', 'Anya', 'Zsuzsi']   // mindenkinek saját fiókja van

const $ = s => document.querySelector(s)
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const penz = (n, p = 'RON') => new Intl.NumberFormat('hu-HU', { style: 'currency', currency: p || 'RON', maximumFractionDigits: 2 }).format(Number(n) || 0)
const ma = () => new Date().toLocaleDateString('sv-SE')   // éééé-hh-nn helyi idő szerint
const honapEleje = (d = new Date()) => new Date(d.getFullYear(), d.getMonth(), 1).toLocaleDateString('sv-SE')
const honapVege = (d = new Date()) => new Date(d.getFullYear(), d.getMonth() + 1, 0).toLocaleDateString('sv-SE')
const datumSzoveg = d => new Date(d + (d.length === 10 ? 'T12:00:00' : '')).toLocaleDateString('hu-HU', { month: 'short', day: 'numeric', weekday: 'short' })
const honapNev = h => new Date(h + '-15T12:00:00').toLocaleDateString('hu-HU', { year: 'numeric', month: 'long' })

let en = null          // { id, nev, email, szerep }
let profilok = {}      // id -> profil (csak a család látja mindet)
let lap = 'fo'

function uzen(szoveg, hiba = false) {
  const u = $('#uzenet'), d = $('#ablak'); (d?.open ? d : document.body).append(u); u.textContent = szoveg; u.className = hiba ? 'hiba' : ''; u.hidden = false
  clearTimeout(uzen.t); uzen.t = setTimeout(() => (u.hidden = true), hiba ? 5000 : 2200)
}
function hibas(error) { if (error) { console.error(error); uzen(error.message || 'Hiba történt', true); return true } return false }

// --- személy (ki vette ki / tette be) ---
function alapSzemely() {
  const n = (en?.nev || '').toLowerCase()
  return SZEMELYEK.find(s => n.includes(s.toLowerCase())) || ''
}
const szemelyValaszto = (ertek, nevek = SZEMELYEK) => `<label>Ki?</label><input type="hidden" name="szemely" value="${esc(ertek)}">
  <div class="valaszto" data-nev="szemely">${nevek.map(n => `<button type="button" data-ertek="${n}" class="${n === ertek ? 'aktiv' : ''}">${n}</button>`).join('')}</div>`

// kétkoppintásos megerősítés (a natív confirm() némely telefonos böngészőben nem jelenik meg)
function biztos(gomb, kerdes = 'Biztos? Koppints újra') {
  if (gomb.dataset.biztos) { delete gomb.dataset.biztos; return true }
  const eredeti = gomb.textContent
  gomb.dataset.biztos = '1'; gomb.textContent = kerdes
  setTimeout(() => { if (gomb.dataset.biztos) { delete gomb.dataset.biztos; gomb.textContent = eredeti } }, 4000)
  return false
}

// balra húzás a tételen → a sor követi az ujjat, előjön a piros Törlés gomb (a törlés naplózva van)
const NYITVA = -96
function huzhatoLista(torol = id => sb.rpc('tetel_torles', { p_id: id }), ujra = rajzol) {
  const sorok = [...$('#tartalom').querySelectorAll('li[data-id]')]
  const beallit = (li, x) => { li.style.setProperty('--x', x + 'px'); li.classList.toggle('huzva', x === NYITVA) }
  sorok.forEach(li => {
    const gomb = Object.assign(document.createElement('button'), { type: 'button', className: 'huz-torol', textContent: 'Törlés' })
    li.append(gomb)
    let x0 = null, y0 = 0, kezdo = 0, x = 0, huz = false, mozgott = false
    li.addEventListener('pointerdown', e => {
      if (e.target === gomb) return
      x0 = e.clientX; y0 = e.clientY; kezdo = li.classList.contains('huzva') ? NYITVA : 0; x = kezdo; huz = mozgott = false
    })
    li.addEventListener('pointermove', e => {
      if (x0 === null) return
      const dx = e.clientX - x0, dy = e.clientY - y0
      if (!huz) {
        if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx)) { x0 = null; return }   // görgetés
        if (Math.abs(dx) < 8) return
        huz = mozgott = true; li.classList.add('huzas'); li.setPointerCapture(e.pointerId)
        sorok.forEach(o => o !== li && beallit(o, 0))
      }
      x = Math.min(0, kezdo + dx)
      if (x < NYITVA) x = NYITVA + (x - NYITVA) * .25   // a végén gumiszerűen fékez
      li.style.setProperty('--x', x + 'px')
    })
    const vege = () => {
      if (x0 === null) return
      x0 = null
      if (!huz) return
      li.classList.remove('huzas')
      beallit(li, x < NYITVA / 2 ? NYITVA : 0)
    }
    li.addEventListener('pointerup', vege)
    li.addEventListener('pointercancel', vege)
    // húzás vagy nyitott Törlés gomb után a koppintás ne nyissa meg a szerkesztőt
    li.addEventListener('click', e => {
      if (e.target === gomb) return
      if (mozgott || li.classList.contains('huzva')) { e.stopImmediatePropagation(); if (!mozgott) beallit(li, 0); mozgott = false }
    }, true)
    gomb.onclick = async e => {
      e.stopPropagation(); gomb.disabled = true
      const { error } = await torol(Number(li.dataset.id))
      if (hibas(error)) { gomb.disabled = false; beallit(li, 0); return }
      uzen('Törölve')
      // a sor kicsúszik, majd összecsukódik
      li.style.height = li.offsetHeight + 'px'; li.offsetHeight
      li.classList.add('eltunik')
      setTimeout(ujra, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 340)
    }
  })
}

// --- ablak (dialog) ---
function ablak(html, kuldes) {
  const d = $('#ablak'), f = $('#ablak-tartalom')
  f.innerHTML = html
  const futtat = async (gomb, ertek) => {
    if (gomb) gomb.disabled = true
    try { if ((await kuldes(new FormData(f), ertek)) !== false) d.close() }
    finally { if (gomb) gomb.disabled = false }
  }
  f.querySelector('[data-megse]')?.addEventListener('click', () => d.close())
  f.querySelector('[data-torles]')?.addEventListener('click', e => { if (biztos(e.currentTarget, 'Biztos törlöd? Koppints újra')) futtat(e.currentTarget, 'torol') })
  f.onsubmit = async e => {
    e.preventDefault()
    await futtat(e.submitter, e.submitter?.value || 'ok')
  }
  f.querySelectorAll('.valaszto').forEach(v => v.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return
    e.preventDefault()
    v.querySelectorAll('button').forEach(x => x.classList.toggle('aktiv', x === b))
    f.elements[v.dataset.nev].value = b.dataset.ertek
  }))
  d.showModal()
  setTimeout(() => f.querySelector('[autofocus]')?.focus(), 50)
}
const opciok = (obj, kivalasztott) => Object.entries(obj).map(([k, v]) => `<option value="${k}" ${k === kivalasztott ? 'selected' : ''}>${esc(v)}</option>`).join('')
const katOpciok = k => KATEGORIAK.map(x => `<option ${x === k ? 'selected' : ''}>${esc(x)}</option>`).join('')
const szam = v => Number(String(v).replace(/\s/g, '').replace(',', '.'))

// =====================================================================
// Belépés
// =====================================================================
function belepesNezet(regisztracio = false) {
  $('#fejlec').hidden = true; $('#lapok').hidden = true
  $('#tartalom').innerHTML = `
  <div class="belepes">
    <div class="logo"><svg viewBox="0 0 24 24"><path d="M12 3v18M16.5 7.5C15.6 6.6 14 6 12 6c-2.5 0-4 1.2-4 3s1.5 2.6 4 3 4 1.2 4 3-1.5 3-4 3c-2 0-3.6-.6-4.5-1.5"/></svg></div>
    <h1>Családi pénz</h1>
    <form id="belep-urlap" class="kartya">
      ${regisztracio ? `<label>Ki vagy?</label><input type="hidden" name="nev" value="">
      <div class="valaszto" id="ki-vagyok" style="flex-wrap:wrap">${FIOKOK.map(n => `<button type="button" data-ertek="${n}">${n}</button>`).join('')}</div>` : ''}
      <label>E-mail</label><input name="email" type="email" required autocomplete="email">
      <label>Jelszó</label><input name="jelszo" type="password" required minlength="6" autocomplete="${regisztracio ? 'new-password' : 'current-password'}">
      <div style="height:14px"></div>
      <button class="gomb fo">${regisztracio ? 'Regisztráció' : 'Belépés'}</button>
    </form>
    <p class="cimke" style="text-align:center">
      ${regisztracio ? 'Van már fiókod? <a href="#" id="valt">Belépés</a>' : 'Még nincs fiókod? <a href="#" id="valt">Regisztráció</a>'}
    </p>
    ${regisztracio ? '<p class="cimke" style="text-align:center">Mindenkinek saját fiókja van. Regisztráció után a család hagyja jóvá a belépésedet.</p>' : ''}
  </div>`
  $('#valt').onclick = e => { e.preventDefault(); belepesNezet(!regisztracio) }
  $('#ki-vagyok')?.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return
    $('#ki-vagyok').querySelectorAll('button').forEach(x => x.classList.toggle('aktiv', x === b))
    $('#belep-urlap').elements.nev.value = b.dataset.ertek
  })
  $('#belep-urlap').onsubmit = async e => {
    e.preventDefault()
    const f = new FormData(e.target), gomb = e.target.querySelector('button'); gomb.disabled = true
    if (regisztracio) {
      if (!f.get('nev')) { gomb.disabled = false; return uzen('Válaszd ki, ki vagy', true) }
      const { data, error } = await sb.auth.signUp({ email: f.get('email'), password: f.get('jelszo'),
        options: { data: { nev: f.get('nev') }, emailRedirectTo: location.origin + location.pathname } })
      gomb.disabled = false
      if (hibas(error)) return
      if (!data.session) { uzen('Küldtünk egy e-mailt – kattints a benne lévő linkre, aztán lépj be.'); belepesNezet(false) }
    } else {
      const { error } = await sb.auth.signInWithPassword({ email: f.get('email'), password: f.get('jelszo') })
      gomb.disabled = false
      if (error) uzen(error.message.includes('Invalid') ? 'Hibás e-mail vagy jelszó' : error.message.includes('not confirmed') ? 'Előbb erősítsd meg az e-mail-címed (nézd meg a postafiókod)' : error.message, true)
    }
  }
}

async function indul() {
  const { data: { session } } = await sb.auth.getSession()
  if (!session) return belepesNezet()
  const { data, error } = await sb.from('profilok').select('*').eq('id', session.user.id).single()
  if (error || !data) { $('#tartalom').innerHTML = '<div class="betolt">Nem találom a profilodat. Próbáld újra később.</div>'; return }
  en = data
  $('#fejlec').hidden = false
  $('#nevem').textContent = en.nev
  if (en.szerep === 'csalad') {
    const { data: p } = await sb.from('profilok').select('*')
    profilok = Object.fromEntries((p || []).map(x => [x.id, x]))
    $('#lapok').hidden = false
    $('#lapok [data-lap="sajat"]').hidden = alapSzemely() !== 'Tomi'   // az adatot az RLS is védi: mindenki csak a sajátját látja
    rajzol()
  } else if (en.szerep === 'sofor') {
    $('#lapok').hidden = true
    soforNezet()
  } else if (en.szerep === 'inkasszo') {
    $('#lapok').hidden = true
    inkasszoNezet()
  } else {
    $('#lapok').hidden = true
    $('#tartalom').innerHTML = `<div class="kartya" style="text-align:center;margin-top:40px">
      <div style="font-size:40px">⏳</div><h2>Jóváhagyásra vár</h2>
      <p class="cimke">A család még nem engedélyezte a belépésedet. Ha megtörtént, nyisd meg újra az appot.</p>
      <button class="gomb" onclick="location.reload()">Újratöltés</button></div>`
  }
}

$('#ablak').addEventListener('close', () => document.body.append($('#uzenet')))
$('#kilep').onclick = async () => { await sb.auth.signOut(); location.reload() }
sb.auth.onAuthStateChange((esemeny) => { if (esemeny === 'SIGNED_IN' && !en) indul() })

$('#lapok').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return
  lap = b.dataset.lap
  document.querySelectorAll('#lapok button').forEach(x => x.classList.toggle('aktiv', x === b))
  rajzol()
})

// a saját (privát) oldal ezeket a segédeket kapja meg
const ctx = { sb, $, esc, penz, datumSzoveg, honapNev, ma, szam, uzen, hibas, ablak, rajzol, huzhatoLista }

function rajzol() {
  window.scrollTo(0, 0)
  $('#tartalom').innerHTML = '<div class="betolt">Betöltés…</div>'
  ;({ sajat: () => sajatOldal(ctx), fo: foOldal, tetelek: tetelekOldal, busz: buszOldal, iroda: irodaOldal, import: importOldal, tobb: tobbOldal })[lap]()
}

// =====================================================================
// Számítások
// =====================================================================
async function fiokAllapot() {
  const { data: utolso } = await sb.from('szamolasok').select('*').order('ido', { ascending: false }).limit(1).maybeSingle()
  let q = sb.from('tetelek').select('irany, osszeg').eq('forras', 'fiok')
  if (utolso) q = q.gt('letrehozva', utolso.ido)
  const { data } = await q
  const mozgas = (data || []).reduce((s, t) => s + (t.irany === 'be' ? 1 : -1) * Number(t.osszeg), 0)
  return { vart: (utolso ? Number(utolso.szamolt) : 0) + mozgas, utolso }
}

async function utolsoImport() {
  const { data } = await sb.from('tetelek').select('letrehozva').not('bank', 'is', null).order('letrehozva', { ascending: false }).limit(1).maybeSingle()
  return data?.letrehozva ? new Date(data.letrehozva) : null
}

// =====================================================================
// Főoldal
// =====================================================================
async function foOldal() {
  const [fiok, imp, honap, busz] = await Promise.all([
    fiokAllapot(),
    utolsoImport(),
    sb.from('tetelek').select('irany, osszeg, kategoria, penznem, forras, szemely').gte('datum', honapEleje()).lte('datum', honapVege()),
    sb.from('busz_bevetel').select('osszeg, atveve').gte('datum', honapEleje()).lte('datum', honapVege()),
  ])
  const tetelek = (honap.data || []).filter(t => t.penznem === 'RON')
  const be = tetelek.filter(t => t.irany === 'be').reduce((s, t) => s + Number(t.osszeg), 0)
  const ki = tetelek.filter(t => t.irany === 'ki').reduce((s, t) => s + Number(t.osszeg), 0)
  const kategoriak = {}
  tetelek.filter(t => t.irany === 'ki').forEach(t => (kategoriak[t.kategoria] = (kategoriak[t.kategoria] || 0) + Number(t.osszeg)))
  const top = Object.entries(kategoriak).sort((a, b) => b[1] - a[1]).slice(0, 6)
  const max = top[0]?.[1] || 1
  const kivett = Object.fromEntries(SZEMELYEK.map(n => [n, 0]))
  tetelek.filter(t => t.forras === 'fiok' && t.irany === 'ki').forEach(t => { kivett[t.szemely || 'Nincs megadva'] = (kivett[t.szemely || 'Nincs megadva'] || 0) + Number(t.osszeg) })
  const kivettOssz = Object.values(kivett).reduce((s, v) => s + v, 0)
  const buszOssz = (busz.data || []).reduce((s, t) => s + Number(t.osszeg), 0)
  const buszNincsAtveve = (busz.data || []).filter(t => !t.atveve).length

  const napok = imp ? Math.floor((Date.now() - imp) / 864e5) : null
  const importFigy = napok === null
    ? `<div class="figyelem"><i class="pont"></i><div>Még nem töltöttél fel banki kivonatot (CSV). <a href="#" data-ugras="import">Feltöltés</a></div></div>`
    : napok >= IMPORT_NAPOK
      ? `<div class="figyelem"><i class="pont"></i><div>${napok} napja volt az utolsó banki feltöltés. Ideje a BT és Revolut CSV-nek! <a href="#" data-ugras="import">Feltöltés</a></div></div>` : ''

  $('#tartalom').innerHTML = `
    ${importFigy}
    ${buszNincsAtveve ? `<div class="figyelem"><i class="pont"></i><div>${buszNincsAtveve} busz-bevétel még nincs átvéve. <a href="#" data-ugras="busz">Megnézem</a></div></div>` : ''}
    <div class="kartya hero">
      <div class="cimke">Ennyi kellene legyen a fiókban</div>
      <div class="nagy">${penz(fiok.vart)}</div>
      <div class="cimke">${fiok.utolso ? `Utoljára megszámolva: ${new Date(fiok.utolso.ido).toLocaleString('hu-HU', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}` : 'Még nem volt megszámolva – számold meg egyszer, és onnan pontos lesz.'}</div>
    </div>
    <div class="gombsor">
      <button class="gomb ki" id="fiok-ki">− Kivettem</button>
      <button class="gomb be" id="fiok-be">+ Betettem</button>
    </div>
    <button class="gomb" id="szamolas">Megszámoltam a fiókot</button>

    <h2>${honapNev(ma().slice(0, 7))}</h2>
    <div class="sor">
      <div class="kartya"><div class="cimke">Bejött</div><div class="zold" style="font-size:20px;font-weight:700">${penz(be)}</div></div>
      <div class="kartya"><div class="cimke">Kiment</div><div class="piros" style="font-size:20px;font-weight:700">${penz(ki)}</div></div>
    </div>
    <div class="kartya">
      <div class="cimke">Marad (bejött − kiment)</div>
      <div style="font-size:22px;font-weight:700" class="${be - ki >= 0 ? 'zold' : 'piros'}">${penz(be - ki)}</div>
      <div class="cimke" style="margin-top:6px">Busz cég napi bevételei ebben a hónapban: <b>${penz(buszOssz)}</b></div>
    </div>
    ${kivettOssz ? `<div class="kartya"><div class="cimke" style="margin-bottom:8px">Ennyit vettek ki a fiókból ebben a hónapban</div>
      ${Object.entries(kivett).filter(([n, v]) => v > 0 || SZEMELYEK.includes(n)).map(([n, v]) => `<div class="sor" style="justify-content:space-between;padding:6px 0"><span>${esc(n)}</span><b style="font-size:16px;flex:none">${penz(v)}</b></div>`).join('')}
    </div>` : ''}
    ${top.length ? `<div class="kartya"><div class="cimke" style="margin-bottom:6px">Mire ment el a legtöbb</div>
      ${top.map(([k, v]) => `<div style="margin:8px 0"><div class="sor" style="justify-content:space-between"><span>${esc(k)}</span><span style="text-align:right">${penz(v)}</span></div><div class="sav"><div style="width:${(v / max * 100).toFixed(0)}%"></div></div></div>`).join('')}
    </div>` : ''}`

  $('#tartalom').querySelectorAll('[data-ugras]').forEach(a => a.onclick = e => {
    e.preventDefault(); document.querySelector(`#lapok [data-lap="${a.dataset.ugras}"]`).click()
  })
  $('#fiok-ki').onclick = () => fiokMozgas('ki')
  $('#fiok-be').onclick = () => fiokMozgas('be')
  $('#szamolas').onclick = () => szamolasAblak(fiok.vart)
}

function fiokMozgas(irany) {
  ablak(`
    <h3>${irany === 'ki' ? '− Pénz kivétele a fiókból' : '+ Pénz betétele a fiókba'}</h3>
    <label>Összeg (lej)</label>
    <input name="osszeg" class="osszeg-mezo" inputmode="decimal" required autofocus placeholder="0">
    ${szemelyValaszto(alapSzemely())}
    <label>${irany === 'ki' ? 'Mire vetted ki?' : 'Honnan jött?'}</label>
    <input name="megjegyzes" ${irany === 'ki' ? 'required' : ''} placeholder="${irany === 'ki' ? 'pl. bevásárlás Kaufland' : 'pl. ügyfél fizetett'}">
    <label>Kategória</label>
    <select name="kategoria">${katOpciok(irany === 'ki' ? 'élelmiszer' : 'cég bevétel')}</select>
    ${irany === 'be' ? `<label>Kié a pénz?</label>
    <select name="ceg">${opciok(CEGEK, 'sajat_ceg')}</select>` : ''}
    <div class="ablak-gombok"><button type="button" class="gomb" data-megse>Mégse</button><button class="gomb ${irany}" value="ok">Mentés</button></div>
  `, async f => {
    const osszeg = szam(f.get('osszeg'))
    if (!(osszeg > 0)) { uzen('Adj meg egy összeget', true); return false }
    if (!f.get('szemely')) { uzen('Válaszd ki, ki vagy (Anya / Apa / Tomi)', true); return false }
    const { error } = await sb.from('tetelek').insert({ irany, osszeg, szemely: f.get('szemely'), forras: 'fiok', ceg: irany === 'ki' ? 'csalad' : (f.get('ceg') || 'sajat_ceg'), kategoria: f.get('kategoria'), megjegyzes: f.get('megjegyzes') || '' })
    if (hibas(error)) return false
    uzen('Mentve ✓'); rajzol()
  })
}

function szamolasAblak(vart) {
  ablak(`
    <h3>Fiók megszámolása</h3>
    <p class="cimke">Számold meg a fiókban lévő pénzt, és írd be. Az app megmutatja, mennyi a különbség ahhoz képest, aminek ott kellene lennie (${penz(vart)}).</p>
    <label>Ennyi van most a fiókban (lej)</label>
    <input name="szamolt" class="osszeg-mezo" inputmode="decimal" required autofocus placeholder="0">
    <label>Megjegyzés</label>
    <input name="megjegyzes" placeholder="nem kötelező">
    <div class="ablak-gombok"><button type="button" class="gomb" data-megse>Mégse</button><button class="gomb fo" value="ok">Mentés</button></div>
  `, async f => {
    const szamolt = szam(f.get('szamolt'))
    if (!(szamolt >= 0)) { uzen('Adj meg egy összeget', true); return false }
    const { error } = await sb.from('szamolasok').insert({ szamolt, vart, megjegyzes: f.get('megjegyzes') || '' })
    if (hibas(error)) return false
    const kul = szamolt - vart
    setTimeout(() => ablak(`
      <h3>${Math.abs(kul) < 0.5 ? 'Stimmel!' : kul < 0 ? 'Hiányzik pénz' : 'Több van benne'}</h3>
      <p>Kellett volna: <b>${penz(vart)}</b><br>Megszámolva: <b>${penz(szamolt)}</b></p>
      ${Math.abs(kul) >= 0.5 ? `<p class="${kul < 0 ? 'piros' : 'sarga'}" style="font-size:20px;font-weight:700">${kul < 0 ? 'Hiány' : 'Többlet'}: ${penz(Math.abs(kul))}</p>
      <p class="cimke">Ez valószínűleg be nem írt kivétel vagy betétel. Mostantól a megszámolt összegtől számolunk tovább.</p>` : ''}
      <div class="ablak-gombok"><button class="gomb fo" value="ok">Rendben</button></div>`, () => { }), 100)
    rajzol()
  })
}

// =====================================================================
// Tételek
// =====================================================================
const szuro = { honap: ma().slice(0, 7), forras: '', ceg: '', irany: '' }

function honapLista(db = 18) {
  const d = new Date(), l = []
  for (let i = 0; i < db; i++) { const x = new Date(d.getFullYear(), d.getMonth() - i, 15); l.push(x.toLocaleDateString('sv-SE').slice(0, 7)) }
  return l
}

async function tetelekOldal() {
  const h = new Date(szuro.honap + '-15T12:00:00')
  let q = sb.from('tetelek').select('*').gte('datum', honapEleje(h)).lte('datum', honapVege(h)).order('datum', { ascending: false }).order('id', { ascending: false })
  if (szuro.forras) q = q.eq('forras', szuro.forras)
  if (szuro.ceg) q = q.eq('ceg', szuro.ceg)
  if (szuro.irany) q = q.eq('irany', szuro.irany)
  const { data, error } = await q
  if (hibas(error)) return
  const be = data.filter(t => t.irany === 'be' && t.penznem === 'RON').reduce((s, t) => s + Number(t.osszeg), 0)
  const ki = data.filter(t => t.irany === 'ki' && t.penznem === 'RON').reduce((s, t) => s + Number(t.osszeg), 0)

  $('#tartalom').innerHTML = `
    <div class="szuro">
      <select id="sz-honap">${honapLista().map(x => `<option value="${x}" ${x === szuro.honap ? 'selected' : ''}>${honapNev(x)}</option>`).join('')}</select>
      <select id="sz-irany"><option value="">Be + ki</option>${opciok({ be: 'Csak bejött', ki: 'Csak kiment' }, szuro.irany)}</select>
      <select id="sz-forras"><option value="">Minden forrás</option>${opciok(FORRASOK, szuro.forras)}</select>
      <select id="sz-ceg"><option value="">Mindenki</option>${opciok(CEGEK, szuro.ceg)}</select>
    </div>
    <div class="sor">
      <div class="kartya"><div class="cimke">Bejött</div><b class="zold">${penz(be)}</b></div>
      <div class="kartya"><div class="cimke">Kiment</div><b class="piros">${penz(ki)}</b></div>
    </div>
    <button class="gomb fo" id="uj-tetel">+ Új tétel</button>
    <div class="kartya" style="margin-top:12px">
      ${data.length ? `<ul class="lista">${data.map(t => `
        <li data-id="${t.id}">
          <div class="bal">
            <div class="fo-szoveg">${esc(t.megjegyzes || t.kategoria)}</div>
            <div class="cimke"><span class="chip">${esc(FORRASOK[t.forras].split(' ')[0])}</span>${t.ceg !== 'csalad' ? `<span class="chip">${esc(CEGEK[t.ceg])}</span>` : ''}${esc(t.kategoria)} · ${datumSzoveg(t.datum)}${t.szemely ? ' · ' + esc(t.szemely) : ''}</div>
          </div>
          <div class="jobb ${t.irany === 'be' ? 'zold' : 'piros'}">${t.irany === 'be' ? '+' : '−'}${penz(t.osszeg, t.penznem)}</div>
        </li>`).join('')}</ul>` : '<div class="ures">Nincs tétel ebben a hónapban</div>'}
    </div>`

  for (const k of ['honap', 'irany', 'forras', 'ceg']) $('#sz-' + k).onchange = e => { szuro[k] = e.target.value; rajzol() }
  $('#uj-tetel').onclick = () => tetelAblak()
  $('#tartalom').querySelectorAll('li[data-id]').forEach(li => li.onclick = () => tetelAblak(data.find(t => t.id == li.dataset.id)))
  huzhatoLista()
}

function tetelAblak(t = null) {
  const uj = !t
  t = t || { irany: 'ki', osszeg: '', forras: 'fiok', ceg: 'csalad', kategoria: 'egyéb', megjegyzes: '', datum: ma(), penznem: 'RON' }
  ablak(`
    <h3>${uj ? 'Új tétel' : 'Tétel'}</h3>
    <input type="hidden" name="irany" value="${t.irany}">
    <div class="valaszto" data-nev="irany">
      <button type="button" data-ertek="ki" class="${t.irany === 'ki' ? 'aktiv' : ''}">− Kiment</button>
      <button type="button" data-ertek="be" class="${t.irany === 'be' ? 'aktiv' : ''}">+ Bejött</button>
    </div>
    ${szemelyValaszto(t.szemely || (uj ? alapSzemely() : ''))}
    <label>Összeg (${esc(t.penznem)})</label>
    <input name="osszeg" class="osszeg-mezo" inputmode="decimal" required value="${t.osszeg}" ${uj ? 'autofocus' : ''}>
    <label>Megjegyzés</label><input name="megjegyzes" value="${esc(t.megjegyzes)}">
    <div class="sor">
      <div><label>Forrás</label><select name="forras">${opciok(FORRASOK, t.forras)}</select></div>
      <div><label>Kié</label><select name="ceg">${opciok(CEGEK, t.ceg)}</select></div>
    </div>
    <div class="sor">
      <div><label>Kategória</label><select name="kategoria">${katOpciok(t.kategoria)}</select></div>
      <div><label>Dátum</label><input type="date" name="datum" value="${t.datum}"></div>
    </div>
    ${!uj && profilok[t.ki] ? `<p class="cimke">Beírta: ${esc(profilok[t.ki].nev)}${t.bank ? ' · banki importból (' + esc(t.bank) + ')' : ''}</p>` : ''}
    <div class="ablak-gombok">
      ${uj ? '<button type="button" class="gomb" data-megse>Mégse</button>' : '<button type="button" class="gomb ki" data-torles>Törlés</button>'}
      <button class="gomb fo" value="ok">Mentés</button>
    </div>
  `, async (f, gomb) => {
    if (gomb === 'torol') {
      const { error } = await sb.rpc('tetel_torles', { p_id: t.id })
      if (hibas(error)) return false
      uzen('Törölve'); return rajzol()
    }
    const sor = { irany: f.get('irany'), szemely: f.get('szemely') || null, osszeg: szam(f.get('osszeg')), megjegyzes: f.get('megjegyzes'), forras: f.get('forras'),
      ceg: f.get('ceg'), kategoria: f.get('kategoria'), datum: f.get('datum') || ma() }
    if (!(sor.osszeg > 0)) { uzen('Adj meg egy összeget', true); return false }
    const { error } = uj ? await sb.from('tetelek').insert(sor) : await sb.from('tetelek').update(sor).eq('id', t.id)
    if (hibas(error)) return false
    uzen('Mentve ✓'); rajzol()
  })
}

// =====================================================================
// Busz (család nézete)
// =====================================================================
let buszHonap = ma().slice(0, 7)
const BUSZ_TIPUSOK = { jegyek: 'Jegyek', kirandulas: 'Kirándulás', abonament: 'Abonament' }
const buszTipus = t => BUSZ_TIPUSOK[t.tipus] ? t.tipus : 'jegyek'   // a sofőrök napi beírása ('napi') és a jegy-táblázat ('inkasszo') is jegy
const BUSZOSOK = ['Jukán', 'Vígh', 'Sándor']
const buszos = t => t.szemely || (t.inkasszo && t.busz) || profilok[t.sofor]?.nev || '?'   // akitől a pénz jött
// az átvett busz-pénz a fiókba is bekerül, a Busz cég nevére
const buszFiokba = (t, szemely) => sb.from('tetelek').insert({ irany: 'be', osszeg: t.osszeg, forras: 'fiok', ceg: 'busz', kategoria: 'busz bevétel',
  datum: t.datum, szemely, megjegyzes: `Busz: ${profilok[t.sofor]?.nev || ''}${t.busz ? ' – ' + t.busz : ''}` })

// a család beírása rögtön a fiókba kerül; true = a busz-sor elmentve (nem szabad újra beküldeni)
async function buszCsaladMent(sor, szemely) {
  // előbb 'nincs átvéve': ha a fiókba írás elakad, az Átvettem gombbal pótolható
  const { data: uj, error } = await sb.from('busz_bevetel').insert({ ...sor, atveve: false }).select('id').single()
  if (hibas(error)) return false
  const { error: e2 } = sor.osszeg > 0 ? await buszFiokba({ ...sor, sofor: en.id }, szemely) : {}
  const { error: e3 } = e2 ? {} : await sb.from('busz_bevetel').update({ atveve: true }).eq('id', uj.id)
  rajzol()
  if (e2) uzen('A busz-listába bekerült, de a fiókba nem – nyomd meg az Átvettem gombot. (' + e2.message + ')', true)
  else if (e3) uzen('A fiókba bekerült, de az átvétel jelölése nem sikerült – ne nyomd meg az Átvettem gombot.', true)
  else uzen('Mentve, bekerült a fiókba ✓')
  return true
}

async function buszOldal() {
  const h = new Date(buszHonap + '-15T12:00:00')
  const { data, error } = await sb.from('busz_bevetel').select('*').gte('datum', honapEleje(h)).lte('datum', honapVege(h)).order('datum', { ascending: false }).order('id', { ascending: false })
  if (hibas(error)) return
  const ossz = data.reduce((s, t) => s + Number(t.osszeg), 0)
  const soforonkent = {}
  data.forEach(t => (soforonkent[buszos(t)] = (soforonkent[buszos(t)] || 0) + Number(t.osszeg)))
  const tipusonkent = {}
  data.forEach(t => { const k = buszTipus(t); tipusonkent[k] = (tipusonkent[k] || 0) + Number(t.osszeg) })
  const masIrta = t => buszos(t) !== profilok[t.sofor]?.nev

  $('#tartalom').innerHTML = `
    <div class="szuro"><select id="bh">${honapLista().map(x => `<option value="${x}" ${x === buszHonap ? 'selected' : ''}>${honapNev(x)}</option>`).join('')}</select></div>
    <div class="kartya">
      <div class="cimke">Busz cég bevétel – Zsuzsi és a család beírásai alapján</div>
      <div class="nagy">${penz(ossz)}</div>
      <div class="sor" style="margin-top:8px">
        <div>${Object.entries(soforonkent).map(([nev, v]) => `<div class="cimke">${esc(nev)}: <b>${penz(v)}</b></div>`).join('')}</div>
        <div>${Object.entries(BUSZ_TIPUSOK).filter(([k]) => tipusonkent[k]).map(([k, n]) => `<div class="cimke">${n}: <b>${penz(tipusonkent[k])}</b></div>`).join('')}</div>
      </div>
    </div>
    <button class="gomb fo" id="uj-busz-bevetel" style="margin-bottom:12px">+ Bevétel beírása</button>
    <p class="cimke">Amit itt beírsz, rögtön bekerül a fiókba is. Zsuzsi beírásánál nyomd meg az <b>Átvettem</b> gombot, amikor megkaptad a pénzt.</p>
    <div id="inkasszo"></div>
    <div class="kartya">
      ${data.length ? `<ul class="lista">${data.map(t => `
        <li data-id="${t.id}"${t.inkasszo ? ` data-lap-id="${t.id}"` : ' style="cursor:default"'}>
          <div class="bal">
            <div class="fo-szoveg"><span class="chip">${BUSZ_TIPUSOK[buszTipus(t)]}</span> ${esc(buszos(t))}${t.busz && t.busz !== buszos(t) ? ' · ' + esc(t.busz) : ''}</div>
            <div class="cimke">${datumSzoveg(t.datum)}${t.megjegyzes ? ' · ' + esc(t.megjegyzes) : ''}${masIrta(t) ? ' · beírta: ' + esc(profilok[t.sofor]?.nev || '?') : ''}</div>
          </div>
          <div class="jobb"><b>${penz(t.osszeg)}</b><br>
            ${t.atveve ? '<span class="cimke zold">✓ átvéve</span>' : `<button class="halvany" data-atvesz="${t.id}">Átvettem</button>`}
          </div>
        </li>`).join('')}</ul>` : '<div class="ures">Ebben a hónapban még nincs beírás</div>'}
    </div>`
  inkasszoKartya(ctx, $('#inkasszo'), sor => buszCsaladMent(sor, alapSzemely() || null))
  inkasszoKattintas(data, () => true, rajzol)
  $('#bh').onchange = e => { buszHonap = e.target.value; rajzol() }
  $('#uj-busz-bevetel').onclick = () => ablak(`
    <h3>Busz bevétel beírása</h3>
    <input type="hidden" name="tipus" value="kirandulas">
    <div class="valaszto" data-nev="tipus">
      ${Object.entries(BUSZ_TIPUSOK).filter(([k]) => k !== 'jegyek').map(([k, n]) => `<button type="button" data-ertek="${k}" class="${k === 'kirandulas' ? 'aktiv' : ''}">${n}</button>`).join('')}
    </div>
    <label>Összeg (lej)</label>
    <input name="osszeg" class="osszeg-mezo" inputmode="decimal" required autofocus>
    <div class="sor">
      <div><label>Dátum</label><input type="date" name="datum" value="${ma()}"></div>
      <div><label>Busz</label><input name="busz" placeholder="pl. BH-12-ABC"></div>
    </div>
    <label>Megjegyzés</label><input name="megjegyzes" placeholder="pl. melyik kirándulás">
    ${szemelyValaszto('', BUSZOSOK)}
    <div class="ablak-gombok">
      <button type="button" class="gomb" data-megse>Mégse</button>
      <button class="gomb fo" value="ok">Mentés</button>
    </div>
  `, async f => {
    const osszeg = szam(f.get('osszeg'))
    if (!(osszeg > 0)) { uzen('Adj meg egy összeget', true); return false }
    if (!f.get('szemely')) { uzen('Válaszd ki, kitől jött (Jukán / Vígh / Sándor)', true); return false }
    const sor = { osszeg, datum: f.get('datum') || ma(), busz: f.get('busz') || '', megjegyzes: f.get('megjegyzes') || '', tipus: f.get('tipus'), szemely: f.get('szemely') }
    return buszCsaladMent(sor, f.get('szemely'))
  })
  $('#tartalom').querySelectorAll('[data-atvesz]').forEach(b => b.onclick = async () => {
    const t = data.find(x => x.id == b.dataset.atvesz)
    if (!biztos(b, 'Biztos? Koppints újra')) return
    b.disabled = true
    const { error } = await sb.from('busz_bevetel').update({ atveve: true }).eq('id', t.id)
    if (hibas(error)) return
    if (Number(t.osszeg) > 0) {
      const { error: e2 } = await buszFiokba(t, alapSzemely() || null)
      if (hibas(e2)) return
    }
    uzen('Átvéve, bekerült a fiókba ✓'); rajzol()
  })
}

// =====================================================================
// Sofőr nézet
// =====================================================================
async function soforNezet() {
  const { data, error } = await sb.from('busz_bevetel').select('*').eq('sofor', en.id).gte('datum', honapEleje()).order('datum', { ascending: false }).order('id', { ascending: false })
  if (hibas(error)) return
  const ossz = data.reduce((s, t) => s + Number(t.osszeg), 0)
  const utolsoBusz = localStorage.getItem('busz') || ''
  $('#tartalom').innerHTML = `
    <h2>Napi bevétel</h2>
    <form id="busz-urlap" class="kartya">
      <label>Mai bevétel (lej)</label>
      <input name="osszeg" class="osszeg-mezo" inputmode="decimal" required placeholder="0">
      <div class="sor">
        <div><label>Dátum</label><input type="date" name="datum" value="${ma()}" max="${ma()}"></div>
        <div><label>Busz / járat</label><input name="busz" value="${esc(utolsoBusz)}" placeholder="pl. rendszám"></div>
      </div>
      <label>Költségek</label><input name="megjegyzes" placeholder="pl. tankolás 200 lej, parkolás 20">
      <div style="height:12px"></div>
      <button class="gomb be">Elküldöm</button>
    </form>
    <h2>Ebben a hónapban: ${penz(ossz)}</h2>
    <div class="kartya">
      ${data.length ? `<ul class="lista">${data.map(t => `
        <li><div class="bal"><div>${datumSzoveg(t.datum)}${t.busz ? ' · ' + esc(t.busz) : ''}</div><div class="cimke">${t.megjegyzes ? 'Költségek: ' + esc(t.megjegyzes) : ''}${t.atveve ? ' ✓ átadva' : ''}</div></div>
          <div class="jobb"><b>${penz(t.osszeg)}</b>${t.datum === ma() && !t.atveve ? `<br><button class="halvany" data-torol="${t.id}">Törlés</button>` : ''}</div></li>`).join('')}</ul>`
      : '<div class="ures">Még nincs beírás ebben a hónapban</div>'}
    </div>`
  $('#busz-urlap').onsubmit = async e => {
    e.preventDefault()
    const f = new FormData(e.target), osszeg = szam(f.get('osszeg'))
    if (!(osszeg >= 0)) return uzen('Adj meg egy összeget', true)
    e.target.querySelector('button').disabled = true
    localStorage.setItem('busz', f.get('busz'))
    const { error } = await sb.from('busz_bevetel').insert({ osszeg, datum: f.get('datum') || ma(), busz: f.get('busz'), megjegyzes: f.get('megjegyzes') })
    if (hibas(error)) { e.target.querySelector('button').disabled = false; return }
    uzen('Elküldve ✓'); soforNezet()
  }
  $('#tartalom').querySelectorAll('[data-torol]').forEach(b => b.onclick = async () => {
    if (!biztos(b)) return
    const { error } = await sb.from('busz_bevetel').delete().eq('id', b.dataset.torol)
    if (!hibas(error)) { uzen('Törölve'); soforNezet() }
  })
}

// a mentett jegy-táblázatra koppintva megjelenik a részletes táblázat
const lapTorles = id => sb.rpc('busz_torles', { p_id: id })   // naplózott törlés
function inkasszoKattintas(data, torolheti, ujra) {
  $('#tartalom').querySelectorAll('li[data-lap-id]').forEach(li => li.onclick = e => {
    if (e.target.closest('button')) return
    const t = data.find(x => x.id == li.dataset.lapId)
    inkasszoMutat(ctx, t, torolheti(t) ? async () => {
      const { error } = await lapTorles(t.id)
      if (hibas(error)) return false
      uzen('Törölve'); ujra()
    } : null)
  })
  huzhatoLista(lapTorles, ujra)
}

// =====================================================================
// Inkasszó nézet (csak a jegy-táblázat és a saját beküldések)
// =====================================================================
async function inkasszoNezet() {
  const { data, error } = await sb.from('busz_bevetel').select('*').eq('sofor', en.id).order('datum', { ascending: false }).order('id', { ascending: false }).limit(60)
  if (hibas(error)) return
  $('#tartalom').innerHTML = `
    <div id="inkasszo"></div>
    <h2>Beküldött táblázatok</h2>
    <div class="kartya">
      ${data.length ? `<ul class="lista">${data.map(t => `
        <li ${t.atveve ? '' : `data-id="${t.id}" `}data-lap-id="${t.id}" style="cursor:pointer"><div class="bal"><div>${esc(t.busz)} · ${datumSzoveg(t.datum)}</div><div class="cimke">${t.atveve ? '✓ átadva' : 'még nincs átadva'}</div></div>
          <div class="jobb"><b>${penz(t.osszeg)}</b></div></li>`).join('')}</ul>`
      : '<div class="ures">Még nincs beküldött táblázat</div>'}
    </div>`
  inkasszoKartya(ctx, $('#inkasszo'), async sor => {
    const { error } = await sb.from('busz_bevetel').insert(sor)
    if (hibas(error)) return false
    uzen('Elküldve ✓'); inkasszoNezet()
    return true
  })
  inkasszoKattintas(data, t => !t.atveve, inkasszoNezet)
}

// =====================================================================
// Iroda bevételek (anyu írja be: melyik cégtől, mennyit, mikor)
// =====================================================================
let irodaHonap = ma().slice(0, 7)
let irodaCegek = false   // anya privát cég-oldala van-e nyitva
async function irodaOldal() {
  const anya = alapSzemely() === 'Anya'   // az adatot az RLS is védi: mindenki csak a sajátját látja
  if (irodaCegek && anya) return cegekOldal(ctx, () => { irodaCegek = false; rajzol() })
  const h = new Date(irodaHonap + '-15T12:00:00')
  const { data, error } = await sb.from('tetelek').select('*').eq('ceg', 'sajat_ceg').eq('irany', 'be')
    .gte('datum', honapEleje(h)).lte('datum', honapVege(h)).order('datum', { ascending: false }).order('id', { ascending: false })
  if (hibas(error)) return
  const ossz = data.reduce((s, t) => s + Number(t.osszeg), 0)

  $('#tartalom').innerHTML = `
    ${anya ? '<button class="gomb fo" id="cegek-nyit" style="margin-bottom:18px">Cégek befizetései ›</button>' : ''}
    <h2>Iroda bevételek</h2>
    <div class="szuro"><select id="ih">${honapLista().map(x => `<option value="${x}" ${x === irodaHonap ? 'selected' : ''}>${honapNev(x)}</option>`).join('')}</select></div>
    <button class="gomb fo" id="uj-iroda">+ Bevétel beírása</button>
    <div class="kartya" style="margin-top:12px">
      <div class="cimke">Iroda bevétele ebben a hónapban</div>
      <div class="nagy">${penz(ossz)}</div>
    </div>
    <div class="kartya">
      ${data.length ? `<ul class="lista">${data.map(t => `
        <li data-id="${t.id}">
          <div class="bal">
            <div class="fo-szoveg"><b>${esc(t.megjegyzes || '?')}</b></div>
            <div class="cimke"><span class="chip">${t.forras === 'fiok' ? 'Készpénz' : 'Bank'}</span>${datumSzoveg(t.datum)}</div>
          </div>
          <div class="jobb zold">+${penz(t.osszeg, t.penznem)}</div>
        </li>`).join('')}</ul>` : '<div class="ures">Ebben a hónapban még nincs beírás</div>'}
    </div>`
  if (anya) $('#cegek-nyit').onclick = () => { irodaCegek = true; rajzol() }
  $('#ih').onchange = e => { irodaHonap = e.target.value; rajzol() }
  $('#uj-iroda').onclick = () => irodaAblak()
  $('#tartalom').querySelectorAll('li[data-id]').forEach(li => li.onclick = () => irodaAblak(data.find(t => t.id == li.dataset.id)))
  huzhatoLista()
}

function irodaAblak(t = null) {
  const uj = !t
  t = t || { osszeg: '', datum: ma(), forras: 'bank', megjegyzes: '' }
  const forras = t.forras === 'fiok' ? 'fiok' : 'bank'
  ablak(`
    <h3>${uj ? 'Iroda bevétel' : 'Iroda bevétel módosítása'}</h3>
    <label>Melyik cégtől?</label>
    <input name="partner" required placeholder="pl. Kovács Kft." value="${esc(t.megjegyzes || '')}">
    <label>Összeg (lej)</label>
    <input name="osszeg" class="osszeg-mezo" inputmode="decimal" required value="${t.osszeg}" autofocus>
    <label>Dátum</label><input type="date" name="datum" value="${t.datum}">
    <label>Hogyan jött?</label>
    <input type="hidden" name="forras" value="${forras}">
    <div class="valaszto" data-nev="forras">
      <button type="button" data-ertek="bank" class="${forras === 'bank' ? 'aktiv' : ''}">Bank</button>
      <button type="button" data-ertek="fiok" class="${forras === 'fiok' ? 'aktiv' : ''}">Készpénz</button>
    </div>
    <div class="ablak-gombok">
      ${uj ? '<button type="button" class="gomb" data-megse>Mégse</button>' : '<button type="button" class="gomb ki" data-torles>Törlés</button>'}
      <button class="gomb fo" value="ok">Mentés</button>
    </div>
  `, async (f, gomb) => {
    if (gomb === 'torol') {
      const { error } = await sb.rpc('tetel_torles', { p_id: t.id })
      if (hibas(error)) return false
      uzen('Törölve'); return rajzol()
    }
    const partner = String(f.get('partner') || '').trim()
    if (!partner) { uzen('Írd be, melyik cégtől jött', true); return false }
    const sor = { irany: 'be', osszeg: szam(f.get('osszeg')), datum: f.get('datum') || ma(), forras: f.get('forras') === 'fiok' ? 'fiok' : 'bank',
      ceg: 'sajat_ceg', kategoria: 'iroda bevétel', megjegyzes: partner }
    if (!(sor.osszeg > 0)) { uzen('Adj meg egy összeget', true); return false }
    if (uj) sor.szemely = alapSzemely() || null
    const { error } = uj ? await sb.from('tetelek').insert(sor) : await sb.from('tetelek').update(sor).eq('id', t.id)
    if (hibas(error)) return false
    uzen('Mentve ✓'); rajzol()
  })
}

// =====================================================================
// Banki CSV import
// =====================================================================
async function importOldal() {
  const imp = await utolsoImport()
  const napok = imp ? Math.floor((Date.now() - imp) / 864e5) : null
  $('#tartalom').innerHTML = `
    <h2>Banki kivonat feltöltése</h2>
    ${napok === null ? '<div class="figyelem">Még nem volt feltöltés.</div>'
      : `<div class="figyelem">Utolsó feltöltés: ${napok === 0 ? 'ma' : napok + ' napja'}. ${napok >= IMPORT_NAPOK ? 'Ideje az újnak!' : `A következő ${IMPORT_NAPOK - napok} nap múlva esedékes.`}</div>`}
    <div class="kartya">
      <p class="cimke" style="margin-top:0"><b>Banca Transilvania:</b> BT24 (Neo) → számla → Tranzacții → Export → CSV.<br>
      <b>Revolut:</b> Számla → Kivonat (Statement) → Excel/CSV formátum.<br>
      Ugyanazt a tételt kétszer nem viszi be, nyugodtan töltsd fel átfedő időszakkal is.</p>
      <label>Bank</label>
      <select id="bank"><option value="bt">Banca Transilvania</option><option value="revolut">Revolut</option></select>
      <label>CSV fájl</label>
      <input type="file" id="fajl" accept=".csv,text/csv,text/plain">
    </div>
    <div id="elonezet"></div>`
  $('#fajl').onchange = async e => {
    const fajl = e.target.files[0]; if (!fajl) return
    const buf = await fajl.arrayBuffer()
    let szoveg = new TextDecoder('utf-8').decode(buf)
    if (szoveg.includes('\uFFFD')) szoveg = new TextDecoder('windows-1250').decode(buf)
    if (/revolut|Started Date/i.test(szoveg.slice(0, 500))) $('#bank').value = 'revolut'
    importElonezet(szoveg, $('#bank').value)
  }
}

function importElonezet(szoveg, bank, terkep = null) {
  const ered = csvBeolvas(szoveg, terkep)
  const hely = $('#elonezet')
  if (!ered.fejlec.length) { hely.innerHTML = '<div class="figyelem piros">Nem sikerült beolvasni ezt a fájlt. Biztos, hogy CSV?</div>'; return }
  const oszlopValaszto = (kulcs, cim, kell) => `<div><label>${cim}</label><select data-oszlop="${kulcs}">
    <option value="-1">${kell ? '— válassz —' : '— nincs —'}</option>
    ${ered.fejlec.map((f, i) => `<option value="${i}" ${ered.terkep[kulcs] === i ? 'selected' : ''}>${esc(f || '(' + (i + 1) + '. oszlop)')}</option>`).join('')}</select></div>`
  const sorok = ered.sorok
  hely.innerHTML = `
    <div class="kartya">
      <div class="cimke">Oszlopok (automatikusan felismerve – ha valami rossz, állítsd át)</div>
      <div class="sor">${oszlopValaszto('datum', 'Dátum', true)}${oszlopValaszto('leiras', 'Leírás', true)}</div>
      <div class="sor">${oszlopValaszto('osszeg', 'Összeg (+/−)', false)}${oszlopValaszto('fee', 'Díj', false)}</div>
      <div class="sor">${oszlopValaszto('debit', 'Terhelés (debit)', false)}${oszlopValaszto('credit', 'Jóváírás (credit)', false)}</div>
      <div class="sor">${oszlopValaszto('penznem', 'Pénznem', false)}${oszlopValaszto('allapot', 'Állapot', false)}</div>
    </div>
    <div class="kartya">
      <div class="sor" style="align-items:center"><b>${sorok.length} tétel</b>
        <button class="halvany" id="mind" style="flex:0">Mind ki/be</button></div>
      <p class="cimke">Vedd ki a pipát a saját számlák közötti átutalásokról (pl. BT → Revolut feltöltés), különben kétszer számolódnak.</p>
      ${sorok.length ? `<table class="elonezet">${sorok.map((s, i) => `
        <tr><td><input type="checkbox" data-i="${i}" ${s.atvezetes ? '' : 'checked'}></td>
        <td>${esc(s.datum)}<br><span class="cimke">${esc(s.leiras.slice(0, 60))}</span></td>
        <td style="text-align:right;white-space:nowrap" class="${s.osszeg < 0 ? 'piros' : 'zold'}">${penz(s.osszeg, s.penznem)}</td>
        <td><select data-kat="${i}" style="padding:4px;font-size:12px">${katOpciok(s.kategoria)}</select></td></tr>`).join('')}</table>`
        : '<div class="ures">Nem találtam tételt – nézd meg az oszlopokat fent.</div>'}
      <div style="height:12px"></div>
      <button class="gomb fo" id="bevisz" ${sorok.length ? '' : 'disabled'}>Bevitel</button>
    </div>`
  hely.querySelectorAll('[data-oszlop]').forEach(s => s.onchange = () => {
    const t = { ...ered.terkep }
    hely.querySelectorAll('[data-oszlop]').forEach(x => (t[x.dataset.oszlop] = Number(x.value)))
    importElonezet(szoveg, bank, t)
  })
  $('#mind').onclick = () => { const cb = [...hely.querySelectorAll('[data-i]')]; const mind = cb.every(c => c.checked); cb.forEach(c => (c.checked = !mind)) }
  $('#bevisz').onclick = async () => {
    const kivalasztott = [...hely.querySelectorAll('[data-i]')].filter(c => c.checked).map(c => Number(c.dataset.i))
    if (!kivalasztott.length) return uzen('Nincs kijelölt tétel', true)
    const bankNev = $('#bank').value
    const szamlalo = {}
    const beszur = kivalasztott.map(i => {
      const s = sorok[i]
      const alap = `${bankNev}|${s.datum}|${s.osszeg}|${s.penznem}|${s.leiras}`
      szamlalo[alap] = (szamlalo[alap] || 0) + 1
      return { datum: s.datum, irany: s.osszeg < 0 ? 'ki' : 'be', osszeg: Math.abs(s.osszeg), penznem: s.penznem || 'RON',
        forras: 'kartya', ceg: 'csalad', kategoria: hely.querySelector(`[data-kat="${i}"]`).value,
        megjegyzes: s.leiras.slice(0, 200), bank: bankNev, import_kulcs: alap + '|' + szamlalo[alap] }
    })
    $('#bevisz').disabled = true
    const { data, error } = await sb.from('tetelek').upsert(beszur, { onConflict: 'import_kulcs', ignoreDuplicates: true }).select('id')
    if (hibas(error)) { $('#bevisz').disabled = false; return }
    const uj = data?.length ?? 0
    uzen(`${uj} új tétel bevive${beszur.length - uj ? `, ${beszur.length - uj} már megvolt` : ''} ✓`)
    importOldal()
  }
}

// =====================================================================
// Több: felhasználók, export, telepítés
// =====================================================================
async function tobbOldal() {
  const { data: p } = await sb.from('profilok').select('*').order('letrehozva')
  profilok = Object.fromEntries((p || []).map(x => [x.id, x]))
  const szerepek = { csalad: 'Család (mindent lát)', inkasszo: 'Inkaszó (csak jegy-táblázat)', var: 'Nincs belépés' }
  const varnak = (p || []).filter(x => x.szerep === 'var').length
  $('#tartalom').innerHTML = `
    <h2>Felhasználók</h2>
    ${varnak ? `<div class="figyelem">${varnak} új regisztráció vár jóváhagyásra.</div>` : ''}
    <div class="kartya"><ul class="lista">${(p || []).map(x => `
      <li><div class="bal"><div class="fo-szoveg">${esc(x.nev)}${x.id === en.id ? ' (te)' : ''}</div><div class="cimke">${esc(x.email || '')}</div></div>
        <div class="jobb"><select data-szerep="${x.id}" ${x.id === en.id ? 'disabled' : ''} style="padding:6px;font-size:13px">${opciok(szerepek, x.szerep)}</select></div></li>`).join('')}
    </ul></div>
    <p class="cimke">Zsuzsi a saját telefonján regisztrál ugyanezen a címen, aztán itt állítsd <b>Inkaszó</b>-ra. Csak a jegy-táblázatot és a saját beküldéseit látja. A sofőröknek nem kell belépés.</p>

    <h2>Törölt tételek</h2>
    <div class="kartya" id="toroltek"><div class="ures">Betöltés…</div></div>
    <p class="cimke">Ami innen látszik, azt valaki kitörölte. Ezeket nem lehet törölni.</p>

    <h2>Adatmentés</h2>
    <button class="gomb" id="export">Összes tétel letöltése (CSV, Excelhez)</button>

    <h2>Telepítés a telefonra</h2>
    <div class="kartya cimke">
      <b>iPhone:</b> Safariban nyisd meg az oldalt → Megosztás gomb → „Főképernyőhöz adás”.<br>
      <b>Android:</b> Chrome → ⋮ menü → „Hozzáadás a kezdőképernyőhöz”.
    </div>`
  $('#tartalom').querySelectorAll('[data-szerep]').forEach(s => s.onchange = async () => {
    const { error } = await sb.from('profilok').update({ szerep: s.value }).eq('id', s.dataset.szerep)
    if (!hibas(error)) uzen('Mentve ✓')
  })
  toroltekBetolt()
  $('#export').onclick = async () => {
    const { data, error } = await sb.from('tetelek').select('*').order('datum')
    if (hibas(error)) return
    const fej = ['datum', 'irany', 'osszeg', 'penznem', 'forras', 'ceg', 'kategoria', 'megjegyzes', 'bank', 'ki']
    const sor = t => [t.datum, t.irany === 'be' ? 'bejött' : 'kiment', String(t.osszeg).replace('.', ','), t.penznem, FORRASOK[t.forras], CEGEK[t.ceg], t.kategoria, t.megjegyzes, t.bank || '', t.szemely || '']
      .map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')
    const blob = new Blob(['\uFEFF' + [fej.join(';'), ...data.map(sor)].join('\r\n')], { type: 'text/csv' })
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `csaladi-penz-${ma()}.csv` })
    a.click()
  }
}

async function toroltekBetolt() {
  const { data, error } = await sb.from('torolt_tetelek').select('*').order('torolve', { ascending: false }).limit(200)
  const hely = $('#toroltek'); if (!hely) return
  if (error) { hely.innerHTML = '<div class="ures">Nem sikerült betölteni.</div>'; return }
  if (!data?.length) { hely.innerHTML = '<div class="ures">Még semmit nem töröltek.</div>'; return }
  const ido = d => new Date(d).toLocaleString('hu-HU', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  hely.innerHTML = `<ul class="lista">${data.map(x => {
    const t = x.adat || {}
    if ('atveve' in t) return `<li><div class="bal"><div class="fo-szoveg">${esc(x.torolte_nev || '?')} törölte</div>
      <div class="cimke">Busz ${t.inkasszo ? 'jegy-táblázat' : 'bevétel'} – ${esc(t.szemely || t.busz || t.beirta || '')} · ${t.datum ? datumSzoveg(t.datum) : ''} · beírta: ${esc(t.beirta || '?')}${t.fiok_tetel ? '<br>A fiókból is kikerült' : ''}<br>Törölve: ${ido(x.torolve)}</div></div>
      <div class="jobb" style="text-decoration:line-through">${penz(t.osszeg)}</div></li>`
    const mit = t.forras === 'fiok' ? (t.irany === 'ki' ? 'kivett a fiókból' : 'betett a fiókba') : (t.irany === 'ki' ? 'kiadás' : 'bevétel')
    const kie = t.szemely ? esc(t.szemely) + ' ' : ''
    return `<li><div class="bal"><div class="fo-szoveg">${esc(x.torolte_nev || '?')} törölte</div>
      <div class="cimke">${kie}${mit}: ${esc(t.megjegyzes || t.kategoria || '')} · ${t.datum ? datumSzoveg(t.datum) : ''}<br>Törölve: ${ido(x.torolve)}</div></div>
      <div class="jobb" style="text-decoration:line-through">${t.irany === 'ki' ? '−' : '+'}${penz(t.osszeg, t.penznem)}</div></li>`
  }).join('')}</ul>`
}

indul()
