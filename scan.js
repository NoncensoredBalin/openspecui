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
  const outlines = {};
  for (const name of changes) {
    if (!/^[a-z][a-z0-9-]{0,99}$/.test(name) || name === "constructor")
      continue;
    try {
      const { files, version, revision, content } = require("./flow").snapshot(
        root,
        name,
      );
      outlines[name] = {
        content,
        version,
        revision,
        proposal: !!files["proposal.md"],
        title: files["proposal.md"]?.match(/^#\s+(.+)$/m)?.[1]?.slice(0, 120),
      };
    } catch (error) {
      warnings.push(error.message);
    }
  }
  const suggestions = [];
  if (docs.includes("openspec/recommendations.md"))
    try {
      for (const line of doc(root, "openspec/recommendations.md").split(
        /\r?\n/,
      )) {
        const text = line.match(/^[-*] (.+)/)?.[1]?.trim();
        if (text && text.length < 2400 && !suggestions.includes(text))
          suggestions.push(text);
      }
    } catch (error) {
      warnings.push(error.message);
    }
  parentPort.postMessage({
    outlines,
    suggestions,
    docs,
    items,
    changes,
    warnings,
    os: f.existsSync(safe(root, "openspec")),
  });
}
