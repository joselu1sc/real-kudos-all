// Store screenshots (1280×800 PNG) from the real bar, popup and CSS, with made-up athletes.
// Usage: npm run screenshots  → store/screenshots/*.png
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const OUT = resolve('store/screenshots');
const TMP = resolve('.shots');
rmSync(TMP, { recursive: true, force: true });
mkdirSync(TMP, { recursive: true });
mkdirSync(OUT, { recursive: true });

const common = { bundle: true, format: 'iife', target: ['chrome120'], logLevel: 'warning' };
await build({ ...common, entryPoints: ['scripts/shots/bar-scene.ts'], outfile: join(TMP, 'bar-scene.js') });
await build({ ...common, entryPoints: ['scripts/shots/chrome-stub.ts'], outfile: join(TMP, 'chrome-stub.js') });
await build({ ...common, entryPoints: ['src/popup.ts'], outfile: join(TMP, 'popup.js') });
for (const f of ['content.css', 'popup.css']) copyFileSync(join('static', f), join(TMP, f));
writeFileSync(
  join(TMP, 'popup.html'),
  readFileSync('static/popup.html', 'utf8').replace('<script src="popup.js">', '<script src="chrome-stub.js"></script><script src="popup.js">'),
);

const PAGE_CSS = `
  body { margin: 0; background: #f3f4f6; font-family: system-ui, "Segoe UI", Roboto, sans-serif; color: #1f2937; }
  header.top { height: 56px; background: #fff; border-bottom: 1px solid #e5e7eb; display: flex; align-items: center; padding: 0 32px; font-weight: 700; color: #6b7280; gap: 28px; }
  header.top span { font-weight: 500; }
  .wrap { display: grid; grid-template-columns: 250px 640px 250px; gap: 24px; justify-content: center; padding-top: 24px; }
  .side { background: #fff; border-radius: 8px; height: 280px; border: 1px solid #e5e7eb; }
  .card { background: #fff; border: 1px solid #e5e7eb; border-radius: 8px; padding: 16px; margin-bottom: 16px; }
  .who { display: flex; gap: 12px; align-items: center; }
  .who div { display: flex; flex-direction: column; } .when { font-size: 12px; color: #6b7280; }
  .avatar { width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; color: #fff; font-weight: 700; font-size: 14px; }
  .a0{background:#2563eb}.a1{background:#059669}.a2{background:#7c3aed}.a3{background:#db2777}.a4{background:#0891b2}.a5{background:#65a30d}
  h3 { margin: 12px 0 4px; font-size: 18px; } .stats { margin: 0 0 12px; color: #374151; font-size: 14px; }
  .map { height: 150px; border-radius: 6px; background: linear-gradient(135deg,#dbeafe,#e0f2fe 40%,#dcfce7); }
  .m1 { background: linear-gradient(160deg,#fef3c7,#e0f2fe 60%,#ede9fe); } .m2 { background: linear-gradient(120deg,#dcfce7,#f1f5f9 50%,#dbeafe); }
  .foot { display: flex; align-items: center; gap: 10px; margin-top: 10px; font-size: 13px; color: #4b5563; }
  .kudo { border: 1px solid #d1d5db; background: #fff; border-radius: 4px; width: 36px; height: 32px; color: #6b7280; display: grid; place-items: center; }
  .shade { position: fixed; inset: 0; background: rgba(17,24,39,.35); z-index: 50; }
  iframe.popup { position: fixed; top: 12px; right: 24px; width: 380px; height: 640px; border: 0; border-radius: 8px; box-shadow: 0 12px 40px rgba(0,0,0,.35); background: #fff; z-index: 60; }
`;
const page = (body, script) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<link rel="stylesheet" href="content.css"><style>${PAGE_CSS}</style></head><body>
<header class="top">Dashboard <span>Feed</span> <span>Training</span> <span>Explore</span></header>
<div class="wrap"><aside class="side"></aside><main><div class="feed"></div></main><aside class="side"></aside></div>
${body}${script ? `<script src="${script}"></script>` : ''}</body></html>`;

writeFileSync(join(TMP, 'feed.html'), page('', 'bar-scene.js'));
writeFileSync(join(TMP, 'popup-scene.html'), page('<div class="shade"></div><iframe class="popup" src="popup.html"></iframe>', 'bar-scene.js'));

const browser = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((p) => existsSync(p));
if (!browser) throw new Error('Chrome or Edge not found');

const shots = [
  ['1-pending-bar', 'feed.html#ready'],
  ['2-sending', 'feed.html#sending'],
  ['3-hourly-limit', 'feed.html#limit'],
  ['4-settings', 'feed.html#settings'],
  ['5-popup', 'popup-scene.html#ready'],
];
const profile = mkdtempSync(join(tmpdir(), 'rka-shots-'));
for (const [name, file] of shots) {
  const out = join(OUT, `${name}.png`);
  execFileSync(browser, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files',
    `--user-data-dir=${profile}`, '--window-size=1280,800', '--virtual-time-budget=4000',
    `--screenshot=${out}`, pathToFileURL(join(TMP, file.split('#')[0])).href + '#' + file.split('#')[1],
  ], { stdio: 'ignore' });
  console.log('wrote', out);
}
rmSync(profile, { recursive: true, force: true });
