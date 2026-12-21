const f = require("fs"),
  p = require("path");
let out = [];
for (let k of Object.keys(require("./package-lock.json").packages)) {
  if (!k || !f.existsSync(k + "/package.json")) continue;
  let j = JSON.parse(f.readFileSync(k + "/package.json"));
  out.push(j.name + " " + j.version + " " + JSON.stringify(j.license));
  for (let a of f.readdirSync(k))
    if (
      /^(license|licence|notice|copyright)(\.|$)/i.test(a) &&
      f.statSync(p.join(k, a)).isFile()
    )
      out.push(f.readFileSync(p.join(k, a), "utf8"));
}
f.writeFileSync("licenses.txt", out.join("\n\n"));
