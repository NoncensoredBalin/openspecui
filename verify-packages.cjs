const fs = require("fs"),
  p = require("path"),
  crypto = require("crypto"),
  assert = require("assert/strict");
const dirs = [
  "dist/v" + require("./package.json").version + "/win-unpacked",
  ...process.argv.slice(2),
];
const files = (d) =>
  fs
    .readdirSync(d, { recursive: true })
    .filter((x) => fs.statSync(p.join(d, x)).isFile())
    .sort();
assert.equal(dirs.length, 3, "Укажите распакованные папки NSIS и ZIP");
const base = files(dirs[0]);
for (const dir of dirs.slice(1)) {
  const actual = files(dir);
  console.log(
    dir,
    actual.length,
    actual.filter((x) => !base.includes(x)).slice(0, 5),
  );
  assert.deepEqual(actual, base);
  for (const file of base) {
    const hash = (d) =>
      crypto
        .createHash("sha256")
        .update(fs.readFileSync(p.join(d, file)))
        .digest("hex");
    assert.equal(hash(dir), hash(dirs[0]), file);
  }
  console.log(base.length, "OK");
}
