// Családi pénz – fakturázási emlékeztető. Google Apps Scriptben fut, minden reggel 8 körül.
const CIMZETT = 'klarinvest@gmail.com'
const SB = 'https://grvpdudomkdqbsourhfs.supabase.co/rest/v1/rpc/'
const KULCS = 'sb_publishable_pnW4EQBYLqQn9OysVCPllQ_zMxNPGhn'   // nyilvános kulcs, ugyanaz, mint az appban
const LAP = 'https://tomicsorba8-arch.github.io/csalad-penz/fakturazva.html?t='

// Egyszer kell lefuttatni: saját kulcsot készít, beállítja a napi időzítést, és kiírja a kulcs lenyomatát.
function beallit() {
  const p = PropertiesService.getScriptProperties()
  let titok = p.getProperty('titok')
  if (!titok) { titok = Utilities.getUuid() + Utilities.getUuid(); p.setProperty('titok', titok) }
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t))
  ScriptApp.newTrigger('kuld').timeBased().everyDays(1).atHour(8).nearMinute(15).inTimezone('Europe/Bucharest').create()
  const hash = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, titok, Utilities.Charset.UTF_8)
    .map(b => ('0' + (b & 255).toString(16)).slice(-2)).join('')
  console.log('LENYOMAT ' + hash)
}

function hivas(nev, adat) {
  const v = UrlFetchApp.fetch(SB + nev, { method: 'post', contentType: 'application/json', headers: { apikey: KULCS }, payload: JSON.stringify(adat) })
  const t = v.getContentText()
  return t ? JSON.parse(t) : null
}

function kuld() {
  const titok = PropertiesService.getScriptProperties().getProperty('titok')
  hivas('faktura_teendok', { p_titok: titok }).forEach(s => {
    const nev = s.nev.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
    const link = LAP + s.token
    MailApp.sendEmail({
      to: CIMZETT,
      name: 'Családi pénz',
      subject: 'Fakturázás: ' + s.nev,
      body: s.nev + ' fakturázást igényel.\n\nMiután le van fakturázva, nyisd meg ezt a linket:\n' + link,
      htmlBody: '<p style="font-size:18px"><b>' + nev + '</b> fakturázást igényel.</p>' +
        '<p>Miután le van fakturázva, nyomd meg ezt a gombot:</p>' +
        '<p><a href="' + link + '" style="display:inline-block;background:#0a0a0a;color:#fff;padding:14px 24px;border-radius:12px;text-decoration:none;font-weight:bold">✓ Lefakturáztam</a></p>',
    })
    hivas('faktura_elkuldve', { p_titok: titok, p_ceg: s.ceg_id, p_honap: s.honap })
  })
}
