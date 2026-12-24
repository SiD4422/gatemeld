# Vendored third-party code

| File | Package | Version | License | Source |
|---|---|---|---|---|
| `jspdf.umd.min.js` | jsPDF | 2.5.1 | MIT (`jspdf.LICENSE.txt`) | `npm pack jspdf@2.5.1` → `package/dist/jspdf.umd.min.js` |
| `supabase.js` | @supabase/supabase-js | 2.118.0 | MIT (`supabase-js.LICENSE.txt`) | `npm pack @supabase/supabase-js@2.118.0` → `package/dist/umd/supabase.js` |

SHA-256 of `jspdf.umd.min.js`: `98ccf17aa10c20bb1301762618fcc9b6ab3a4e7f26b6071d64d0b41154df3875`

Used only by the PDF export in `export.js`. It is served from this site (no third-party script at runtime).
To update: `npm pack jspdf@<version>`, copy `dist/jspdf.umd.min.js` and `LICENSE`, update the version and hash above.

| `qrcode.js` | qrcode-generator | 2.0.4 | MIT (header of the file) | `npm pack qrcode-generator@2.0.4` → `package/dist/qrcode.js` |

SHA-256 of `supabase.js`: `ee3be8de192b97cb1d73d1e95d6b82bb1f6b658c0f97c4ef757fc331996ed3d3`
Used only when cloud accounts are configured (`cloud.js`); loaded from this site, no third-party script.

SHA-256 of `qrcode.js`: `79ec86f82856005b1c887905cfccfcfbec3821ca61c7fd5a952faa5f778f791c`
Used only to draw the verification QR code on certificates (`cert.js`); loaded on demand from this site.
