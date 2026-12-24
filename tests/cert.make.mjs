// Writes sample certificates (PDF) with the REAL cert.js + vendored jsPDF/qrcode into the folder given as argv[2]; prints a manifest.
import fs from 'node:fs'; import path from 'node:path'; import vm from 'node:vm'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url), root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), out = process.argv[2];
const g = globalThis; vm.runInThisContext(fs.readFileSync(path.join(root, 'vendor/qrcode.js'), 'utf8') + '\n;globalThis.qrcode = qrcode;');
const jp = require(path.join(root, 'vendor/jspdf.umd.min.js')); const JsPDF = jp.jsPDF || g.jspdf?.jsPDF || g.jsPDF;
const NXCert = require(path.join(root, 'cert.js')); const bank = JSON.parse(fs.readFileSync(path.join(root, 'challenges.json'), 'utf8'));
const titles = Object.fromEntries(bank.challenges.map(c => [c.id, c.title])); const ids = bank.challenges.map(c => c.id);
const certs = [
  { id: 'NX-2026-0A1B2C3D4E5F', tier: 'bronze', holder_name: 'Ada Lovelace', issued_at: '2026-10-03T09:00:00Z', challenge_ids: ids.slice(0, 5) },
  { id: 'NX-2026-A1B2C3D4E5F6', tier: 'silver', holder_name: 'María José Núñez-García', issued_at: '2026-11-21T09:00:00Z', challenge_ids: ids.slice(0, 15) },
  { id: 'NX-2027-FFEEDDCCBBAA', tier: 'gold', holder_name: 'Dr. Bartholomew Wolfeschlegelsteinhausenbergerdorff-Smythe the Third', issued_at: '2027-01-02T09:00:00Z', challenge_ids: ids },
];
const manifest = [];
for (const c of certs) { const doc = NXCert.build(JsPDF, c, titles, { origin: 'https://gatemeld.example.test' }); const f = path.join(out, c.id + '.pdf'); fs.writeFileSync(f, Buffer.from(doc.output('arraybuffer'))); manifest.push({ file: f, cert: c, url: NXCert.verifyUrl(c.id, 'https://gatemeld.example.test') }); }
console.log(JSON.stringify(manifest));
