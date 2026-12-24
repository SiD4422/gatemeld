/* verify.js — anyone can check a GateMeld certificate id here. The answer comes from the server's own record (public.verify_certificate). */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
  var box = $('vf-result'), raw = (new URLSearchParams(location.search).get('id') || '').trim();
  function say(kind, title, text) { box.textContent = ''; box.className = 'ch-card vf-' + kind; box.appendChild(el('h2', '', title)); if (text) box.appendChild(el('p', '', text)); }
  $('vf-input').value = raw;
  $('vf-form').addEventListener('submit', function (e) { e.preventDefault(); var v = $('vf-input').value.trim(); history.replaceState(null, '', 'verify.html?id=' + encodeURIComponent(v)); run(v); });
  function run(id) {
    if (!/^NX-\d{4}-[0-9A-Fa-f]{12}$/.test(id)) return say('bad', id ? 'That is not a valid certificate ID' : 'Enter a certificate ID', 'Certificate IDs look like NX-2026-0A1B2C3D4E5F.');
    if (!window.NXChallengesAPI || !NXChallengesAPI.available) return say('bad', 'Verification is not available on this site', 'This deployment is not connected to the GateMeld certificate service.');
    say('wait', 'Checking…');
    NXChallengesAPI.verifyCertificate(id).then(function (r) {
      if (!r || !r.valid) return say('bad', 'No certificate found', 'No certificate with this ID exists. It may have been mistyped, or the holder may have deleted their account (which removes the certificate).');
      var t = (window.NXCert && NXCert.TIERS[r.tier]) || { name: r.tier, title: '' };
      box.textContent = ''; box.className = 'ch-card vf-ok';
      box.appendChild(el('h2', '', '✓ Valid certificate'));
      var chip = el('span', 'tier-chip ' + r.tier, t.name + ' — ' + t.title);
      var dl = el('dl', 'vf-dl'); [['Holder', r.holder_name], ['Level', null], ['Issued', new Date(r.issued_at).toISOString().slice(0, 10)], ['Certificate ID', r.id]].forEach(function (p) { dl.appendChild(el('dt', '', p[0])); var dd = el('dd', p[0] === 'Certificate ID' ? 'mono' : ''); if (p[1] === null) dd.appendChild(chip); else dd.textContent = p[1]; dl.appendChild(dd); });
      box.appendChild(dl);
      box.appendChild(el('h3', '', 'Challenges the server verified (' + r.challenges.length + ')'));
      var ul = el('ul', 'vf-list'); r.challenges.forEach(function (c) { var li = el('li'); li.appendChild(document.createTextNode(c.title + ' ')); li.appendChild(el('span', 'tier-chip ' + c.tier, c.tier)); ul.appendChild(li); }); box.appendChild(ul);
      box.appendChild(el('p', 'ch-note', 'The holder\'s name is shown exactly as the holder entered it; GateMeld (by Nodexi) does not verify anyone\'s identity. This page confirms that the certificate exists and that these challenges were checked by the GateMeld server.'));
    }, function (e) { say('bad', 'Could not check right now', e.code === 'offline' ? 'You appear to be offline.' : 'Please try again in a moment.'); });
  }
  run(raw);
})();
