import { start } from '../../scripts/serve.mjs';
import { CI_MODE, outFile, originOf, launch, auditRequests, storageAudit } from './lib.mjs';
const srv = await start(); const origin = originOf(srv);
const { browser, page, requests, errors } = await launch();
const shot = (n) => CI_MODE && !n.startsWith('fail') ? null : page.screenshot({ path: `scratch/shots/smoke-${n}-${Date.now() % 100000}.png`, fullPage: true });
try {
  await page.goto(origin + '/'); await page.waitForSelector('form input[name=name]'); await shot('home');
  await page.fill('input[name=name]', 'Fizzzo'); await page.click('form button.primary'); await page.waitForSelector('text=Fizzzo'); await shot('profile');
  await page.click('a[href="#/scan/R"]'); await page.waitForSelector('#accept-privacy'); await shot('gate'); await page.click('#accept-privacy');
  await page.click('#m-manual'); await page.fill('input[name=f_length]', '262'); await page.fill('input[name=f_ballWidth]', '101'); await page.click('form button.primary');
  await page.waitForSelector('#foot-viewer canvas', { timeout: 60000 }); await page.waitForTimeout(1500); await shot('foot');
  await page.goto(origin + '/#/pick'); await page.waitForSelector('.preset img'); await shot('pick'); await page.click('.preset[data-id="daily-sneaker"]'); await page.waitForSelector('#build'); await page.waitForTimeout(800); await shot('design');
  const t0 = Date.now(); await page.click('#build'); await page.waitForSelector('#validation', { state: 'attached', timeout: 240000 }); console.log('build s', (Date.now() - t0) / 1000);
  await page.waitForTimeout(2000); await shot('built');
  console.log('validation:', await page.textContent('#validation'));
  console.log('clearance:', (await page.textContent('#clearance-table')).slice(0, 400));
  console.log('storage', await storageAudit(page));
  console.log('audit', auditRequests(requests, origin));
} catch (e) { process.exitCode = 1; console.log('FAIL', e.message.split('\n')[0]); await shot('fail'); console.log((await page.textContent('main')).slice(0, 600)); } finally { console.log('errors', errors); if (errors.length) process.exitCode = 1; await browser.close(); srv.close(); }
