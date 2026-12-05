import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '../dist');

async function assertExists(relPath) {
  const full = path.join(distDir, relPath);
  try {
    await access(full);
  } catch {
    throw new Error(`Missing required build asset: dist/${relPath}`);
  }
}

async function main() {
  const manifestRaw = await readFile(path.join(distDir, 'manifest.json'), 'utf8');
  const manifest = JSON.parse(manifestRaw);

  if (manifest.manifest_version !== 3) {
    throw new Error(`Expected manifest_version 3, got ${manifest.manifest_version}`);
  }

  const required = [
    manifest.background.service_worker,
    manifest.action.default_popup,
    manifest.options_page,
    'content.js',
    'offscreen/index.html',
    'offscreen/offscreen.js',
    'popup/popup.js',
    'popup/styles.css',
    'options/options.js',
    'options/styles.css',
    'pcm-processor.js',
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon)
  ];

  for (const rel of new Set(required)) {
    await assertExists(rel);
  }

  // Verify HTML references exist
  for (const htmlRel of ['popup/index.html', 'options/index.html', 'offscreen/index.html']) {
    const html = await readFile(path.join(distDir, htmlRel), 'utf8');
    const dir = path.dirname(htmlRel);
    for (const match of html.matchAll(/(?:src|href)="(\.[^"]+)"/g)) {
      const target = path.normalize(path.join(dir, match[1]));
      await assertExists(target);
    }
  }

  console.log(`[verify-dist] OK: manifest v3 and all ${new Set(required).size} extension assets verified.`);
}

main().catch((err) => {
  console.error('[verify-dist] FAILED:', err.message);
  process.exit(1);
});
