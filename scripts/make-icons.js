/**
 * Генерує іконки застосунку без сторонніх залежностей:
 *   build/icon.png  — 512×512, для electron-builder і вікна
 *   assets/icon.png — 128×128, для діалогів
 *
 * Запуск: npm run icons
 */
const fs = require('node:fs/promises');
const path = require('node:path');
const zlib = require('node:zlib');

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);

  for (let n = 0; n < 256; n += 1) {
    let c = n;

    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }

    table[n] = c >>> 0;
  }

  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;

  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }

  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData));

  return Buffer.concat([length, typeAndData, crc]);
}

/** Малює пікселі через колбек (x, y) -> [r, g, b, a] */
function createPng(size, pixelFn) {
  const raw = Buffer.alloc((size * 4 + 1) * size);

  for (let y = 0; y < size; y += 1) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter: none

    for (let x = 0; x < size; x += 1) {
      const [r, g, b, a] = pixelFn(x, y);
      const offset = rowStart + 1 + x * 4;
      raw[offset] = r;
      raw[offset + 1] = g;
      raw[offset + 2] = b;
      raw[offset + 3] = a;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function inTriangle(px, py, a, b, c) {
  const sign = (p1, p2, p3) =>
    (p1[0] - p3[0]) * (p2[1] - p3[1]) - (p2[0] - p3[0]) * (p1[1] - p3[1]);

  const d1 = sign([px, py], a, b);
  const d2 = sign([px, py], b, c);
  const d3 = sign([px, py], c, a);
  const hasNegative = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPositive = d1 > 0 || d2 > 0 || d3 > 0;

  return !(hasNegative && hasPositive);
}

function logoPixel(size) {
  const scale = size / 512;

  const outer = [
    [256 * scale, 92 * scale],
    [456 * scale, 420 * scale],
    [56 * scale, 420 * scale],
  ];
  const inner = [
    [256 * scale, 210 * scale],
    [372 * scale, 398 * scale],
    [140 * scale, 398 * scale],
  ];

  const background = [10, 10, 10, 255];
  const amber = [245, 166, 35, 255];
  const border = 40 * scale;

  return (x, y) => {
    const inOuter = inTriangle(x + 0.5, y + 0.5, ...outer);
    const inInner = inTriangle(x + 0.5, y + 0.5, ...inner);
    const inPanel =
      x >= border &&
      x <= size - border &&
      y >= border &&
      y <= size - border;

    if (inOuter && !inInner) {
      return amber;
    }

    if (inPanel) {
      return background;
    }

    return [17, 17, 17, 255];
  };
}

async function main() {
  const root = path.resolve(__dirname, '..');

  await fs.mkdir(path.join(root, 'build'), { recursive: true });
  await fs.mkdir(path.join(root, 'assets'), { recursive: true });

  const big = createPng(512, logoPixel(512));
  const small = createPng(128, logoPixel(128));

  await fs.writeFile(path.join(root, 'build', 'icon.png'), big);
  await fs.writeFile(path.join(root, 'assets', 'icon.png'), small);

  console.log('Icons written: build/icon.png, assets/icon.png');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
