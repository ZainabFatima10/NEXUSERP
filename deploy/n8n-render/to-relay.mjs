// Build step for the Render image: copies every *.workflow.json from
// blockchain-module-main/n8n-workflows and swaps its "Send Email" (SMTP)
// node for an HTTP call to the Gmail relay (mail-relay.gs). Render's free
// tier blocks outbound SMTP, HTTPS is allowed. The files in the repo stay
// SMTP-based, for anyone running n8n locally with docker compose.
//
//   node to-relay.mjs <source dir> <output dir>
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const [src, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });

// fromEmail is either "={{$env.SMTP_USER}}" or "={{ (name) + ' <' + $env.SMTP_USER + '>' }}"
function senderName(fromEmail) {
  const m = /^=\{\{\s*(.+?)\s*\+\s*' <'/.exec(fromEmail || "");
  return m ? `={{ ${m[1]} }}` : "NEXUS ERP — PowerGrid Optimizer";
}

let count = 0;
for (const file of readdirSync(src).filter((f) => f.endsWith(".workflow.json"))) {
  const wf = JSON.parse(readFileSync(join(src, file), "utf8"));
  const nodes = [];
  for (const node of wf.nodes) {
    if (node.type !== "n8n-nodes-base.emailSend") { nodes.push(node); continue; }
    const p = node.parameters;
    const [x, y] = node.position;
    nodes.push({
      id: node.id,
      name: node.name,
      type: "n8n-nodes-base.httpRequest",
      typeVersion: 4.2,
      position: [x, y],
      parameters: {
        method: "POST",
        url: "={{ $env.MAIL_RELAY_URL }}",
        sendBody: true,
        contentType: "json",
        specifyBody: "keypair",
        bodyParameters: {
          parameters: [
            { name: "key", value: "={{ $env.MAIL_RELAY_KEY }}" },
            { name: "to", value: p.toEmail },
            { name: "subject", value: p.subject },
            { name: "html", value: p.html },
            { name: "from_name", value: senderName(p.fromEmail) },
          ],
        },
        options: {
          redirect: { redirect: { followRedirects: true, maxRedirects: 5 } },
          timeout: 30000,
        },
      },
    });
    // The relay answers {"ok": true} or {"ok": false, "error": ...}. A false
    // reply stops the run with an error, so the webhook answers 500 and the
    // backend falls back to sending the email itself.
    nodes.push({
      id: `${node.id}-check`,
      name: "Sent?",
      type: "n8n-nodes-base.if",
      typeVersion: 2,
      position: [x + 240, y],
      parameters: {
        conditions: {
          options: { caseSensitive: true, leftValue: "", typeValidation: "loose" },
          conditions: [{
            id: "relay-ok",
            leftValue: "={{ $json.ok }}",
            rightValue: "",
            operator: { type: "boolean", operation: "true", singleValue: true },
          }],
          combinator: "and",
        },
        options: {},
      },
    });
    nodes.push({
      id: `${node.id}-fail`,
      name: "Relay failed",
      type: "n8n-nodes-base.stopAndError",
      typeVersion: 1,
      position: [x + 480, y + 120],
      parameters: { errorMessage: "={{ 'Mail relay refused: ' + ($json.error || JSON.stringify($json)) }}" },
    });
    wf.connections[node.name] = { main: [[{ node: "Sent?", type: "main", index: 0 }]] };
    wf.connections["Sent?"] = { main: [[], [{ node: "Relay failed", type: "main", index: 0 }]] };
    count++;
  }
  wf.nodes = nodes;
  wf.active = false;   // start.sh activates every workflow after import
  writeFileSync(join(out, file), JSON.stringify(wf, null, 2));
}
console.log(`to-relay: converted ${count} email node(s)`);
