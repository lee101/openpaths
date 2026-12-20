import { createRequire } from 'module';
const require = createRequire('/nvme0n1-disk/code/visualbench/');
const { chromium } = require('playwright');
import fs from 'fs';
const base = process.env.BASE || 'https://openpaths.io';
const out = process.env.OUT || new URL('./shots/', import.meta.url).pathname;
const pages = (process.env.PAGES || '/,/docs,/pricing,/models,/status,/playground,/account/apikeys').split(',');
const vps = (process.env.VPS || '320x568,390x844,820x1180,1366x800,1440x900').split(',').map(s => s.split('x').map(Number));
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ executablePath: process.env.CHROME || '/home/administrator/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome' });
const report = [];
for (const [w, h] of vps) {
  const ctx = await b.newContext({ viewport: { width: w, height: h } });
  if (process.env.LOCAL_ASSETS) {
    await ctx.route(/\/assets\/[^/?]+\.(js|css)(\?.*)?$/, (route, req) => {
      const f = process.env.LOCAL_ASSETS + '/' + new URL(req.url()).pathname.split('/').pop();
      route.fulfill({ path: f, contentType: f.endsWith('.js') ? 'application/javascript' : 'text/css' });
    });
  }
  for (const p of pages) {
    const pg = await ctx.newPage();
    const errs = [];
    pg.on('console', m => m.type() === 'error' && errs.push(m.text().slice(0, 160)));
    pg.on('pageerror', e => errs.push('pageerror ' + e.message.slice(0, 160)));
    const t = Date.now();
    const r = await pg.goto(base + p, { waitUntil: 'networkidle', timeout: 45000 }).catch(e => null);
    const ms = Date.now() - t;
    const overflow = await pg.evaluate(() => document.documentElement.scrollWidth - window.innerWidth).catch(() => -1);
    const name = `${(p.replace(/\W+/g, '_') || 'root')}_${w}x${h}.png`;
    await pg.screenshot({ path: out + name, fullPage: process.env.FULL === '1' });
    report.push({ p, w, h, status: r?.status(), ms, overflow, errs });
    await pg.close();
  }
  await ctx.close();
}
await b.close();
for (const r of report) console.log(`${r.status} ${r.w}x${r.h} ${r.p} ${r.ms}ms overflow=${r.overflow}${r.errs.length ? ' ERR ' + r.errs.join(' | ') : ''}`);
