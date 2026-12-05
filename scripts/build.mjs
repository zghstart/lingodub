import { build, context } from 'esbuild';
import { cp, mkdir, rm, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const isWatch = process.argv.includes('--watch');

const commonOptions = {
  bundle: true,
  sourcemap: isWatch ? 'inline' : false,
  minify: !isWatch,
  target: 'chrome120',
  logLevel: 'info'
};

const entryConfigs = [
  {
    entryPoints: [path.join(rootDir, 'src/background/index.ts')],
    outfile: path.join(distDir, 'background.js'),
    format: 'esm'
  },
  {
    entryPoints: [path.join(rootDir, 'src/offscreen/index.ts')],
    outfile: path.join(distDir, 'offscreen/offscreen.js'),
    format: 'esm'
  },
  {
    entryPoints: [path.join(rootDir, 'src/content/index.ts')],
    outfile: path.join(distDir, 'content.js'),
    format: 'iife'
  },
  {
    entryPoints: [path.join(rootDir, 'src/popup/index.ts')],
    outfile: path.join(distDir, 'popup/popup.js'),
    format: 'esm'
  },
  {
    entryPoints: [path.join(rootDir, 'src/options/index.ts')],
    outfile: path.join(distDir, 'options/options.js'),
    format: 'esm'
  },
  {
    entryPoints: [path.join(rootDir, 'src/offscreen/pcm-processor.ts')],
    outfile: path.join(distDir, 'pcm-processor.js'),
    format: 'iife'
  }
];

async function copyStaticAssets() {
  await mkdir(distDir, { recursive: true });
  await cp(path.join(rootDir, 'public'), distDir, { recursive: true });

  // Copy HTML & CSS files for popup, options, offscreen
  const staticPages = [
    ['src/popup/index.html', 'popup/index.html'],
    ['src/popup/styles.css', 'popup/styles.css'],
    ['src/options/index.html', 'options/index.html'],
    ['src/options/styles.css', 'options/styles.css'],
    ['src/offscreen/index.html', 'offscreen/index.html']
  ];

  for (const [srcRel, dstRel] of staticPages) {
    const dstPath = path.join(distDir, dstRel);
    await mkdir(path.dirname(dstPath), { recursive: true });
    await cp(path.join(rootDir, srcRel), dstPath);
  }

  // Sync package.json version into dist/manifest.json
  const pkg = JSON.parse(await readFile(path.join(rootDir, 'package.json'), 'utf8'));
  const manifestPath = path.join(distDir, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  manifest.version = pkg.version;
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
}

async function run() {
  await rm(distDir, { recursive: true, force: true });
  await copyStaticAssets();

  if (isWatch) {
    const contexts = await Promise.all(
      entryConfigs.map((cfg) => context({ ...commonOptions, ...cfg }))
    );
    await Promise.all(contexts.map((ctx) => ctx.watch()));
    console.log('[lingodub] Watching for changes...');
  } else {
    await Promise.all(
      entryConfigs.map((cfg) => build({ ...commonOptions, ...cfg }))
    );
    console.log('[lingodub] Build complete -> dist/');
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
