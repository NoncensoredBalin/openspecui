const { safe, doc, save, skip } = require("./core");
const fs = require("fs"),
  { isMainThread, workerData, parentPort } = require("worker_threads");
const allowed =
  /^(?:openspec|\.agents|\.codex)\/.+\.md$|^openspec\/(?:config\.ya?ml|\.local\/store-checkout\.yaml|changes\/(?:archive\/)?[^/]+\/\.openspec\.yaml)$|^AGENTS\.md$/i;
function capture(root) {
  let data = {},
    bytes = 0;
  function visit(file) {
    let path = safe(root, file);
    if (!fs.existsSync(path)) return;
    if (fs.statSync(path).isDirectory()) {
      for (let name of fs.readdirSync(path)) {
        if (skip.test(name)) continue;
        visit(file + "/" + name);
      }
    } else if (allowed.test(file)) {
      let text = doc(root, file);
      bytes += Buffer.byteLength(text);
      if (bytes > 48 * 1024 * 1024)
        throw Error("Размер снимка превышает 48 МБ");
      data[file] = text;
    }
  }
  for (let name of ["openspec", ".agents", ".codex", "AGENTS.md"]) visit(name);
  return data;
}
function replaceMany(rows) {
  let written = [];
  try {
    for (let r of rows) {
      if (r.old === r.data) continue;
      if (doc(r.root, r.file) !== r.old) throw Error("Конфликт: " + r.file);
      if (r.data === null) fs.unlinkSync(safe(r.root, r.file));
      else save(r.root, r.file, r.old, r.data);
      written.push(r);
    }
  } catch (e) {
    let conflicts = [];
    for (let r of written.reverse()) {
      try {
        if (doc(r.root, r.file) !== r.data) throw Error();
        if (r.old === null) fs.unlinkSync(safe(r.root, r.file));
        else save(r.root, r.file, r.data, r.old);
      } catch {
        conflicts.push(r.file);
      }
    }
    throw Error(
      e.message +
        (conflicts.length
          ? " Не удалось вернуть: " + conflicts.join(", ")
          : ""),
    );
  }
}
function delta(root, before, after) {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((file) => before[file] !== after[file])
    .map((file) => {
      if (!allowed.test(file)) throw Error("Недопустимый документ снимка");
      return {
        root,
        file,
        old: after[file] ?? null,
        data: before[file] ?? null,
      };
    });
}
if (!isMainThread) parentPort.postMessage(capture(workerData));
module.exports = { capture, replaceMany, delta, allowed };
