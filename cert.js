/* cert.js — builds the printable certificate (landscape A4 PDF) for a certificate the SERVER has issued.
 * The id, tier, holder name and date come from the server (public.issue_certificate); this file only draws them.
 * Anyone can check an id at  verify.html?id=…  — the QR code on the PDF points there.
 *
 * Libraries: jsPDF (vendor/jspdf.umd.min.js) and qrcode-generator (vendor/qrcode.js), both loaded on demand from this site. */
(function (root) {
  'use strict';
  var TIERS = {
    bronze: { name: 'Bronze', title: 'Logic Associate',               rgb: [168, 104, 48] },
    silver: { name: 'Silver', title: 'Systems Specialist',           rgb: [102, 114, 132] },
    gold:   { name: 'Gold',   title: 'Hardware Architecture Master', rgb: [184, 134, 11] }
  };
  var LATIN1 = /^[\u0020-\u007E\u00A0-\u00FF]+$/;     /* the PDF's built-in fonts can print these characters only */

  /* challenge titles go through this so a symbol the PDF fonts cannot print never turns into garbage */
  function latin(text) {
    return String(text).replace(/\u2295/g, ' xor ').replace(/[\u2212\u2013\u2014]/g, '-').replace(/\u2026/g, '...').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"')
      .replace(/[^\u0020-\u007E\u00A0-\u00FF]/g, '?').replace(/\s+/g, ' ').trim();
  }
  function canPrintName(name) { return typeof name === 'string' && name.trim().length > 0 && LATIN1.test(name); }
  function origin() { return (typeof location !== 'undefined' && location.origin && location.origin !== 'null') ? location.origin : ''; }
  function verifyUrl(id, base) { return (base === undefined ? origin() : base).replace(/\/+$/, '') + '/verify.html?id=' + encodeURIComponent(id); }

  /* LinkedIn "Add to profile" (certification) link. Parameter names follow LinkedIn's documented add-to-profile URL;
     LinkedIn can change them — they are all in this one function. certUrl must be a public https address to be accepted. */
  function linkedinUrl(cert, base) {
    var d = new Date(cert.issued_at), t = TIERS[cert.tier] || TIERS.bronze;
    var q = [['startTask', 'CERTIFICATION_NAME'], ['name', 'GateMeld ' + t.title + ' (' + t.name + ') — Digital Logic Design'], ['organizationName', 'Nodexi'],
      ['issueYear', d.getUTCFullYear()], ['issueMonth', d.getUTCMonth() + 1], ['certUrl', verifyUrl(cert.id, base)], ['certId', cert.id]];
    return 'https://www.linkedin.com/profile/add?' + q.map(function (p) { return encodeURIComponent(p[0]) + '=' + encodeURIComponent(p[1]); }).join('&');
  }

  function qrModules(text) {
    var make = root.qrcode; if (typeof make !== 'function') throw new Error('QR library is not loaded');
    var qr = make(0, 'M'); qr.addData(text, 'Byte'); qr.make();
    var n = qr.getModuleCount(), rows = [];
    for (var r = 0; r < n; r++) { var row = []; for (var c = 0; c < n; c++) row.push(qr.isDark(r, c) ? 1 : 0); rows.push(row); }
    return rows;
  }

  /* titles: map challenge id -> title (from challenges.json). Returns the jsPDF document. */
  function build(JsPDF, cert, titles, opts) {
    opts = opts || {};
    var tier = TIERS[cert.tier]; if (!tier) throw new Error('Unknown tier');
    if (!canPrintName(cert.holder_name)) throw new Error('This name contains characters the certificate PDF cannot print.');
    var url = verifyUrl(cert.id, opts.origin), W = 297, H = 210, rgb = tier.rgb;
    var doc = new JsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: false });
    doc.setProperties({ title: 'GateMeld certificate ' + cert.id, subject: tier.title + ' (' + tier.name + ')', author: 'Nodexi', creator: 'GateMeld by Nodexi', keywords: cert.id });
    function centre(text, y, size, style, font, color) { doc.setFont(font || 'helvetica', style || 'normal'); doc.setFontSize(size); doc.setTextColor.apply(doc, color || [30, 41, 59]); doc.text(text, W / 2, y, { align: 'center' }); }

    /* frame */
    doc.setDrawColor(rgb[0], rgb[1], rgb[2]); doc.setLineWidth(1.6); doc.rect(8, 8, W - 16, H - 16);
    doc.setLineWidth(0.3); doc.rect(11.5, 11.5, W - 23, H - 23);
    doc.setFillColor(rgb[0], rgb[1], rgb[2]); doc.rect(8, 8, W - 16, 3, 'F');

    centre('GATEMELD BY NODEXI  ·  DIGITAL LOGIC DESIGN CHALLENGES', 27, 10, 'bold', 'helvetica', rgb);
    centre('Certificate of Achievement', 44, 30, 'bold', 'times');
    centre('This certifies that', 58, 12, 'normal', 'helvetica', [100, 116, 139]);

    var name = cert.holder_name.trim(), size = 34; doc.setFont('times', 'bolditalic');
    for (; size > 14; size -= 2) { doc.setFontSize(size); if (doc.getTextWidth(name) <= 215) break; }
    centre(name, 76, size, 'bolditalic', 'times');
    doc.setDrawColor(148, 163, 184); doc.setLineWidth(0.4); doc.line(W / 2 - 80, 81, W / 2 + 80, 81);

    var ids = cert.challenge_ids || [], list = ids.map(function (id) { return latin((titles && titles[id]) || id); });
    centre('has solved ' + ids.length + ' circuit design challenge' + (ids.length === 1 ? '' : 's') + ', each checked by the GateMeld simulator,', 91, 12, 'normal', 'helvetica', [51, 65, 85]);
    centre('and has reached the level of', 98, 12, 'normal', 'helvetica', [51, 65, 85]);

    var badge = tier.title.toUpperCase() + '  -  ' + tier.name.toUpperCase(); doc.setFont('helvetica', 'bold'); doc.setFontSize(15);
    var bw = Math.min(W - 60, doc.getTextWidth(badge) + 20);
    doc.setFillColor(rgb[0], rgb[1], rgb[2]); doc.roundedRect(W / 2 - bw / 2, 103, bw, 15, 3, 3, 'F');
    centre(badge, 113, 15, 'bold', 'helvetica', [255, 255, 255]);

    /* verified challenges, three columns */
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.setTextColor(rgb[0], rgb[1], rgb[2]); doc.text('VERIFIED CHALLENGES', 24, 125);
    var cols = 3, per = Math.max(1, Math.ceil(list.length / cols)), fs = per > 7 ? 7.5 : 8.5, colW = 72;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(fs); doc.setTextColor(51, 65, 85);
    list.forEach(function (t, i) { var c = Math.floor(i / per), r = i % per; var wrapped = doc.splitTextToSize('•  ' + t, colW - 3), line = wrapped[0] + (wrapped.length > 1 ? '...' : ''); doc.text(line, 24 + c * colW, 131 + r * (fs * 0.5 + 1.4)); });

    /* footer: id, date, QR */
    var qm = qrModules(url), BOX = 32, cell = BOX / (qm.length + 8), bx = W - 22 - BOX, by = H - 30 - BOX;       /* 4-module quiet zone on every side */
    doc.setFillColor(255, 255, 255); doc.rect(bx, by, BOX, BOX, 'F');
    doc.setFillColor(0, 0, 0);
    for (var r = 0; r < qm.length; r++) for (var c = 0; c < qm.length; c++) if (qm[r][c]) doc.rect(bx + (c + 4) * cell, by + (r + 4) * cell, cell + 0.02, cell + 0.02, 'F');
    var qx = bx + BOX / 2, qy = by, qsize = BOX;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7); doc.setTextColor(100, 116, 139); doc.text('Scan to verify', qx, qy + qsize + 3.5, { align: 'center' });

    var issued = new Date(cert.issued_at); var dateText = isNaN(issued) ? '' : issued.toISOString().slice(0, 10);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(30, 41, 59); doc.text('Issued', 24, H - 37); doc.text('Certificate ID', 70, H - 37);
    doc.setFont('helvetica', 'normal'); doc.text(dateText, 24, H - 31.5);
    doc.setFont('courier', 'bold'); doc.setFontSize(11); doc.text(cert.id, 70, H - 31.5);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(51, 65, 85);
    doc.text(doc.splitTextToSize('Verify this certificate at: ' + url, 150), 24, H - 24.5);
    doc.setFontSize(6.5); doc.setTextColor(100, 116, 139);
    doc.text(doc.splitTextToSize('The name is shown as entered by the certificate holder; GateMeld (Nodexi) does not verify identity. This certificate is genuine only if its ID is confirmed at the address above.', 190), 24, H - 16);
    return doc;
  }

  function loadScript(src) { return new Promise(function (ok, no) { var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = function () { no(new Error('Could not load ' + src)); }; document.head.appendChild(s); }); }
  function ensureLibs() {
    var jobs = [];
    if (!(root.jspdf && root.jspdf.jsPDF) && !root.jsPDF) jobs.push(loadScript('vendor/jspdf.umd.min.js'));
    if (typeof root.qrcode !== 'function') jobs.push(loadScript('vendor/qrcode.js'));
    return Promise.all(jobs);
  }
  function ctor() { return (root.jspdf && root.jspdf.jsPDF) || root.jsPDF; }
  function download(cert, titles, opts) {
    return ensureLibs().then(function () { var doc = build(ctor(), cert, titles, opts); doc.save('GateMeld-Certificate-' + cert.id + '.pdf'); return doc; });
  }

  var API = { TIERS: TIERS, build: build, download: download, verifyUrl: verifyUrl, linkedinUrl: linkedinUrl, qrModules: qrModules, canPrintName: canPrintName, latin: latin };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.NXCert = API;
})(typeof window !== 'undefined' ? window : globalThis);
