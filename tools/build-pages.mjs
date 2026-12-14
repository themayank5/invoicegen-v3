// Builds what GitHub Pages serves into dist/pages: the website at the top, the app under app/.
// Usage: node tools/build-pages.mjs [path the site is served at, default /invoicegen-v3/]
import { execSync } from 'node:child_process';
import { copyFileSync, cpSync, rmSync } from 'node:fs';

const given = process.argv[2] || '/invoicegen-v3/';
const base = `/${given.replace(/^\/+|\/+$/g, '')}/`.replace('//', '/');
const run = (command) => execSync(command, { stdio: 'inherit' });

run(`npx ng build site --base-href ${base}`);
run(`npx ng build web --base-href ${base}app/`);

rmSync('dist/pages', { recursive: true, force: true });
cpSync('dist/site/browser', 'dist/pages', { recursive: true });
cpSync('dist/web/browser', 'dist/pages/app', { recursive: true });
// GitHub Pages shows 404.html for an address that has no file
copyFileSync('dist/pages/404/index.html', 'dist/pages/404.html');
