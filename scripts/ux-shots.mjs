// Captures the main screens on an iPhone-sized (390x844) and a desktop viewport into samples/ux/<label>/.
// usage: node scripts/ux-shots.mjs <label> [baseURL]
import fs from 'node:fs';
import { start } from './serve.mjs';
import { launch } from '../test/e2e/lib.mjs';
const label = process.argv[2] || 'now', base = process.argv[3];
const srv = base ? null : await start(); const o = base || 'http://127.0.0.1:8787';
const steps = JSON.parse(process.env.UX_STEPS || 'null');
for (const mobile of [true, false]) {
  const dir = `samples/ux/${label}/${mobile ? 'mobile' : 'desktop'}`; fs.mkdirSync(dir, { recursive: true });
  const { browser, page, errors } = await launch({ mobile });
  const shot = async (n) => { await page.waitForTimeout(700); await page.screenshot({ path: `${dir}/${n}.png`, fullPage: false }); };
  const tryc = async (sel) => { const e = await page.$(sel); if (e) await e.click(); return !!e; };
  await page.goto(o + '/'); await shot('01-home');
  if (await page.$('input[name=name]')) { await page.fill('input[name=name]', 'Fizzzo'); await page.click('form button.primary'); }
  await shot('02-profile');
  await page.goto(o + '/#/scan/R'); await shot('03-privacy-gate'); await tryc('#accept-privacy'); await shot('04-scan-methods');
  await tryc('#m-video'); await shot('05-video-guide');
  await page.goto(o + '/#/profile'); await page.goto(o + '/#/scan/R'); await tryc('#accept-privacy'); await tryc('#m-import');
  await page.setInputFiles('#mesh-file', 'test/fixtures/scan3d/foot_R.obj'); await page.waitForSelector('#scan-ok, #scan-error', { timeout: 120000 }); await shot('06-foot-check');
  const after = !!(await page.goto(o + '/#/pick').then(() => page.waitForTimeout(800)).then(() => page.$('.filter')));
  if (after) { await page.waitForTimeout(1200); await shot('07a-pick'); await tryc('.preset[data-id="daily-sneaker"]'); await page.waitForTimeout(600); await shot('07-design'); }
  else { await page.goto(o + '/#/design'); await page.waitForTimeout(1200); await shot('07-design'); }
  await tryc('#build'); await page.waitForTimeout(2500); await shot('08-building');
  await page.waitForSelector('#validation', { state: 'attached', timeout: 300000 }); await page.waitForTimeout(1500); await shot('09-result');
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await shot('10-result-bottom');
  await page.goto(o + '/#/fittest'); await shot('11-fittest');
  if (after) { await page.goto(o + '/#/dude'); await shot('12-dude'); await page.goto(o + '/#/import-design'); await shot('13-import'); await page.goto(o + '/#/scan/R'); await tryc('#m-video'); await page.waitForTimeout(1200); await shot('05b-video-guide-anim'); }
  console.log(dir, 'errors', errors.length); await browser.close();
}
if (srv) srv.close();
