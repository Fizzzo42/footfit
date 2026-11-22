# Dude design CLI (option B: "Let Dude design it")

This CLI turns a `footfit-brief.json` into a premium custom design. The brief is exported from the app and holds numbers only: no photos, videos or frames. The CLI uses FootFit's own generator with the premium features switched on, plus hand-tuned recipes for each shoe type. It runs locally in Node, and nothing is uploaded anywhere.

    node scripts/dude_design/cli.mjs footfit-brief.json                 # type/side/wishes from the brief
    node scripts/dude_design/cli.mjs footfit-brief.json --side R --type slide --wishes "soft, summer"
    node scripts/dude_design/cli.mjs footfit-brief.json --style '{"upperPattern":"waves","soleThickness":10}'
    node scripts/dude_design/cli.mjs --demo                             # EU41 synthetic foot: slide + sneaker

Options: `--out <dir>` (default samples/dude), `--name <base>`, `--recipe <key>`, `--no-renders`.

### Office / premium recipes (`--recipe`)

    node scripts/dude_design/cli.mjs brief.json --recipe slide-ligne    # A: wide single band, fine ribs + edge seam
    node scripts/dude_design/cli.mjs brief.json --recipe slide-tressa   # B: woven-look crossover (top band runs over the other)
    node scripts/dude_design/cli.mjs brief.json --recipe mule-pietra    # C: closed-front mule, moc-style double apron seam

All three share a slim, clean sole (`silhouette: sleek`, 10 mm + 6 mm drop, `soleSmooth` outline, welt line + outsole split line,
gyroid pods inside but no windows) and are built to print **sole-down without supports**: flat outsole (no toe spring, no heel bevel)
and the printable `ridge` roof (no strap ceiling flatter than 32° from horizontal). Textures are 0.6 mm deep and only cut the outer skin.
The wish rule `office/büro/work/premium/elegant` maps any recipe to the same clean look.

Helpers: `node scripts/dude_design/slice.mjs <dir>` (OrcaSlicer CLI check → `<dir>/slicing.json`) and
`node scripts/dude_design/contact-sheet.mjs <dir> <out.png> <title> name:Label:sub …` (compare variants).

Note: the new generator options (`straps: wide|crossover|mule`, `strapTexture: rib|woven|apron`, `soleSmooth`, `premium.welt`) live in
`src/core/shoe.js`. The live app only rebuilds them from a `.footfit-design.json` after the next deploy; the `.3mf` import works today.

## What it does

1. **Validates the brief:** the format, a sanity check of the foot model, and a check that nothing in it looks like media.
2. **Picks the recipe and applies your wishes:**
   - It takes the recipe for the requested type from `recipes.mjs` and merges in any style overrides.
   - It then maps the free-text wishes to design tweaks using EN/DE keywords: soft/weich, firm, roomy/breit, minimal/barfuss, chunky, grip/trail, breathable, closed/warm, sleek and others.
   - The report lists every rule it applied.
3. **Builds the shoe on the fitted last from the brief, including the fit-test adjustments (`adjust`):**
   - The fit is the same as in the app.
   - The recipe only changes the styling and the midsole structure.
4. **Adds the premium features:**
   - gyroid TPU midsole pods in the heel and forefoot, with a sheet thickness that follows the cushioning map;
   - pointed 45° side windows that show the gyroid and print without supports;
   - on closed types, sculpted heel-counter ribs, a counter cup and a toe rand;
   - finer voronoi/scales uppers.
5. **Checks the result:** the mesh must be watertight, be one solid and fit the X2D bed. It also computes the clearance map for each zone.
6. **Writes these files for each side:**
   - `<name>_<side>.3mf`;
   - `<name>_<side>_zones.3mf`, with Bambu modifier parts that set a gyroid infill for each zone;
   - `.stl`;
   - `<name>_<side>.footfit-design.json`;
   - the renders `_iso.png`, `_medial.png`, `_back.png` and `_sole.png`, plus `_clearance.png`;
   - `<name>_report.md` and `<name>_report.json`.

## Getting it back into the app

In the app, go to **Pick a shoe → "Import design from Dude"** and load one of these:
- **The `.footfit-design.json` (recommended):** the app rebuilds the design on your stored foot and shows the exact clearance map.
- **The `.3mf` or `.stl`:** the app shows it on your foot with an approximate clearance check.

Then download the print files as usual.

## Honest limits

- Dude's designs use the same fit engine as the app. "Premium" here means structure and styling, not a better fit. The fit still depends on the scan quality and the PLA fit test.
- A build takes about 40 s per shoe and produces 0.8–0.85 M triangles, which Bambu Studio and OrcaSlicer handle fine.
- Wish parsing is keyword-based. For anything specific, write it in chat and Dude adjusts `--style`.
