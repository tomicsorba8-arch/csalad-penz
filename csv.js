// Banki CSV beolvasó – Banca Transilvania (BT24) és Revolut kivonatokhoz, de bármilyen CSV-vel megpróbálja.
// csvBeolvas(szoveg, terkep?) -> { fejlec, terkep, sorok: [{ datum, leiras, osszeg, penznem, kategoria, atvezetes }] }

function hatarolo(szoveg) {
  const elso = szoveg.split(/\r?\n/).slice(0, 40).join('\n')
  const db = c => (elso.match(new RegExp(c === '\t' ? '\t' : '\\' + c, 'g')) || []).length
  return [',', ';', '\t'].sort((a, b) => db(b) - db(a))[0]
}

export function csvSorok(szoveg) {
  const h = hatarolo(szoveg), sorok = []
  let sor = [], mezo = '', idezet = false
  for (let i = 0; i < szoveg.length; i++) {
    const c = szoveg[i]
    if (idezet) {
      if (c === '"') { if (szoveg[i + 1] === '"') { mezo += '"'; i++ } else idezet = false }
      else mezo += c
    } else if (c === '"') idezet = true
    else if (c === h) { sor.push(mezo); mezo = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && szoveg[i + 1] === '\n') i++
      sor.push(mezo); sorok.push(sor); sor = []; mezo = ''
    } else mezo += c
  }
  if (mezo || sor.length) { sor.push(mezo); sorok.push(sor) }
  return sorok.map(s => s.map(x => x.trim())).filter(s => s.some(x => x))
}

const norm = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim()

const MINTAK = {
  datum: [/^started date$/, /^data tranzactie/, /^data tranzactiei/, /^transaction date$/, /^completed date$/, /^data$/, /^date$/, /^datum/, /data/],
  leiras: [/^description$/, /^descriere/, /^detalii/, /^explicatie/, /^beneficiar/, /^leiras/, /descr/],
  osszeg: [/^amount$/, /^suma$/, /^valoare$/, /^osszeg$/, /^amount \(/],
  debit: [/^debit/],
  credit: [/^credit/],
  fee: [/^fee$/, /^comision/],
  penznem: [/^currency$/, /^moneda$/, /^valuta$/],
  allapot: [/^state$/, /^status$/],
}

function talal(fejlec, mintak, foglalt) {
  const n = fejlec.map(norm)
  for (const m of mintak) {
    const i = n.findIndex((x, j) => m.test(x) && !foglalt.has(j))
    if (i >= 0) return i
  }
  return -1
}

export function osszegBeolvas(s) {
  if (s == null) return NaN
  let x = String(s).replace(/[^\d,.\-+]/g, '')
  if (!x) return NaN
  const neg = x.includes('-')
  x = x.replace(/[-+]/g, '')
  const vesszo = x.lastIndexOf(','), pont = x.lastIndexOf('.')
  if (vesszo >= 0 && pont >= 0) {
    x = vesszo > pont ? x.replace(/\./g, '').replace(',', '.') : x.replace(/,/g, '')
  } else if (vesszo >= 0) {
    x = /,\d{1,2}$/.test(x) ? x.replace(/,(?=.*,)/g, '').replace(',', '.') : x.replace(/,/g, '')
  } else if (pont >= 0 && (x.match(/\./g) || []).length > 1) {
    x = x.replace(/\.(?=.*\.)/g, '')
  }
  const v = parseFloat(x)
  return neg ? -v : v
}

export function datumBeolvas(s) {
  if (!s) return null
  s = s.trim()
  let m = s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/)
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`
  m = s.match(/^(\d{1,2})[-./](\d{1,2})[-./](\d{4})/)
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  const honapok = { ian: 1, jan: 1, feb: 2, mar: 3, apr: 4, mai: 5, may: 5, iun: 6, jun: 6, iul: 7, jul: 7, aug: 8, sep: 9, oct: 10, noi: 11, nov: 11, dec: 12 }
  m = norm(s).match(/^(\d{1,2})\s+([a-z]{3})[a-z]*\.?\s+(\d{4})/)
  if (m && honapok[m[2]]) return `${m[3]}-${String(honapok[m[2]]).padStart(2, '0')}-${m[1].padStart(2, '0')}`
  return null
}

const KAT_SZAVAK = [
  ['élelmiszer', /lidl|kaufland|carrefour|profi|penny|mega ?image|auchan|selgros|metro|billa|annabella|supeco|la doi pasi|alimentar|market/],
  ['üzemanyag', /omv|petrom|mol |mol$|rompetrol|lukoil|socar|gazprom|benzin|fuel|carburant/],
  ['rezsi', /enel|electrica|e\.?on|engie|digi|rcs|orange|vodafone|telekom|apa ?nova|aquatim|compania de apa|gaz|curent|internet/],
  ['egészség', /farmac|pharma|catena|dona|sensiblu|help ?net|medic|clinic|spital|dental/],
  ['ruha', /zara|h&m|hm |pepco|kik|decathlon|reserved|deichmann|ccc/],
  ['szórakozás', /netflix|spotify|hbo|disney|youtube|steam|playstation|cinema|restaurant|mcdonald|kfc|pizza|glovo|tazz|bolt food/],
  ['háztartás', /dedeman|leroy|hornbach|brico|ikea|jysk|altex|emag|flanco|media ?galaxy|dm |dm$/],
  ['javítás / szerviz', /service|vulcaniz|piese|autodoc|itp|rca|rovinieta/],
  ['fizetés', /salariu|salary|fizetes|payroll/],
]
export function kategoriaTipp(leiras, osszeg) {
  const n = norm(leiras)
  for (const [k, m] of KAT_SZAVAK) if (m.test(n)) return k
  return osszeg > 0 ? 'cég bevétel' : 'egyéb'
}
const ATVEZETES = /top-?up|topup|feltolt|alimentare cont|transfer intre conturi|transfer to revolut|from revolut|revolut|exchanged to|exchange|schimb valutar|between accounts|savings|vault|pocket/

export function csvBeolvas(szoveg, terkep = null) {
  const sorok = csvSorok(szoveg.replace(/^\uFEFF/, ''))
  // fejléc: az első sor (az első 40 közül), amiben van dátum-szerű ÉS összeg-szerű oszlopnév
  let fi = sorok.slice(0, 40).findIndex(s => {
    const n = s.map(norm)
    return n.some(x => MINTAK.datum.some(m => m.test(x))) && n.some(x => [...MINTAK.osszeg, ...MINTAK.debit, ...MINTAK.credit].some(m => m.test(x)))
  })
  if (fi < 0) fi = 0
  const fejlec = sorok[fi] || []
  if (!terkep) {
    terkep = {}
    const foglalt = new Set()
    for (const k of ['debit', 'credit', 'osszeg', 'fee', 'penznem', 'allapot', 'datum', 'leiras']) {
      terkep[k] = talal(fejlec, MINTAK[k], foglalt)
      if (terkep[k] >= 0) foglalt.add(terkep[k])
    }
  }
  const t = terkep, ki = []
  for (const s of sorok.slice(fi + 1)) {
    const datum = datumBeolvas(s[t.datum])
    if (!datum) continue
    if (t.allapot >= 0 && s[t.allapot] && !/^(completed|finalizat|efectuat)/i.test(s[t.allapot])) continue
    let osszeg
    if (t.osszeg >= 0) osszeg = osszegBeolvas(s[t.osszeg])
    else {
      const d = Math.abs(osszegBeolvas(s[t.debit]) || 0), c = Math.abs(osszegBeolvas(s[t.credit]) || 0)
      osszeg = c - d
    }
    if (t.fee >= 0) { const f = osszegBeolvas(s[t.fee]); if (f) osszeg -= Math.abs(f) }
    if (!osszeg || isNaN(osszeg)) continue
    osszeg = Math.round(osszeg * 100) / 100
    const leiras = (t.leiras >= 0 ? s[t.leiras] : s.filter((_, i) => i !== t.datum).join(' ')) || ''
    const penznem = (t.penznem >= 0 && /^[A-Z]{3}$/.test(s[t.penznem]) ? s[t.penznem] : 'RON')
    ki.push({ datum, leiras: leiras.replace(/\s+/g, ' '), osszeg, penznem, kategoria: kategoriaTipp(leiras, osszeg), atvezetes: ATVEZETES.test(norm(leiras)) })
  }
  return { fejlec, terkep: t, sorok: ki }
}
