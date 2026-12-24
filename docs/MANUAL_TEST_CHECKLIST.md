# Manual test checklist — what automation could not cover

Automated tests ran in **headless Chromium only** (desktop emulation, Chrome's multi-touch input path). They did **not** run on Safari, Firefox, or a physical phone/tablet. Please run this once before launch (≈20 minutes).

**Minimum browsers** (the UI uses `color-mix()`, CSS container queries and `:has()`): Chrome/Edge 111+, Safari 16.4+, Firefox 121+. Older browsers will render a degraded or broken layout.

## Devices
- [ ] iPhone (Safari) · [ ] Android phone (Chrome) · [ ] iPad or Android tablet · [ ] desktop Safari · [ ] desktop Firefox

## On each device
1. **Open** the home page. No horizontal scrolling; header, toolbar and canvas are usable.
2. **Menu**: open and close the navigation menu; open and close the *Components* drawer (phone/tablet).
3. **Place**: drag a component from the drawer onto the canvas *(phones: drag may feel different — also try select + Enter on a keyboard if available)*.
4. **Move**: drag a gate with one finger. It must not toggle if it is an Input.
5. **Tap an Input gate**: toggles once. Output / Simulation panel follow.
6. **Wire**: tap an output pin, then an input pin. Tap a connected input pin to remove its wire. Tap empty canvas to cancel a half-made wire.
7. **Pinch to zoom** and **two-finger drag to pan**. Starting a pinch on top of a pin or an Input must do nothing else. Use *Fit* afterwards.
8. **Undo / Redo** after a move.
9. **Truth table** tab: readable without zooming the page; scrolls inside its panel.
10. **Timing / Waveform**, **File menu** (opens, closes on outside tap), **Save**, reload, **My saved circuits → Load**.
11. **Share**: copy a link, open it in a *private* tab → you are sent to Login → *Continue as Guest* → the same circuit appears.
12. **Export** PNG, SVG, PDF: open the files; white background, readable.
13. **Code tab**: a half adder in Python/C/C++/Verilog/VHDL; a counter (flip-flops) in Python shows the "not generated" explanation, in Verilog shows code.
14. **Theme toggle** (sun/moon) and reload: choice persists.
15. **Keyboard (desktop)**: Tab through the page (skip link appears first); focus a component and press Enter; focus the canvas and use arrow keys / Delete.
16. **Browser console**: no red errors during the steps above.

## Safari-specific
- [ ] Canvas is sharp (retina), pinch does not zoom the *page*.
- [ ] Rubber-band scrolling does not fight with canvas dragging.
- [ ] `File` menu (`<details>`) and the drawer animation behave.

## After deployment (live site)
- [ ] Feedback widget: send a message (if configured) and confirm it arrives in Firestore; with airplane mode it must say *not confirmed*, never *Sent*.
- [ ] Response headers present (see `docs/DEPLOY.md`, section 4).
