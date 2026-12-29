const fs = require("node:fs"),
  p = require("node:path"),
  crypto = require("node:crypto"),
  z = require("node:zlib");
const { safe, skip } = require("./core");
const {
  Worker,
  isMainThread,
  parentPort,
  workerData,
} = require("node:worker_threads");
const secret =
  /(?:^|\/)(?:\.npmrc|\.pypirc|\.netrc|id_rsa.*|id_ed25519.*|credentials.*|secrets?.*|.*\.(?:key|pem|pfx|p12|kdbx))$/i;
function capture(root) {
  const entries = new Map();
  let total = 0,
    excluded = 0;
  function visit(dir) {
    for (const e of fs.readdirSync(safe(root, dir), { withFileTypes: true })) {
      const name = dir ? dir + "/" + e.name : e.name;
      if (skip.test(e.name) || secret.test(name) || e.isSymbolicLink()) {
        excluded++;
        continue;
      }
      const target = safe(root, name);
      if (e.isDirectory()) {
        visit(name);
        continue;
      }
      if (!e.isFile()) throw Error("Неподдерживаемый тип файла: " + name);
      const stat = fs.statSync(target);
      if ((total += stat.size) > 128 * 1024 * 1024 || entries.size >= 40000)
        throw Error(
          "Снимок превышает 128 МиБ или 40 000 файлов. Запуск остановлен.",
        );
      entries.set(name, fs.readFileSync(target));
    }
  }
  visit("");
  return { entries, excluded };
}
function write(file, key, data) {
  const iv = crypto.randomBytes(12),
    cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const payload = z.gzipSync(require("node:v8").serialize(data), { level: 1 });
  const tmp = file + ".part-" + crypto.randomUUID();
  try {
    fs.writeFileSync(
      tmp,
      Buffer.concat([
        iv,
        cipher.update(payload),
        cipher.final(),
        cipher.getAuthTag(),
      ]),
      { flag: "wx", flush: true },
    );
    if (fs.existsSync(file)) throw Error("Снимок уже существует");
    fs.renameSync(tmp, file);
  } finally {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
  }
}
function read(file, key) {
  const raw = fs.readFileSync(file);
  if (raw.length <= 28)
    throw Error("Снимок повреждён или записан не полностью");
  const d = crypto.createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12), {
    authTagLength: 16,
  });
  d.setAuthTag(raw.subarray(-16));
  return require("node:v8").deserialize(
    z.gunzipSync(Buffer.concat([d.update(raw.subarray(12, -16)), d.final()])),
  );
}
function perform({ root, dir, key, op, name }) {
  safe(root);
  const before = p.join(dir, "before"),
    after = p.join(dir, "after");
  if (op === "start") {
    fs.mkdirSync(dir, { recursive: false });
    const data = capture(root);
    write(before, key, data);
    return { count: data.entries.size, excluded: data.excluded };
  }
  const old = read(before, key).entries;
  if (op === "end") {
    const now = capture(root).entries,
      changes = new Map();
    for (const path of new Set([...old.keys(), ...now.keys()])) {
      if (
        !old.get(path)?.equals(now.get(path) || Buffer.alloc(0)) ||
        !now.has(path)
      )
        changes.set(path, now.get(path) ?? null);
    }
    write(after, key, changes);
    return [...changes].map(([file, v]) => ({
      file,
      type: v === null ? "Удалён" : old.has(file) ? "Изменён" : "Добавлен",
    }));
  }
  const changes = read(after, key);
  if (op === "restoreAll") {
    const pending = name.filter((file) => apply(file, "preflight"));
    let count = 0;
    for (const file of pending) {
      try {
        apply(file, "restore");
        count++;
      } catch (e) {
        throw Error(
          "Восстановлено " +
            count +
            " из " +
            pending.length +
            ". Остановка на " +
            file +
            " · " +
            e.message,
        );
      }
    }
    return count;
  }
  return apply(name, op);
  function apply(name, op) {
    if (!changes.has(name) || secret.test(name))
      throw Error("Нет файла в снимке");
    const target = safe(root, name),
      a = old.get(name) ?? null,
      b = changes.get(name);
    const current = () =>
      fs.existsSync(safe(root, name)) ? fs.readFileSync(target) : null;
    const matches = () => {
      const v = current();
      return v === null ? b === null : b !== null && b.equals(v);
    };
    if (op === "preflight") {
      const v = current();
      if (v === null ? a === null : a?.equals(v)) return false;
      if (!matches())
        throw Error("Конфликт · " + name + ". Файлы не изменены.");
      return true;
    }
    if (op === "preview") {
      const text = (v) =>
        v === null
          ? ""
          : v.includes(0) || v.length > 300000
            ? null
            : v.toString("utf8");
      const l = text(a),
        r = text(b);
      return {
        matches: matches(),
        diff:
          l === null || r === null
            ? "Двоичный или большой файл"
            : require("diff").createPatch(name, l, r, "До", "После", {
                timeout: 1200,
              }) || "Сравнение заняло слишком много времени",
      };
    }
    if (op !== "restore" || !matches())
      throw Error("Файл изменился после запуска. Восстановление отменено.");
    if (a === null) {
      fs.unlinkSync(target);
      return;
    }
    fs.mkdirSync(p.dirname(target), { recursive: true });
    const tmp = target + "." + crypto.randomUUID();
    fs.writeFileSync(tmp, a, { flag: "wx", flush: true });
    try {
      if (!matches()) throw Error("Конфликт версий");
      fs.renameSync(tmp, target);
    } finally {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    }
  }
}
if (!isMainThread) parentPort.postMessage(perform(workerData));
module.exports = {
  perform,
  async execute(base, x, j, op, name) {
    const { safeStorage } = require("electron");
    if (!/^[a-f0-9-]{36}$/i.test(j.uid) || !x || x.root !== j.confirmedRoot)
      throw Error("Проверьте путь проекта");
    const st = fs.statSync(safe(x.root), { bigint: true });
    if (x.identity && x.identity !== st.dev + "/" + st.ino)
      throw Error("Папка заменена");
    if (op === "start") {
      fs.mkdirSync(base, { recursive: true });
      if (
        !p.relative(x.root, base).startsWith("..") &&
        !p.isAbsolute(p.relative(x.root, base))
      )
        throw Error("Папка проекта содержит профиль приложения");
      j.sealed = (
        await safeStorage.encryptStringAsync(
          crypto.randomBytes(32).toString("base64"),
        )
      ).toString("base64");
    }
    const key = Buffer.from(
      (await safeStorage.decryptStringAsync(Buffer.from(j.sealed, "base64")))
        .result,
      "base64",
    );
    return new Promise((resolve, reject) => {
      const w = new Worker(__filename, {
        workerData: { root: x.root, dir: p.join(base, j.uid), key, op, name },
      });
      w.once("message", resolve);
      w.once("error", reject);
      w.once("exit", (code) => {
        if (code) reject(Error("Ошибка создания снимка"));
      });
    });
  },
};
