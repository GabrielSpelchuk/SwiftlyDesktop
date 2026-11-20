/**
 * Завантажує шрифти з Google Fonts локально, щоб десктопний застосунок
 * виглядав однаково без інтернету. Запускати вручну: npm run fonts
 */
const fs = require('node:fs/promises');
const path = require('node:path');

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

const families = [
  { query: 'Manrope:wght@400..800', prefix: 'manrope' },
  { query: 'Inter:wght@300..700', prefix: 'inter' },
];

const root = path.resolve(__dirname, '..');
const fontsDir = path.join(root, 'renderer', 'src', 'assets', 'fonts');
const cssFile = path.join(root, 'renderer', 'src', 'styles', 'fonts.css');

async function download(url, file) {
  try {
    await fs.access(file);
    return;
  } catch {
    // файлу ще немає
  }

  const response = await fetch(url, { headers: { 'User-Agent': UA } });

  if (!response.ok) {
    throw new Error(`Failed to download ${url}: ${response.status}`);
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  await fs.writeFile(file, buffer);
}

async function main() {
  await fs.mkdir(fontsDir, { recursive: true });

  const cssParts = [];

  for (const family of families) {
    const url = `https://fonts.googleapis.com/css2?family=${family.query}&display=swap`;
    const response = await fetch(url, { headers: { 'User-Agent': UA } });

    if (!response.ok) {
      throw new Error(`Failed to fetch ${url}: ${response.status}`);
    }

    const css = await response.text();
    const blocks = css.split('/*').slice(1);

    for (const block of blocks) {
      const subset = block.slice(0, block.indexOf('*/')).trim();
      const rules = block.slice(block.indexOf('*/') + 2);
      const urlMatch = rules.match(/url\((https:[^)]+\.woff2)\)/);

      if (!urlMatch) {
        continue;
      }

      const fileName = `${family.prefix}-${subset.replace(/[^a-z0-9-]/gi, '_')}.woff2`;
      await download(urlMatch[1], path.join(fontsDir, fileName));

      cssParts.push(
        rules
          .replace(urlMatch[1], `../assets/fonts/${fileName}`)
          .trim(),
      );
    }
  }

  const header = [
    '/*',
    ' * Локальні шрифти (Manrope + Inter, латиниця й кирилиця).',
    ' * Згенеровано scripts/download-fonts.js — не редагувати вручну.',
    ' */',
    '',
  ].join('\n');

  await fs.writeFile(cssFile, header + cssParts.join('\n\n') + '\n');
  console.log(`fonts.css: ${cssParts.length} @font-face rules`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
