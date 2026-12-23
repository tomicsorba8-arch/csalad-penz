// Cégek befizetései (anya privát oldala): melyik cégnek havonta mennyit kell hoznia, és ki nem hozta még be.

const OSSZEGEK = ['konyveles', 'egyeb', 'sikerdij', 'implementalas', 'konvencio']
const NEVEK = { konyveles: 'Könyvelés', egyeb: 'Egyéb', sikerdij: 'Sikerdíj', implementalas: 'Implementálás', konvencio: 'Konvenció' }
const ELORE = ['konyveles', 'konvencio']   // ezek 12 hónapra előre írhatók be
const BEIRHATO = OSSZEGEK.filter(k => !ELORE.includes(k))
const fizetve = k => `${k}_fizetve`
const HONAPOK = ['január', 'február', 'március', 'április', 'május', 'június', 'július', 'augusztus', 'szeptember', 'október', 'november', 'december']
const ketjegy = n => String(n).padStart(2, '0')

// összeadás egész baniban, hogy ne legyen kerekítési hiba
export const baniban = sor => OSSZEGEK.reduce((s, k) => s + Math.round((Number(sor?.[k]) || 0) * 100), 0)
const filler = v => Math.round((Number(v) || 0) * 100)
// a hónap befizetési határideje: a következő hónap 10-e
export const hatarido = h => new Date(Date.UTC(Number(h.slice(0, 4)), Number(h.slice(5, 7)), 10)).toISOString().slice(0, 10)
export const hianyBani = sor => OSSZEGEK.reduce((s, k) => s + (sor?.[fizetve(k)] ? 0 : filler(sor?.[k])), 0)
// nincs | kesz (mind befizetve) | resz (valami igen, valami nem) | keso (semmi, határidő lejárt) | var
export function helyzet(sor, h, ma) {
  const van = OSSZEGEK.filter(k => filler(sor?.[k]) > 0)
  if (!van.length) return 'nincs'
  const db = van.filter(k => sor[fizetve(k)]).length
  return db === van.length ? 'kesz' : db ? 'resz' : ma >= hatarido(h) ? 'keso' : 'var'
}
const ZOLD = t => `<span class="ceg-jel ceg-zold">${t}</span>`
const PIROS = t => `<span class="ceg-jel ceg-piros">${t}</span>`
const JELEK = {
  nincs: '<span class="ceg-jel ceg-nincs">nincs összeg</span>',
  kesz: ZOLD('✓ Befizette'),
  resz: `${ZOLD('✓ Részben')} ${PIROS('✗ Hiányzik')}`,
  keso: PIROS('Nem fizette be'),
  var: '<span class="ceg-jel">Még nem fizette be</span>',
}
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
  .ceg-zold { background: #177a3c; border-color: #177a3c; color: #fff; }
  .ceg-piros { background: #c01f1f; border-color: #c01f1f; color: #fff; }
  .ceg-elm { display: block; margin-top: 4px; color: #c01f1f; font-size: 12px; font-weight: 700; }
  .ceg-tetel { display: flex; align-items: center; gap: 8px; }
  .ceg-tetel input, .ceg-tetel b { flex: 1; min-width: 0; }
  .ceg-pipa { flex: none; min-width: 112px; min-height: 44px; border: 1.5px solid var(--line); border-radius: 10px; background: none; font-weight: 700; }
  .ceg-pipa.ceg-zold { background: #177a3c; border-color: #177a3c; color: #fff; }
  .ceg-pipa.ceg-piros { background: #c01f1f; border-color: #c01f1f; color: #fff; }
  .ceg-pipa:disabled { opacity: .4; }
  .ceg-elore { width: 100%; margin-top: 6px; }
  .ceg-z { color: #177a3c; }
  .ceg-fakt { display: inline-block; margin-left: 8px; font-size: 12px; font-weight: 700; color: #177a3c; white-space: nowrap; }
  .ceg-faktura { margin-bottom: 12px; }
  .ceg-faktura .gomb { width: 100%; margin-top: 8px; }
  .ceg-p { color: #c01f1f; }
  .ceg-nincs { border-color: var(--line); color: var(--dim); }
  .ceg-osszesito div { display: flex; justify-content: space-between; gap: 10px; padding: 3px 0; }
  .ceg-osszesito b { font-size: 18px; }
  .ceg-cim { overflow-wrap: anywhere; }
  .ceg-konv { margin: 16px 0 6px; }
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
  q = nyitott === null ? q.lte('honap', honap).order('honap', { ascending: false }) : q.eq('ceg_id', nyitott)
  let fq = sb.from('iroda_fakturak').select('*')
  fq = nyitott === null ? fq.eq('honap', honap) : fq.eq('ceg_id', nyitott)
  const [c, h, f] = await Promise.all([sb.from('iroda_cegek').select('id, nev, fakturazas_datum'), q, fq])
  if (enyem !== kor || hely.firstElementChild !== jel) return   // közben máshova koppintott
  if (hibas(c.error) || hibas(h.error) || hibas(f.error)) return

  const ujra = () => cegekOldal(ctx, vissza)
  const ceg = c.data.find(x => x.id === nyitott)
  if (nyitott !== null && !ceg) { nyitott = null; return ujra() }

  const [ev, ho] = ma.split('-').map(Number)
  const valaszthato = Array.from({ length: 25 }, (_, i) => {
    const d = new Date(Date.UTC(ev, ho - 1 + i - 12, 1))
    return d.toISOString().slice(0, 7)
  })
  const valaszto = `<div class="szuro"><select id="ceg-honap" aria-label="Hónap">${valaszthato.map(x => `<option value="${x}" ${x === honap ? 'selected' : ''}>${honapNev(x)}</option>`).join('')}</select></div>`
  const kozos = () => {
    hely.querySelector('#ceg-honap').onchange = e => { honap = e.target.value; ujra() }
  }

  // ---------- céglista ----------
  if (!ceg) {
    const sorok = c.data.map(x => {
      const sajat = h.data.filter(r => r.ceg_id === x.id)
      const s = sajat.find(r => r.honap === honap)
      // korábbi hónapok, ahol a határidő lejárt és még hiányzik pénz
      const elmaradt = sajat.filter(r => r.honap < honap && ma >= hatarido(r.honap) && hianyBani(r) > 0)
        .map(r => r.honap).sort()
      const all = helyzet(s, honap, ma)
      const rang = elmaradt.length || all === 'keso' ? 0 : { resz: 1, var: 2, kesz: 3, nincs: 4 }[all]
      const fakt = !!f.data.find(r => r.ceg_id === x.id)?.fakturazva
      return { ...x, bani: baniban(s), hiany: hianyBani(s), all, elmaradt, rang, fakt }
    }).sort((a, b) => a.rang - b.rang || a.nev.localeCompare(b.nev, 'hu'))
    const ossz = sorok.reduce((n, x) => n + x.bani, 0)
    const hianyzik = sorok.reduce((n, x) => n + x.hiany, 0)
    const rovid = m => `${m.slice(0, 4) === honap.slice(0, 4) ? '' : m.slice(0, 4) + ' '}${HONAPOK[Number(m.slice(5)) - 1]}`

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
            <span class="ceg-nev">${esc(x.nev)}${x.fakt ? '<span class="ceg-fakt">✓ fakturázva</span>' : ''}</span>
            <span class="ceg-jobb">${penz(x.bani / 100)}<br>${JELEK[x.all]}
              ${x.elmaradt.length ? `<span class="ceg-elm">Elmaradás: ${x.elmaradt.map(rovid).join(', ')}</span>` : ''}</span>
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
  const fakt = f.data.find(r => r.honap === honap)
  const nap = ceg.fakturazas_datum ? Number(ceg.fakturazas_datum.slice(8)) : null
  const fAllapot = fakt?.fakturazva ? '✓ Fakturázva' : fakt?.elkuldve ? 'Email elküldve, még nincs fakturázva' : 'Még nincs fakturázva'

  hely.innerHTML = `${STILUS}
    <button type="button" class="halvany ceg-vissza">‹ Cégek</button>
    <h3 class="ceg-cim">${esc(ceg.nev)}${fakt?.fakturazva ? '<span class="ceg-fakt">✓ fakturázva</span>' : ''}</h3>
    <div class="kartya ceg-faktura">
      <label for="ceg-fdatum">Mikor kell fakturázni?</label>
      <input type="date" id="ceg-fdatum" value="${esc(vazlat.ertek.fdatum ?? ceg.fakturazas_datum ?? '')}">
      <button type="button" class="gomb" id="ceg-fment">Dátum mentése</button>
      <p class="cimke">${nap ? `Minden hónap ${nap}. napján reggel 8 körül email megy a klarinvest@gmail.com címre.` : 'Ha beállítod, minden hónapban azon a napon email megy a klarinvest@gmail.com címre.'}</p>
      <p><b>${honapNev(honap)}: ${fAllapot}</b></p>
      <button type="button" class="gomb" id="ceg-fjel">${fakt?.fakturazva ? 'Mégsincs fakturázva' : 'Bejelölöm: fakturázva'}</button>
    </div>
    ${valaszto}
    <form class="kartya" id="ceg-urlap" novalidate>
      <div>${JELEK[helyzet(sor, honap, ma)]}</div>
      <label for="ceg-datum">Dátum</label>
      <input type="date" id="ceg-datum" name="datum" value="${ertek('datum', sor?.datum || ma)}">
      ${OSSZEGEK.map(k => {
        const elore = ELORE.includes(k), kesz = !!sor?.[fizetve(k)]
        const piros = !kesz && filler(sor?.[k]) > 0 && ['resz', 'keso'].includes(helyzet(sor, honap, ma))
        const pipa = `<button type="button" class="ceg-pipa ${kesz ? 'ceg-zold' : piros ? 'ceg-piros' : ''}" data-pipa="${k}" aria-pressed="${kesz}">${kesz ? '✓ Befizette' : 'Befizette?'}</button>`
        return elore
          ? `<div class="ceg-konv">${NEVEK[k]}</div>
            <div class="ceg-tetel"><b>${penz(Number(sor?.[k]) || 0)}</b>${pipa}</div>
            <button type="button" class="gomb ceg-elore" data-elore="${k}">${NEVEK[k]} – 12 hónap</button>`
          : `<label for="ceg-${k}">${NEVEK[k]}</label>
            <div class="ceg-tetel"><input id="ceg-${k}" name="${k}" inputmode="decimal" autocomplete="off" placeholder="0" value="${ertek(k, mezobe(sor?.[k]))}">${pipa}</div>`
      }).join('')}
      <div class="ceg-ossz"><span>Összesen</span><span id="ceg-osszeg"></span></div>
      <button class="gomb fo">Mentés</button>
      <button type="button" class="gomb" id="ceg-fizet">${helyzet(sor, honap, ma) === 'kesz' ? 'Mégsem fizette be' : 'Mindet befizette'}</button>
    </form>
    <h2>${ev}</h2>
    <div class="kartya">
      <table class="ceg-tabla">${HONAPOK.map((nev, i) => {
        const m = `${ev}-${ketjegy(i + 1)}`, s = sorok.get(m), b = baniban(s), all = helyzet(s, m, ma)
        const jelek = { nincs: '', kesz: '<span class="ceg-z">✓</span>', resz: '<span class="ceg-z">✓</span> <span class="ceg-p">✗</span>', keso: '<span class="ceg-p">✗</span>', var: '○' }
        const szoval = { nincs: 'nincs összeg', kesz: 'befizette', resz: 'részben fizette be', keso: 'nem fizette be', var: 'még nem fizette be' }
        return `<tr class="${m === honap ? 'ceg-akt' : ''}">
          <td><button type="button" data-honap="${m}">${nev}</button></td>
          <td>${b ? penz(b / 100) : '–'}</td>
          <td aria-label="${szoval[all]}">${jelek[all]}</td>
        </tr>`
      }).join('')}</table>
    </div>
    <button type="button" class="gomb" id="ceg-torol">Cég törlése</button>`
  kozos()

  hely.querySelector('#ceg-fdatum').oninput = e => { vazlat.ertek.fdatum = e.target.value }
  hely.querySelector('#ceg-fment').onclick = async e => {
    const d = hely.querySelector('#ceg-fdatum').value
    if (d && d < '2020') { ctx.uzen('Rossz dátum', true); return }
    e.target.disabled = true
    const { error } = await sb.from('iroda_cegek').update({ fakturazas_datum: d || null }).eq('id', ceg.id)
    if (hibas(error)) { e.target.disabled = false; return }
    delete vazlat.ertek.fdatum
    ctx.uzen('Mentve ✓'); ujra()
  }
  hely.querySelector('#ceg-fjel').onclick = async e => {
    e.target.disabled = true
    const { error } = await sb.from('iroda_fakturak').upsert(
      { ceg_id: ceg.id, honap, fakturazva: fakt?.fakturazva ? null : new Date().toISOString() }, { onConflict: 'ceg_id,honap' })
    if (hibas(error)) { e.target.disabled = false; return }
    ctx.uzen('Mentve ✓'); ujra()
  }

  const urlap = hely.querySelector('#ceg-urlap')
  const osszegez = () => {
    const s = { konyveles: sor?.konyveles, konvencio: sor?.konvencio }
    BEIRHATO.forEach(k => { s[k] = ctx.szam(urlap.elements[k].value) })
    hely.querySelector('#ceg-osszeg').textContent = penz(baniban(s) / 100)
  }
  osszegez()
  urlap.oninput = e => { vazlat.ertek[e.target.name] = e.target.value; osszegez() }

  // a befizetés gombok a beírt összegeket is elmentik
  const ment = async (gomb, pipak = {}) => {
    const adat = { ceg_id: ceg.id, honap, datum: urlap.elements.datum.value || null }
    for (const k of BEIRHATO) {
      const n = Math.round(ctx.szam(urlap.elements[k].value) * 100) / 100
      if (!(n >= 0 && n < 1e10)) { ctx.uzen(`Rossz összeg: ${NEVEK[k]}`, true); urlap.elements[k].focus(); return }
      adat[k] = n
    }
    // üres tétel nem lehet „befizetve”
    for (const k of OSSZEGEK) adat[fizetve(k)] = Number(adat[k] ?? sor?.[k]) > 0 && !!(pipak[k] ?? sor?.[fizetve(k)])
    gomb.disabled = true
    const { error } = await sb.from('iroda_honapok').upsert(adat, { onConflict: 'ceg_id,honap' })
    if (hibas(error)) { gomb.disabled = false; return }
    vazlat = null
    ctx.uzen('Mentve ✓'); ujra()
  }
  urlap.onsubmit = e => { e.preventDefault(); ment(urlap.querySelector('.fo')) }
  hely.querySelectorAll('[data-pipa]').forEach(b => b.onclick = () => {
    const k = b.dataset.pipa
    const n = ELORE.includes(k) ? Number(sor?.[k]) : ctx.szam(urlap.elements[k].value)
    if (!(n > 0)) { ctx.uzen(`Előbb írj be összeget: ${NEVEK[k]}`, true); return }
    ment(b, { [k]: !sor?.[fizetve(k)] })
  })
  hely.querySelector('#ceg-fizet').onclick = e => {
    const mind = helyzet(sor, honap, ma) !== 'kesz'
    ment(e.currentTarget, Object.fromEntries(OSSZEGEK.map(k => [k, mind])))
  }
  hely.querySelectorAll('[data-elore]').forEach(b => b.onclick = () => eloreAblak(ctx, b.dataset.elore, ceg, sorok, ujra))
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

// előre beírható havi összeg (könyvelés vagy konvenció), évenként 12 mező
function eloreAblak(ctx, mezonev, ceg, sorok, ujra) {
  const { sb, $, esc, szam, uzen, hibas } = ctx
  const irt = new Map()   // amit átírtak: 'ÉÉÉÉ-HH' → szöveg
  let ev = Number(honap.slice(0, 4))

  ctx.ablak(`
    <h3 class="ceg-cim" tabindex="-1" autofocus style="outline:none">${NEVEK[mezonev]} – ${esc(ceg.nev)}</h3>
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
      const regi = sorok.get(h)
      if (n !== (Number(regi?.[mezonev]) || 0)) ment.push({ ceg_id: ceg.id, honap: h, [mezonev]: n, [fizetve(mezonev)]: n > 0 && !!regi?.[fizetve(mezonev)] })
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
        <input id="ceg-k-${h}" data-ho="${h}" inputmode="decimal" autocomplete="off" placeholder="0" value="${esc(irt.get(h) ?? mezobe(sorok.get(h)?.[mezonev]))}"></div>`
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
