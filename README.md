# GateMeld by Nodexi — Free Online & Offline PWA Digital Logic Simulator

[![Live App](https://img.shields.io/badge/Launch-gatemeld.com%2Fsimulator-2563EB)](https://gatemeld.com/simulator)
[![Challenges](https://img.shields.io/badge/40_Challenges-gatemeld.com%2Fchallenges-16A34A)](https://gatemeld.com/challenges)
[![Companion](https://img.shields.io/badge/Analog_SPICE-nodesimapp.com-059669)](https://www.nodesimapp.com)

**GateMeld** ([gatemeld.com](https://gatemeld.com/)) is a free, zero-login, browser-native and offline-installable Progressive Web App (PWA) digital logic circuit simulator, Karnaugh Map minimizer, HDL + testbench generator, and automated classroom judge built by **Nodexi**.

**[Open Simulator](https://gatemeld.com/simulator)** · **[40 Logic Challenges](https://gatemeld.com/challenges)** · **[K-Map Solver (2–5 Vars)](https://gatemeld.com/kmap)** · **[Boolean Expression Builder](https://gatemeld.com/boolean-algebra-truth-table)** · **[Verilog/SV/VHDL Testbenches](https://gatemeld.com/verilog-testbench-generator)** · **[Logisim Alternative](https://gatemeld.com/logisim-alternative)** · **[CircuitVerse Alternative](https://gatemeld.com/circuitverse-alternative)** · **[Learn Logic Gates](https://gatemeld.com/learn)**

---

## Key Capabilities

- **Instant Browser + Offline PWA**: Runs without Java installation or sign-up in Chrome, Edge, Firefox, and Safari across Windows, macOS, Linux, ChromeOS, Android, and iOS; installable via Service Worker (`sw.js`) for zero-internet university labs.
- **Full Digital Logic Palette (`gates.js`, `subcircuit.js`)**: IEEE/ANSI primitives (`AND`, `OR`, `NOT`, `NAND`, `NOR`, `XOR`, `XNOR`, 3/4-input gates), edge-triggered flip-flops (`SR_FF`, `D_FF`, `JK_FF`, `T_FF`), MSI blocks (`HADD`, `FADD`, `ADD2`, `SUB2`, `ALU1`, `MUX2`/`MUX4`, `DEMUX2`/`DEMUX4`, `DEC2`/`DEC3`, `ENC4`, `PRIO4`, `COMP1`/`COMP2`, `PAR4`, `BIN2HEX`, `SEG7`), **4/8/16-bit buses** (`BUS`/`SPLIT`), and **Custom Subcircuit / IC Packaging**.
- **2–5 Variable K-Map Solver & Boolean Parser**: Quine-McCluskey SOP/POS minimization with don't-care (`X`) cells, direct gate synthesis via `/simulator?expr=...`, live Truth Table export (CSV / LaTeX), and one-click Classroom Lab creation (`?custom=`).
- **9-Language Code + Auto Testbench Generator**: Exports clean **Verilog** (`+ circuit_tb.v`), **SystemVerilog** (`+ circuit_tb.sv`), **VHDL** (`+ circuit_tb.vhd`), **Arduino (`.ino`)**, **C**, **C++**, **Python**, **JavaScript**, and **JSON**.
- **40 Automated Challenges & Share Links**: Client-side multi-vector verification (`10 Easy`, `12 Medium`, `18 Hard`), step-by-step clock waveform tracing, sharable zero-login `#circuit=` URLs, optional leaderboard rankings (`/leaderboard`), and QR-verified PDF certificates.
- **Companion Analog Simulator**: Need RLC transients, AC sweeps, op-amps, or BJT/MOSFET SPICE simulation? Use Nodexi's companion MIT-licensed simulator **[NodeSim](https://www.nodesimapp.com)** (`ngspice` WebAssembly).

---

## Local Development & Verification

```bash
npm run check          # static checks (JS syntax, internal links, SEO tags, gates.js SHA-256 lock)
npm test               # engine, boolparser, expr, circuit, subcircuit, deeplink, challenges, codegen & build tests
npm run build          # -> dist/ (NOINDEX build unless SITE_URL is set)
SITE_URL=https://gatemeld.com npm run build:prod
npm run test:ui        # Playwright Chromium suites (smoke, touch, deeplink, export, feedback, leaks)
```

Docs: [`docs/DEPLOY.md`](docs/DEPLOY.md) · [`docs/SECURITY.md`](docs/SECURITY.md) · [`docs/FEEDBACK_SETUP.md`](docs/FEEDBACK_SETUP.md) · [`docs/PRE_LAUNCH_AUDIT.md`](docs/PRE_LAUNCH_AUDIT.md) · [`docs/MANUAL_TEST_CHECKLIST.md`](docs/MANUAL_TEST_CHECKLIST.md).

> Note: `gates.js` is the core simulation engine locked by `tests/gates.sha256` — preserve its SHA-256 checksum during UI or feature changes.

