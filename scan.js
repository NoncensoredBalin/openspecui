const f = require("fs"),
  p = require("path"),
  { safe, doc, tasks, skip } = require("./core"),
  {
    workerData: { root, search },
    parentPort,
  } = require("worker_threads");
function walk(root, visit, dir = "", strict = false) {
  for (let d of f.readdirSync(p.join(root, dir), { withFileTypes: true })) {
    if (skip.test(d.name)) continue;
    let file = dir + d.name;
    if (d.isSymbolicLink()) {
      if (strict) throw Error("Ссылка " + file);
      continue;
    }
    visit(file, d.isDirectory());
    if (d.isDirectory()) walk(root, visit, file + "/", strict);
  }
}
safe(root);
if (search) {
  let list = [root];
  walk(root, (file, d) => {
    if (d) list.push(p.join(root, file));
  });
  parentPort.postMessage(
    list.filter((dir) =>
      [".git", "openspec"].some((n) => f.existsSync(p.join(dir, n))),
    ),
  );
} else {
  let docs = [],
    items = [],
    changes = [],
    warnings = [];
  walk(root, (file, dir) => {
    if (dir && /^openspec\/changes\/(?!archive$)[^/]+$/.test(file))
      changes.push(file.split("/")[2]);
    if (!dir && /\.md$|^openspec\/config\.ya?ml$/i.test(file)) {
      docs.push(file);
      if (/^openspec\/changes\/(?!archive\/).*\/tasks.md$/i.test(file))
        try {
          let data = doc(root, file);
          const revision = require("crypto").hash("sha256", data);
          for (const t of tasks(data, file)) items.push({ ...t, revision });
        } catch (e) {
          warnings.push(e.message);
        }
    }
  });
  parentPort.postMessage({
    docs,
    items,
    changes,
    warnings,
    os: f.existsSync(safe(root, "openspec")),
  });
}
