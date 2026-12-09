// NEXUS ERP mail relay. n8n posts each email here and this script sends it
// from your Gmail account. Paste into a new project at script.google.com,
// put your own secret in KEY (the same value as MAIL_RELAY_KEY on Render),
// then Deploy > New deployment > Web app, Execute as: Me, Who has access: Anyone.
// After editing an existing deployment: Deploy > Manage deployments > Edit
// (pencil) > Version: New version > Deploy, which keeps the same URL.
// A free Gmail account can send to 100 recipients a day this way.

const KEY = 'PASTE_MAIL_RELAY_KEY_HERE';

function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents);
    if (d.key !== KEY) return reply({ ok: false, error: 'wrong key' });
    if (!d.to || !d.subject) return reply({ ok: false, error: 'to and subject are required' });
    const html = d.html || '';
    const message = {
      to: d.to,
      subject: d.subject,
      body: d.text || htmlToText(html),   // plain-text copy: HTML-only mail looks like spam
      htmlBody: html,
      name: d.from_name || 'NEXUS ERP — PowerGrid Optimizer',
    };
    if (d.reply_to) message.replyTo = d.reply_to;
    MailApp.sendEmail(message);
    return reply({ ok: true, remaining_today: MailApp.getRemainingDailyQuota() });
  } catch (err) {
    return reply({ ok: false, error: String(err) });
  }
}

// Open the web app URL in a browser to check it is deployed.
function doGet() {
  return reply({ ok: true, service: 'nexus-mail-relay', version: 2 });
}

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// Same rules as email_service.html_to_text in the backend. Links keep their
// URL: "Accept (https://...)".
function htmlToText(html) {
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', middot: '·', rsquo: '’', lsquo: '‘', hellip: '…' };
  let t = html
    .replace(/<(style|script|head)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<a\s[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, '$2 ($1)')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|tr|li|table)>/gi, '\n')
    .replace(/<\/t[dh]>/gi, '  ')
    .replace(/<[^>]+>/g, '')
    .replace(/&#(\d+);/g, (m, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => (n.toLowerCase() in entities ? entities[n.toLowerCase()] : m));
  return t.replace(/[ \t\r\f\v]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
