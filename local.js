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
async function vault(db, storage) {
  const crypto = require("node:crypto");
  const keys = new Map(),
    legacy = new Map();
  let active = !!db
      .prepare("select 1 from kv where v like 'dpapi:%' limit 1")
      .get(),
    current;
  async function preload(rows) {
    for (const { v } of rows) {
      if (typeof v !== "string" || !v.startsWith("dpapi:")) continue;
      if (v.startsWith("dpapi:v2:")) {
        const token = v.split(":")[2];
        if (!keys.has(token))
          keys.set(
            token,
            Buffer.from(
              (await storage.decryptStringAsync(Buffer.from(token, "base64")))
                .result,
              "base64",
            ),
          );
      } else if (!legacy.has(v))
        legacy.set(
          v,
          (await storage.decryptStringAsync(Buffer.from(v.slice(6), "base64")))
            .result,
        );
    }
  }
  async function allocate() {
    const key = crypto.randomBytes(32);
    current = (
      await storage.encryptStringAsync(key.toString("base64"))
    ).toString("base64");
    keys.set(current, key);
  }
  if (active) {
    await preload(db.prepare("select v from kv where v like 'dpapi:%'").all());
    current = keys.keys().next().value;
    if (!current) await allocate();
  }
  function decode(v) {
    if (!v.startsWith("dpapi:")) return JSON.parse(v);
    if (!v.startsWith("dpapi:v2:")) return JSON.parse(legacy.get(v));
    const [, , token, data] = v.split(":"),
      raw = Buffer.from(data, "base64");
    if (raw.length <= 28)
      throw Error("Повреждённая запись в защищённом профиле");
    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      keys.get(token),
      raw.subarray(0, 12),
      { authTagLength: 16 },
    );
    decipher.setAuthTag(raw.subarray(-16));
    return JSON.parse(
      Buffer.concat([
        decipher.update(raw.subarray(12, -16)),
        decipher.final(),
      ]).toString("utf8"),
    );
  }
  function put(k, v) {
    let data = JSON.stringify(v);
    if (active) {
      const iv = crypto.randomBytes(12),
        cipher = crypto.createCipheriv("aes-256-gcm", keys.get(current), iv);
      data =
        "dpapi:v2:" +
        current +
        ":" +
        Buffer.concat([
          iv,
          cipher.update(data, "utf8"),
          cipher.final(),
          cipher.getAuthTag(),
        ]).toString("base64");
    }
    db.prepare("replace into kv values(?,?)").run(k, data);
  }
  async function toggle(on) {
    if (on && !current) await allocate();
    const was = active;
    db.exec("begin immediate");
    try {
      const rows = db.prepare("select k,v from kv").all();
      active = on;
      for (const { k, v } of rows) put(k, decode(v));
      db.exec("commit");
      legacy.clear();
    } catch (e) {
      active = was;
      db.exec("rollback");
      throw e;
    }
  }
  return { decode, put, toggle, preload, active: () => active };
}
module.exports = { lookup, reconcile, vault };
