const fs = require("node:fs"),
  path = require("node:path");
function lookup(exe, env = process.env, arch = process.arch) {
  const dirs = (env.PATH || "")
    .split(";")
    .map((d) => d.trim().replace(/^"|"$/g, ""))
    .filter((d) => path.isAbsolute(d));
  const files = dirs.map((d) => path.join(d, exe));
  if (exe === "codex.exe") {
    const local =
      env.USERPROFILE && path.join(env.USERPROFILE, "AppData", "Local");
    const native =
      "codex-" +
      (arch === "arm64" ? "aarch64" : "x86_64") +
      "-pc-windows-msvc.exe";
    for (let base of [env.LOCALAPPDATA, local].filter(Boolean)) {
      const winget = path.join(base, "Microsoft", "WinGet");
      const pkg = path.join(
        winget,
        "Packages",
        "OpenAI.Codex_Microsoft.Winget.Source_8wekyb3d8bbwe",
      );
      files.push(path.join(pkg, native), path.join(winget, "Links", exe));
    }
    for (let i = files.length - 1; i >= 0; i--) {
      if (
        /OpenAI\.Codex_Microsoft\.Winget\.Source_/i.test(files[i]) &&
        path.basename(files[i]) === exe
      )
        files.splice(i, 0, path.join(path.dirname(files[i]), native));
    }
  }
  return files.find((q) => {
    try {
      return path.isAbsolute(q) && fs.statSync(q).isFile();
    } catch {
      return false;
    }
  });
}
function reconcile(x, prev, current) {
  // Match only explicit unique section numbers or unambiguous text after a heading change.
  const rename = new Map();
  const group = (list, key) => {
    const out = new Map();
    for (const t of list) {
      let k = key(t);
      if (k) out.set(k, out.has(k) ? null : t);
    }
    return out;
  };
  const keys = new Set(current.map((t) => t.key)),
    prior = new Set(prev.map((t) => t.key));
  for (let identify of [
    (t) => t.file + "\0" + t.name,
    (t) => {
      let m = t.name.match(/^(\d+(?:\.\d+)+)\s/);
      return m ? t.file + "\0" + m[1] : null;
    },
  ]) {
    const old = group(prev, identify),
      next = group(current, identify);
    for (let [k, t] of old) {
      let n = next.get(k);
      if (
        !t ||
        !n ||
        keys.has(t.key) ||
        prior.has(n.key) ||
        rename.has(t.key) ||
        x.meta[n.key]
      )
        continue;
      if (t.name !== n.name && t.group !== n.group) continue;
      rename.set(t.key, n.key);
    }
  }
  let changed = false;
  for (let [a, b] of rename)
    if (x.meta[a] && !x.meta[b]) {
      x.meta[b] = x.meta[a];
      delete x.meta[a];
      changed = true;
    }
  if (rename.size)
    for (let meta of Object.values(x.meta))
      if (meta.requires)
        meta.requires = meta.requires.map((k) => {
          if (rename.has(k)) changed = true;
          return rename.get(k) || k;
        });
  return changed;
}
function vault(db, storage) {
  const protectedValue = (v) => typeof v === "string" && v.startsWith("dpapi:");
  let active = !!db
    .prepare("select 1 from kv where v like 'dpapi:%' limit 1")
    .get();
  const decode = (v) =>
    JSON.parse(
      protectedValue(v)
        ? storage.decryptString(Buffer.from(v.slice(6), "base64"))
        : v,
    );
  const put = (k, v) => {
    let data = JSON.stringify(v);
    if (active)
      data = "dpapi:" + storage.encryptString(data).toString("base64");
    db.prepare("replace into kv values(?,?)").run(k, data);
  };
  function toggle(on) {
    if (on && !storage.isEncryptionAvailable())
      throw Error("Защита Windows недоступна");
    db.exec("begin immediate");
    let was = active;
    try {
      let rows = db.prepare("select k,v from kv").all();
      active = on;
      for (let { k, v } of rows) put(k, decode(v));
      db.exec("commit");
    } catch (e) {
      active = was;
      db.exec("rollback");
      throw e;
    }
  }
  return { decode, put, toggle, active: () => active };
}
module.exports = { lookup, reconcile, vault };
