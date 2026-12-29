# FootFit

Scan your feet with your phone and design custom-fitted, 3D-printable shoes built from your actual foot shape. Everything runs in your browser; scan photos are never uploaded.

**Live:** https://footfit.coolsolutions.ch · Part of the AI projects on [CoolSolutions.ch](https://coolsolutions.ch) · This repository is the source of truth.

## Setup & Secrets

No secrets, environment variables or databases are needed. The only Worker binding is `ASSETS` (Static Assets). Deploying needs a Cloudflare account (`npx wrangler login`). Scans are processed only in the browser.

## Build & deploy

```bash
npm install
npm test
npm run build          # -> dist/
npx wrangler deploy
```

## Project notes

FootFit is a client-side web app: it measures your feet and generates custom-fitted, 3D-printable shoes in Roamr TPU Air for a Bambu X2D.
- Everything runs in the browser.
- The Worker only serves static files: GET/HEAD only, 405 for anything else, a strict CSP and no tracking.

### The flow (5 steps)

1. **Scan.** Choose one method:
   - **guided live scan (recommended)**, Face-ID-style: a short illustrated intro (sheet against the wall → stand on it → circle around), then a full-screen camera view with the sheet outlined live, a ring of viewpoints (top, inner side, inner toes, toes, outer toes, outer side) that fills green as sharp, well-framed frames are captured, one hint at a time ("move around to the toes", "hold steady", "too dark", "keep all 4 corners in view", "slide your heel back to the wall"…), a progress %, a tick per finished viewpoint, then an optional side profile. Quality gates per frame: light, sheet found/cut off, sheet outline consistent (not hidden by the leg), blur, fast motion, camera height/angle, foot on the sheet with heel at the wall and toes inside. iPhone: prefers the plain main lens ("Back Camera") over the auto-switching virtual multi-lens camera; asks for motion permission on the start tap (used for "hold steady"/"point down" hints only);
   - an uploaded guided video (top view plus an optional side view) on an A4 or Letter sheet;
   - two photos;
   - a 3D-scan import (OBJ, PLY or STL);
   - manual entry.
2. **Check foot.** You see a 3D view, the size and a scan-quality score (the sheet and foot are found in N of M frames). You can retake or fix any measurement.
3. **Pick a shoe.** There are 48 original styles in 8 types, with type filters.
4. **Customize.** The basics are fit, cushioning, toe room and sole thickness. Everything else is under "Advanced".
5. **Print.**
   - The build shows staged progress. You then get a watertight/bed check, a 3MF, a zoned 3MF with Bambu modifiers, an STL and a per-zone clearance map.
   - Print the PLA fit test first, then give feedback per zone. The feedback adjusts the last.

### Privacy (hard rules)

- Photos and videos are processed in memory only, in a Web Worker that is terminated afterwards.
- They are never uploaded and never stored. Nothing goes to IndexedDB, Cache, OPFS or localStorage.
- Only derived numbers are saved: the foot model, measurements, designs and feedback.
- The app has a privacy notice, a privacy page and "delete all".
- Tests check all of this: the requests made, storage contents and the live media count.

### Two ways to get your design

**A · Design it yourself in the app (default).** It is instant and runs fully on your device. You get presets, remixes and the options.

**B · "Let Dude design it".**
1. Go to Pick a shoe → *Let Dude design it*. Choose the type, the foot and your wishes, then download `footfit-brief.json`.
   - The brief contains only numbers: the fitted foot model, measurements L/R, fit adjustments, fit-test feedback per zone, the requested type/style/wishes, units and the app version.
   - It contains no photos, videos or frames. A media check enforces this (`src/core/brief.js`, tested).
2. Send the file to Dude (your Grok Bot) in chat. The app itself never sends anything and calls no AI service.
3. Dude runs `node scripts/dude_design/cli.mjs footfit-brief.json`. See `scripts/dude_design/README.md` for details. This produces:
   - a premium design: gyroid TPU midsole pods (heel and forefoot) with support-free side windows, sculpted midsole "strata" grooves, heel-counter ribs and cup, a toe rand, and finer uppers;
   - a zoned 3MF, a plain 3MF, an STL and `*.footfit-design.json`;
   - renders, a cutaway, a clearance map and a report.
4. In the app, go to Pick a shoe → *Import design from Dude*:
   - **`.footfit-design.json`:** the app rebuilds it locally on your stored foot. The clearance map is exact.
   - **`.3mf` from FootFit/Dude:** the app undoes the bed placement using embedded frame metadata and measures clearance against the mesh. The result is approximate, about ±0.5 mm.
   - **Plain `.stl`:** you get the preview and printability checks only.

**Honest comparison:**
- The fit is the same in A and B. Both use the same last, the same fit-test adjustments and the same clearance check.
- B is about styling and midsole structure, not about a better fit. The fit still depends on scan quality and the PLA fit test.
- B is slower (it goes through chat) and produces heavier files: about 0.6–0.85 M triangles versus about 0.12–0.2 M.

### Development

    npm install
    node --test test/*.test.mjs        # unit tests
    node scripts/build.mjs             # -> dist/
    node test/e2e/flow.mjs             # full journey incl. Dude brief/import + privacy audit (headless Chrome)
    node test/e2e/smoke.mjs; node test/e2e/scan.mjs   # video/photo on fixtures, guided live scan on the orbit clip
    node scripts/gen-orbit.mjs                       # synthetic 'circle around the foot' fake-camera clip -> test/fixtures/orbit/
    node scripts/guided-shots.mjs [y4m] [en|de]      # guided live scan screenshots -> screens/
    node scripts/gen-thumbs.mjs        # preset thumbnails + samples/previews/presets_contact_sheet.png
    node scripts/gen-samples.mjs <type>  # EU41 samples (one process per type)
    node scripts/ux-shots.mjs <label>  # 390x844 + desktop screenshots -> samples/ux/<label>/
    node scripts/dude_design/cli.mjs --demo

Print settings for Roamr TPU Air, starting points:
- 240 °C at 83 % flow. Use 230 °C at 90 % for firmer, 250 °C at 70 % for softer.
- Bed 35–50 °C with a release agent on textured PEI.
- Fan 100 %, 30–60 mm/s, retraction off.
- Dry the filament at 70–80 °C for 4–6 h.

## Testing & CI

```bash
npm ci
npm test          # syntax check, build, unit tests, browser tests
npm run test:unit # unit tests only
```

The browser tests (`test/e2e/run.mjs`) need `ffmpeg` and Google Chrome (or set `CHROME_PATH`). They generate synthetic fixtures in `test/fixtures/`, walk every page on desktop and mobile, run the full design flow and the photo, video and live scans, and fail on any console error or privacy-audit violation.

GitHub Actions (`.github/workflows/ci.yml`) runs these checks on every push to `main` and every pull request. No secrets are needed. Dependabot (`.github/dependabot.yml`) checks for updates monthly, groups minor and patch updates into one PR and keeps major updates separate.
