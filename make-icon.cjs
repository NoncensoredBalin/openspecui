// Original vector geometry of the SpecManager mark. BGRA DIBs for Windows.
const fs = require("node:fs");
const sizes = [16, 24, 32, 48, 64, 128, 256];
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(sizes.length, 4);
const pieces = [head];
let offset = head.length;
const strokes = [
  [36, 31, 17, 50],
  [17, 50, 36, 69],
  [64, 31, 83, 50],
  [83, 50, 64, 69],
  [55, 22, 45, 78],
];
function inside(x, y) {
  if (
    Math.hypot(
      Math.max(0, Math.abs(x - 50) - 27),
      Math.max(0, Math.abs(y - 50) - 27),
    ) > 21
  )
    return null;
  for (const [a, b, c, d] of strokes) {
    const dx = c - a,
      dy = d - b,
      t = Math.max(
        0,
        Math.min(1, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy)),
      );
    if (Math.hypot(x - a - t * dx, y - b - t * dy) < 4) return [37, 31, 10];
  }
  return [198, Math.round(230 - y / 4), 99];
}
sizes.forEach((n, i) => {
  const b = Buffer.alloc(40 + n * n * 4 + n * 4 * Math.ceil(n / 32)),
    pos = 6 + 16 * i;
  head[pos] = head[pos + 1] = n % 256;
  head.writeUInt16LE(1, pos + 4);
  head.writeUInt16LE(32, pos + 6);
  head.writeUInt32LE(b.length, pos + 8);
  head.writeUInt32LE(offset, pos + 12);
  b.writeUInt32LE(40);
  b.writeUInt32LE(n, 4);
  b.writeUInt32LE(2 * n, 8);
  b.writeUInt16LE(1, 12);
  b.writeUInt16LE(32, 14);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const at = 40 + ((n - y - 1) * n + x) * 4,
        sum = [0, 0, 0];
      let alpha = 0;
      for (let j = 0; j < 4; j++)
        for (let k = 0; k < 4; k++) {
          const color = inside(
            ((x + (k + 0.5) / 4) * 100) / n,
            ((y + (j + 0.5) / 4) * 100) / n,
          );
          if (color) {
            alpha++;
            for (let c = 0; c < 3; c++) sum[c] += color[c];
          }
        }
      for (let c = 0; c < 3; c++) b[at + c] = Math.round(sum[c] / (alpha || 1));
      b[at + 3] = Math.round((alpha * 255) / 16);
    }
  pieces.push(b);
  offset += b.length;
});
fs.writeFileSync("specmanager.ico", Buffer.concat(pieces));
