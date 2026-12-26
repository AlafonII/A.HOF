/* npm run ship -- <folder>: puts the finished tool in another site, such as the
   portfolio's public/ahof. Copies only what is served; nothing needs editing there. */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const to = process.argv[2];
if (!to || !existsSync(to)) { console.error('npm run ship -- <folder that exists>'); process.exit(1); }
rmSync(join(to, 'fonts'), { recursive: true, force: true }); mkdirSync(join(to, 'fonts'));
for (const f of ['app.js', 'stage3d.js', 'styles.css', 'fonts', 'film']) cpSync(f, join(to, f), { recursive: true });
// the old version stays in this repository
writeFileSync(join(to, 'index.html'), readFileSync('index.html', 'utf8').replace(/\s*<p(?: class="old")?><a href="classic\/index\.html">[^<]*<\/a><\/p>/g, ''));
