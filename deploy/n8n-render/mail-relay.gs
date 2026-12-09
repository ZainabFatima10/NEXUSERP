// NEXUS ERP mail relay. n8n posts each email here and this script sends it
// from your Gmail account. Paste into a new project at script.google.com,
// put your own secret in KEY (the same value as MAIL_RELAY_KEY on Render),
// then Deploy > New deployment > Web app, Execute as: Me, Who has access: Anyone.
// A free Gmail account can send to 100 recipients a day this way.

const KEY = 'PASTE_MAIL_RELAY_KEY_HERE';

function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents);
    if (d.key !== KEY) return reply({ ok: false, error: 'wrong key' });
    if (!d.to || !d.subject) return reply({ ok: false, error: 'to and subject are required' });
    MailApp.sendEmail({
      to: d.to,
      subject: d.subject,
      htmlBody: d.html || '',
      name: d.from_name || 'NEXUS ERP — PowerGrid Optimizer',
    });
    return reply({ ok: true, remaining_today: MailApp.getRemainingDailyQuota() });
  } catch (err) {
    return reply({ ok: false, error: String(err) });
  }
}

// Open the web app URL in a browser to check it is deployed.
function doGet() {
  return reply({ ok: true, service: 'nexus-mail-relay' });
}

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
