// Builds dist/ and one zip per store (identical contents: the same package works on Chrome and Edge).
import { build } from 'esbuild';
import { zipSync } from 'fflate';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const NAME = 'real-kudos-all';
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
rmSync('dist', { recursive: true, force: true });
mkdirSync('dist', { recursive: true });

for (const entry of ['content', 'popup', 'background']) {
  await build({
    entryPoints: [`src/${entry}.ts`],
    outfile: `dist/${entry}.js`,
    bundle: true,
    format: 'iife',
    target: ['chrome120'],
    minify: false, // readable code makes store review easier
    legalComments: 'none',
    logLevel: 'warning',
  });
}

cpSync('static', 'dist', { recursive: true });
const manifest = JSON.parse(readFileSync('static/manifest.json', 'utf8'));
manifest.version = pkg.version;
writeFileSync('dist/manifest.json', JSON.stringify(manifest, null, 2) + '\n');

function files(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}
const entries = {};
for (const f of files('dist')) entries[relative('dist', f).split('\\').join('/')] = readFileSync(f);
const zip = zipSync(entries, { level: 9, mtime: new Date('2026-01-01') });

mkdirSync('release', { recursive: true });
for (const store of ['chrome', 'edge']) {
  const out = `release/${NAME}-${store}-${pkg.version}.zip`;
  writeFileSync(out, zip);
  console.log(`wrote ${out} (${zip.length} bytes, ${Object.keys(entries).length} files)`);
}
