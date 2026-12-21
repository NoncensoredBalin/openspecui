const {
    app,
    BrowserWindow,
    dialog,
    ipcMain,
    shell,
    Tray,
    Menu,
    Notification,
  } = require("electron"),
  p = require("path"),
  f = require("fs"),
  { DatabaseSync } = require("node:sqlite"),
  {
    safe,
    doc,
    save,
    tasks,
    git,
    node,
    spec,
    run,
    skip,
    mask,
  } = require("./core");
let db,
  win,
  tray,
  projects = [],
  history = [],
  prefs = {},
  jobs = [],
  watch = new Map(),
  busy = new Set(),
  pending = new Set(),
  count = 0;
const smoke = process.argv.includes("--smoke");
if (smoke) {
  app.disableHardwareAcceleration();
  app.setPath("userData", p.join(process.cwd(), "lab/profile"));
}
if (!app.requestSingleInstanceLock()) app.quit();
let store;
const put = (k, v) => store.put(k, v);
const get = (k, d) => {
  let r = db.prepare("select v from kv where k=?").get(k);
  return r ? store.decode(r.v) : d;
};
function send() {
  win?.webContents.send("refresh");
}
function event(id, type, msg, log = "", buffered = false) {
  let record = { id, type, msg: mask(msg), time: Date.now(), log: mask(log) };
  history.unshift(record);
  if (history.length > 500)
    put(
      "event/" + history.at(-1).time + "/" + crypto.randomUUID(),
      history.at(-1),
    );
  history.length = Math.min(500, history.length);
  if (!buffered) put("history", history);
}
function persist() {
  put(
    "projects",
    projects.map(({ info, ...x }) => x),
  );
  send();
}
const { replaceMany, delta } = require("./recovery");
function snapshot(root) {
  return new Promise((ok, fail) => {
    let w = new (require("worker_threads").Worker)(
      p.join(__dirname, "recovery.js"),
      { workerData: root },
    );
    w.once("message", ok);
    w.once("error", fail);
  });
}
const writes = [
  "Инициализация",
  "Обновить",
  "Создать",
  "Архивировать",
  "Подключить Preset",
  "Привязать Store",
  "Отвязать Store",
  "Обновить Presets",
];
function recordSnapshot(x, op, before, after) {
  let key = "snapshots/" + x.id,
    rows = delta(x.root, before, after);
  if (!rows.length) return;
  let changes = rows.map(({ root, ...r }) => r);
  put(
    key,
    [
      { uid: crypto.randomUUID(), time: Date.now(), op, changes },
      ...get(key, []),
    ].slice(0, 8),
  );
}
function scan(root, search = false) {
  return new Promise((ok, fail) => {
    let w = new (require("worker_threads").Worker)(
      p.join(__dirname, "scan.js"),
      { workerData: { root, search } },
    );
    w.once("message", ok);
    w.once("error", fail);
  });
}
function observe(x) {
  if (watch.has(x.id)) return;
  let timer,
    files = new Set();
  let w = f.watch(x.root, { recursive: true }, (_, s) => {
    if (
      !s ||
      (s.startsWith(".git\\") && !/^\.git\\(HEAD|index|refs\\)/.test(s)) ||
      (!s.startsWith(".git\\") && s.split("\\").some((a) => skip.test(a)))
    )
      return;
    files.add(s);
    clearTimeout(timer);
    timer = setTimeout(() => {
      let docs = [...files].filter((a) => /\.(md|ya?ml)$/i.test(a));
      files.clear();
      if (docs.length) {
        event(x.id, "Файлы", docs.join(", "));
        if (prefs.notify && !win.isFocused())
          new Notification({ title: x.name, body: docs.join(", ") }).show();
      }
      refresh(x);
    }, 650);
  });
  w.on("error", () => {
    if (!projects.includes(x)) return;
    clearTimeout(timer);
    w.close();
    watch.delete(x.id);
    if (!probes.has(x.id))
      event(x.id, "Ошибка", "Наблюдение прервано. Нажмите «Обновить».");
  });
  watch.set(x.id, () => {
    clearTimeout(timer);
    w.close();
  });
}
// SMB can silently drop directory notifications. Compare a bounded page of
// metadata at a time; reread the repository only after a change.
const probes = new Map();
function monitorRemote(x, info) {
  if (!x.root.startsWith("\\\\") || !projects.includes(x)) return;
  let probe = probes.get(x.id);
  if (!probe) {
    probe = { cursor: 0, stamp: new Map(), running: false, paths: [] };
    probes.set(x.id, probe);
    probe.timer = setInterval(async () => {
      if (
        probe.running ||
        busy.has(x) ||
        pending.has(x) ||
        jobs.some((j) => j.x === x && !j.end)
      )
        return;
      probe.running = true;
      try {
        let changed = false,
          root = x.root;
        let paths = probe.paths.slice(probe.cursor, probe.cursor + 40);
        probe.cursor += paths.length;
        if (probe.cursor >= probe.paths.length) probe.cursor = 0;
        for (let file of paths) {
          if (probes.get(x.id) !== probe) return;
          let stamp;
          try {
            let s = await f.promises.lstat(p.join(root, file), {
              bigint: true,
            });
            stamp = s.mtimeNs + ":" + s.size;
          } catch (e) {
            stamp = e.code;
          }
          if (probe.stamp.has(file) && probe.stamp.get(file) !== stamp)
            changed = true;
          if (
            !probe.stamp.has(file) &&
            file.endsWith("/tasks.md") &&
            stamp !== "ENOENT" &&
            !probe.known.has(file)
          )
            changed = true;
          probe.stamp.set(file, stamp);
        }
        if (changed && probes.get(x.id) === probe) {
          event(x.id, "Наблюдение", "Изменены файлы сетевого проекта");
          refresh(x);
        }
      } finally {
        probe.running = false;
      }
    }, 3000);
    probe.timer.unref();
  }
  probe.known = new Set(info.docs);
  probe.paths = [
    ...new Set([
      "",
      "openspec",
      "openspec/changes",
      "openspec/specs",
      ...info.changes.flatMap((n) => [
        "openspec/changes/" + n,
        "openspec/changes/" + n + "/tasks.md",
      ]),
      ...info.docs.filter((n) => !n.includes("/archive/")),
    ]),
  ];
}
function stop(x) {
  clearInterval(probes.get(x.id)?.timer);
  probes.delete(x.id);
  watch.get(x.id)?.();
  watch.delete(x.id);
}
function refresh(x) {
  pending.add(x);
  pump();
}
function pump() {
  for (let x of pending) {
    if (count >= 3) return;
    if (
      busy.has(x) ||
      jobs.some((j) => j.x === x && !j.end && writes.includes(j.op))
    )
      continue;
    pending.delete(x);
    busy.add(x);
    count++;
    inspect(x)
      .then((info) => {
        let prev = x.info?.items ? x.info : get("cache" + x.id, null);
        if (prev?.items && info.items) {
          if (require("./local").reconcile(x, prev.items, info.items))
            persist();
          let prior = new Map(prev.items.map((t) => [t.key, t.done]));
          let previousEvent = history[0];
          for (let t of info.items)
            if (prior.has(t.key) && prior.get(t.key) !== t.done)
              event(
                x.id,
                t.done ? "Выполнено" : "Возобновлено",
                t.name,
                t.file,
                true,
              );
          if (previousEvent !== history[0]) put("history", history);
        }
        x.info = info;
        put("cache" + x.id, info);
      })
      .catch((e) => (x.info = { error: e.message }))
      .finally(() => {
        busy.delete(x);
        count--;
        send();
        pump();
      });
  }
}
async function inspect(x) {
  let root = x.root;
  let stat = await f.promises.stat(root, { bigint: true });
  if (stat.dev && stat.ino && !x.identity) {
    x.identity = String(stat.dev) + "/" + stat.ino;
    persist();
  }
  safe(root);
  let scanned = await scan(root);
  if (!projects.includes(x) || root !== x.root) throw Error("Путь изменён");
  monitorRemote(x, scanned);
  try {
    observe(x);
  } catch (e) {
    scanned.warnings.push("Наблюдение недоступно: " + e.message);
  }
  let g = async (...a) => (await git(root, ...a)).log;
  let base = await git(root, "rev-parse", "--show-toplevel"),
    info = { ...scanned, stamp: Date.now() };
  if (base.code !== 0) return { ...info, warning: base.log };
  return {
    ...info,
    base: base.log,
    status: await g("status", "--short", "--branch", "--ignore-submodules=all"),
    branches: await g("branch", "-vv"),
    commits: (await g("log", "-100", "--format=%at%x09%h %s"))
      .split("\n")
      .filter((a) => /^\d+\t/.test(a)),
  };
}
async function add(path, id) {
  let root = await f.promises.realpath(path);
  let stat = await f.promises.stat(root, { bigint: true });
  if (!stat.isDirectory()) throw Error("Выберите каталог");
  let identity =
    stat.ino && stat.dev ? String(stat.dev) + "/" + stat.ino : null;
  if (
    projects.some(
      (x) =>
        x.id !== id &&
        (x.root.toLowerCase() === root.toLowerCase() ||
          (identity && x.identity === identity)),
    )
  )
    return;
  let x = projects.find((a) => a.id === id);
  if (x && jobs.some((j) => j.x === x && !j.end)) throw Error("Проект занят");
  if (x) {
    stop(x);
    pending.delete(x);
    put("cache" + x.id, null);
  } else
    projects.push(
      (x = { name: p.basename(root), id: crypto.randomUUID(), meta: {} }),
    );
  x.root = root;
  x.identity = identity;
  delete x.info;
  event(x.id, "Реестр", root);
  persist();
  refresh(x);
}
async function queue() {
  if (jobs.some((j) => j.state === "Выполняется")) return;
  let j = jobs.find((a) => a.state === "В очереди");
  if (!j) return;
  let { x, op, args, input } = j;
  j.state = "Выполняется";
  j.start = Date.now();
  send();
  try {
    let before = writes.includes(op) ? await snapshot(x.root) : null;
    if (before) {
      require("./core").checkTarget(x.root, op);
      if (get("pending/" + x.id, null))
        throw Error("Сначала откройте снимки прерванной операции");
      put("pending/" + x.id, before);
    }
    let r = j.cancel
      ? { code: -1, log: "Отменено" }
      : input
        ? await require("./codex").analyze(x.root, j)
        : await run(safe(x.root), node, args, j);
    if (before) {
      recordSnapshot(x, op, before, await snapshot(x.root));
      put("pending/" + x.id, null);
    }
    j.state = j.cancel ? "Отменено" : r.code === 0 ? "Завершено" : "Ошибка";
    j.log = r.log;
    if (/could not parse/i.test(j.log))
      j.state = "Требуется действие пользователя";
  } catch (e) {
    j.log = e.message;
    j.state = "Ошибка";
  }
  j.end = Date.now();
  event(x.id, j.state, op, j.log);
  if (op === "Проверить") x.check = j.state;
  persist();
  refresh(x);
  queue();
}
const choose = async (props) =>
  (await dialog.showOpenDialog(win, { properties: props })).filePaths;
ipcMain.handle("api", async (_, op, id, a, b, c) => {
  let x = projects.find((z) => z.id === id),
    root = x?.root;
  if (op === "earlier") {
    let offset = Number.isSafeInteger(a) && a >= 0 ? a : 0;
    return db
      .prepare(
        "select v from kv where k glob 'event/*' order by k desc limit 200 offset ?",
      )
      .all(offset)
      .map((row) => store.decode(row.v));
  }
  if (op === "moreGit" && x && Number.isSafeInteger(a) && a >= 0) {
    let r = await git(
      safe(root),
      "log",
      "-100",
      "--skip=" + a,
      "--format=%at%x09%h %s",
    );
    return r.code === 0
      ? r.log.split("\n").filter((l) => /^\d+\t/.test(l))
      : [];
  }
  if (op === "protect") {
    if (jobs.some((j) => !j.end)) throw Error("Сначала завершите операции");
    store.toggle(!!a);
    send();
    return;
  }
  if (op === "catalog") {
    let data = get("templates", []);
    if (a) {
      if (a.id && !projects.some((y) => y.id === a.id))
        throw Error("Нет проекта");
      if (!a.remove && (!a.name?.trim() || !a.text?.trim()))
        throw Error("Нужны имя и текст");
      data = data.filter((t) => t.uid !== a.uid);
      if (!a.remove)
        data.push({
          uid: a.uid || crypto.randomUUID(),
          id: a.id,
          name: a.name.trim(),
          text: a.text,
        });
      put("templates", data);
    }
    return data;
  }
  if (op === "state")
    return {
      projects,
      protected: store.active(),
      history,
      prefs,
      jobs: jobs.map(({ x, child, args, input, ...j }) => ({
        ...j,
        id: x.id,
        log: mask(j.log || ""),
      })),
    };
  if (op === "install" && ["Git.Git", "OpenAI.Codex"].includes(a)) {
    return run(__dirname, "winget.exe", [
      "install",
      "--id",
      a,
      "--exact",
      "--source",
      "winget",
      "--silent",
      "--disable-interactivity",
    ]);
  }
  if (op === "tools")
    return Promise.all(
      ["git.exe", node, "codex.exe", node].map((e, i) =>
        run(__dirname, e, i === 3 ? spec("Версия") : ["--version"]),
      ),
    );
  if (op === "maskPrompt") return require("./codex").prepare(a);
  if (op === "prefs") {
    prefs = a;
    put("prefs", prefs);
    return;
  }
  if (op === "add" || op === "find") {
    for (let path of a ||
      (await choose(["openDirectory", "multiSelections"]))) {
      if (op === "add") await add(path, id);
      else {
        for (let dir of await scan(await f.promises.realpath(path), true))
          await add(dir);
      }
    }
    return;
  }
  if (op === "export") {
    let file = (await dialog.showSaveDialog(win, { defaultPath: a })).filePath;
    if (file) {
      if (a.endsWith(".sqlite")) db.prepare("vacuum into ?").run(file);
      else f.writeFileSync(file, b);
    }
    return;
  }
  if (op === "import") {
    let [path] = await choose(["openFile"]);
    if (!path) return;
    if (a === "prefs") {
      let candidate = JSON.parse(f.readFileSync(path, "utf8"));
      if (
        !candidate ||
        typeof candidate !== "object" ||
        Array.isArray(candidate) ||
        (candidate.zoom &&
          !["85%", "100%", "115%", "130%"].includes(candidate.zoom)) ||
        Object.values(candidate).some(
          (v) => !["boolean", "string", "number"].includes(typeof v),
        )
      )
        throw Error("Неверные настройки");
      prefs = candidate;
      put("prefs", prefs);
    } else {
      let other = new DatabaseSync(path, { readOnly: true });
      let rows = other.prepare("select k,v from kv").all();
      other.close();
      let backup = Object.fromEntries(
        rows.map((row) => [row.k, store.decode(row.v)]),
      );
      if (
        !Array.isArray(backup.projects) ||
        backup.projects.some(
          (x) => !x.id || !x.meta || !p.isAbsolute(x.root),
        ) ||
        jobs.some((j) => !j.end)
      )
        throw Error("Неверная копия или активные операции");
      db.prepare("vacuum into ?").run(
        p.join(app.getPath("userData"), Date.now() + ".sqlite"),
      );
      db.exec("begin;delete from kv");
      try {
        for (let row of rows) put(row.k, store.decode(row.v));
        db.exec("commit");
      } catch (error) {
        db.exec("rollback");
        throw error;
      }
      app.relaunch();
      app.exit();
    }
    send();
    return;
  }
  if (op === "cancel") {
    let j = jobs.find((z) => z.uid === a);
    if (j.state === "Выполняется") {
      j.cancel = true;
      j.child?.kill();
    } else {
      j.state = "Отменено";
      j.end = Date.now();
    }
    send();
    return;
  }
  if (op === "refresh") {
    projects.filter((z) => !id || id === z.id).forEach(refresh);
    return;
  }
  if (op === "plan") {
    if (!b.trim() || a.length < 2)
      throw Error("Укажите цель и выберите проекты");
    let uid = crypto.randomUUID();
    for (let y of projects.filter((y) => a.includes(y.id))) {
      y.plans = [
        {
          uid,
          goal: b,
          body:
            "- [ ] Проверить контракты " +
            y.name +
            "\n- [ ] Реализовать изменения\n- [ ] Проверить совместимость и тесты",
          members: a,
        },
        ...(y.plans || []),
      ];
      event(y.id, "Общий план", b);
    }
    persist();
    return;
  }
  if (op === "bulk") {
    let selected = a.map((t) => {
      let y = projects.find((y) => y.id === t.id);
      if (!y?.info?.items?.some((i) => i.key === t.key))
        throw Error("Обновите список задач");
      return { y, key: t.key };
    });
    for (let { y, key } of selected) {
      let m = (y.meta[key] ??= {});
      for (let k of ["priority", "due", "tags"])
        if (typeof b[k] === "string" && b[k]) m[k] = b[k];
      event(
        y.id,
        "Задача",
        y.info.items.find((i) => i.key === key).name,
        JSON.stringify(b),
      );
    }
    persist();
    return;
  }
  if (op === "batch") {
    let files = new Map();
    for (let item of a) {
      let y = projects.find((z) => z.id === item.id);
      if (!y || jobs.some((j) => j.x === y && !j.end))
        throw Error("Проект занят");
      let key = y.id + "/" + item.file;
      if (!files.has(key)) {
        let old = doc(y.root, item.file);
        if (require("crypto").hash("sha256", old) !== item.revision)
          throw Error("Конфликт. Обновите доску.");
        files.set(key, { y, file: item.file, old, data: old, list: [] });
      }
      let r = files.get(key),
        t = tasks(r.old, item.file).find((t) => t.key === item.key);
      r.list.push(t);
      if (b !== 7 && t.done !== (b === 6))
        r.data =
          r.data.slice(0, t.at) +
          (b === 6 ? "x" : " ") +
          r.data.slice(t.at + 1);
    }
    for (let [key, r] of files)
      if (r.data !== r.old)
        put(
          key,
          [{ old: r.old, time: Date.now() }, ...get(key, [])].slice(0, 20),
        );
    replaceMany([...files.values()].map((r) => ({ ...r, root: r.y.root })));
    for (let r of files.values()) {
      for (let t of r.list) {
        r.y.meta[t.key] = { ...r.y.meta[t.key], stage: b };
        event(r.y.id, "Задача", t.name + " → " + b);
      }
      refresh(r.y);
    }
    persist();
    return;
  }
  if (!x) throw Error("Нет проекта");
  if (op === "task") {
    let t = x.info?.items?.find((i) => i.key === a);
    if (!t) throw Error("Задача изменилась");
    if (b.commit) {
      if (!/^[a-f0-9]{7,40}$/i.test(b.commit))
        throw Error("Укажите SHA коммита");
      let r = await git(
        safe(root),
        "rev-parse",
        "--verify",
        b.commit + "^{commit}",
      );
      if (r.code !== 0) throw Error("Коммит не найден");
      b.commit = r.log;
    }
    if (b.requires?.includes(a))
      throw Error("Задача не может зависеть от себя");
    let pendingKeys = [...(b.requires || [])],
      visited = new Set();
    while (pendingKeys.length) {
      let k = pendingKeys.pop();
      if (k === a) throw Error("Циклическая зависимость");
      if (!visited.has(k)) {
        visited.add(k);
        pendingKeys.push(...(x.meta[k]?.requires || []));
      }
    }
    x.meta[a] = { ...x.meta[a], ...b };
    event(id, "Задача", t.name, JSON.stringify(b, null, 2));
    persist();
    return;
  }
  if (op === "commit") {
    if (!/^[a-f0-9]{7,40}$/i.test(a)) throw Error("Неверный SHA");
    return (
      await git(
        safe(root),
        "show",
        "--format=fuller",
        "--no-ext-diff",
        "--no-textconv",
        "--stat",
        "--patch",
        a,
        "--",
      )
    ).log;
  }
  if (op === "edit") {
    for (let k of [
      "name",
      "groups",
      "tags",
      "description",
      "icon",
      "color",
      "star",
      "archive",
      "links",
      "plans",
      "template",
      "notes",
      "meta",
    ])
      if (Object.hasOwn(a, k)) x[k] = a[k];
    event(id, b || "Настройки", c || x.name);
    persist();
    return;
  }
  if (
    jobs.some(
      (j) => j.x === x && ["В очереди", "Выполняется"].includes(j.state),
    )
  )
    throw Error("Дождитесь окончания операции");
  if (op === "snapshots") {
    let last = get("pending/" + id, null);
    if (last) {
      let current = await snapshot(x.root);
      let kept = Object.fromEntries(
        Object.entries(current).filter(([file]) => Object.hasOwn(last, file)),
      );
      recordSnapshot(x, "Прерванная операция", last, kept);
      put("pending/" + id, null);
    }
    return get("snapshots/" + id, []).map(({ uid, time, op, changes }) => ({
      uid,
      time,
      op,
      files: changes.map((r) => r.file),
    }));
  }
  if (op === "restore") {
    let snap = get("snapshots/" + id, []).find((s) => s.uid === a);
    if (!snap) throw Error("Нет снимка");
    let rows = snap.changes.map((r) => ({ ...r, root }));
    for (let r of rows)
      if (
        typeof r.file !== "string" ||
        !require("./recovery").allowed.test(r.file)
      )
        throw Error("Путь не входит в область снимка");
    for (let r of rows)
      if (r.old !== null)
        put(
          id + "/" + r.file,
          [
            { old: r.old, time: Date.now() },
            ...get(id + "/" + r.file, []),
          ].slice(0, 20),
        );
    replaceMany(rows);
    recordSnapshot(
      x,
      "Возврат",
      Object.fromEntries(rows.map((r) => [r.file, r.old])),
      Object.fromEntries(rows.map((r) => [r.file, r.data])),
    );
    event(id, "Восстановление", snap.op);
    refresh(x);
    return;
  }
  if (op === "remove") {
    pending.delete(x);
    for (let other of projects)
      if (other.links) other.links = other.links.filter((l) => l.id !== id);
    event(id, "Реестр", "Отключён " + x.name);
    stop(x);
    projects = projects.filter((z) => z !== x);
    persist();
    return;
  }
  if (op === "folder") return shell.openPath(safe(root));
  if (op === "diff")
    return (
      await git(
        safe(root),
        "diff",
        "--no-ext-diff",
        "--no-textconv",
        "HEAD",
        "--",
        ".",
      )
    ).log;
  if (op === "doc") return doc(root, a);
  if (op === "external") {
    doc(root, a);
    return run(root, p.join(process.env.SystemRoot, "System32/notepad.exe"), [
      safe(root, a),
    ]);
  }
  let k = id + "/" + a;
  if (op === "versions") return get(k, []);
  if (op === "draft") {
    if (b !== undefined) put("draft" + k, b);
    return get("draft" + k, null);
  }
  function write(file, old, data) {
    let key = id + "/" + file;
    if (old !== null)
      put(key, [{ time: Date.now(), old }, ...get(key, [])].slice(0, 20));
    save(root, file, old, data);
    event(
      id,
      "Запись",
      file,
      "До: " +
        (old === null ? "отсутствует" : Buffer.byteLength(old) + " Б") +
        " · После: " +
        Buffer.byteLength(data) +
        " Б",
    );
    refresh(x);
  }
  if (op === "criteria") {
    let rows = [];
    for (let file of (x.info?.docs || [])
      .filter((f) =>
        /^openspec\/(?:changes\/(?!archive\/)|specs\/).*\/spec\.md$/.test(f),
      )
      .slice(0, 40)) {
      let lines = doc(root, file)
        ?.split(/\r?\n/)
        .filter(
          (l) =>
            /^(?:###|-\s+\*\*(?:WHEN|THEN|GIVEN)|.*\bSHALL\b)/i.test(l) &&
            !/(?:token|secret|password|\.env|private key|authorization)/i.test(
              l,
            ),
        );
      if (lines?.length) rows.push(file + "\n" + lines.join("\n"));
    }
    return mask(rows.join("\n").slice(0, 24000));
  }
  if (op === "child") {
    if (!c.trim() || /[\r\n]/.test(c)) throw Error("Неверное имя");
    let old = doc(root, a);
    if (require("crypto").hash("sha256", old) !== b.revision)
      throw Error("Обновите задачи");
    let t = tasks(old, a).find((y) => y.key === b.key),
      end = old.indexOf("\n", t.at),
      nl = old.includes("\r\n") ? "\r\n" : "\n";
    let child = " ".repeat(t.indent + 2) + "- [ ] " + c.trim();
    write(
      a,
      old,
      end === -1
        ? old + nl + child
        : old.slice(0, end + 1) + child + nl + old.slice(end + 1),
    );
    return;
  }
  if (op === "save") {
    if (b?.includes("\r\n") && !c.includes("\r"))
      c = c.replaceAll("\n", "\r\n");
    write(a, b, c);
    put("draft" + k, null);
    return;
  }
  if (op === "move") {
    let data = doc(root, a);
    if (require("crypto").hash("sha256", data) !== b.revision)
      throw Error("Файл изменился. Обновите доску и сравните документ.");
    let t = tasks(data, a).find((t) => t.key === b.key);
    if (c !== 7 && t.done !== (c === 6))
      write(
        a,
        data,
        data.slice(0, t.at) + (c === 6 ? "x" : " ") + data.slice(t.at + 1),
      );
    x.meta[t.key] = { ...x.meta[t.key], stage: c };
    event(id, "Задача", t.name + " → " + c);
    persist();
    refresh(x);
    return;
  }
  if (op === "preview") {
    if (!["Инициализация", "Обновить"].includes(a)) throw Error("Нет операции");
    require("./core").checkTarget(root, a);
    if (a === "Обновить") {
      let r = await run(root, node, spec("План"));
      if (r.code !== 0) throw Error(r.log);
      return r.log;
    }
    const names = [
      "openspec/config.yaml",
      "openspec/specs",
      "openspec/changes",
      ".agents/skills",
    ];
    return [
      "Предполагаемые пути для Codex (CLI не поддерживает точный dry-run init)",
      ...names.map(
        (n) =>
          (f.existsSync(safe(root, n)) ? "Уже существует · " : "Создание · ") +
          n,
      ),
    ].join("\n");
  }
  if (op === "run") {
    if (a === "Codex" && (!b || !b.trim())) throw Error("Пустое задание");
    if (writes.includes(a)) require("./core").checkTarget(root, a);
    if (a === "Архивировать") {
      let file = "openspec/changes/" + b + "/tasks.md";
      if (tasks(doc(root, file) || "", file).some((t) => !t.done))
        throw Error("Остались незавершённые задачи");
    }
    safe(root);
    if (
      a === "Подключить Preset" ||
      a === "Привязать Store" ||
      a === "Зарегистрировать Store"
    ) {
      let [path] = await choose(["openDirectory"]);
      if (!path) return;
      c = await f.promises.realpath(path);
      if (
        a === "Зарегистрировать Store" &&
        !f.existsSync(safe(c, ".openspec-store/store.yaml"))
      )
        throw Error("Выберите существующий Store");
    }
    if (a === "Создать Workset")
      c = [
        x.root,
        ...projects
          .filter((y) => y !== x && c.includes(y.id))
          .map((y) => y.root),
      ];
    let ai = a === "Codex";
    jobs.push({
      uid: crypto.randomUUID(),
      x,
      op: a,
      args: ai ? [] : spec(a, b, c),
      input: ai ? require("./codex").prepare(b) : null,
      state: "В очереди",
    });
    queue();
    send();
  }
});
app.on("second-instance", () => win?.show());
app.whenReady().then(async () => {
  db = new DatabaseSync(p.join(app.getPath("userData"), "manager.sqlite"));
  db.exec("create table if not exists kv(k text primary key,v text)");
  app.setAppUserModelId("com.electron.specmanager");
  db.exec("pragma secure_delete=on");
  store = require("./local").vault(db, require("electron").safeStorage);
  projects = get("projects", []);
  put("projects", projects);
  prefs = get("prefs", {});
  history = get("history", []);
  let { x, y, width, height } = get("bounds", {});
  let bounds = [x, y, width, height].every(Number.isFinite)
    ? { x, y, width, height }
    : {};
  if (
    bounds.width &&
    !require("electron")
      .screen.getAllDisplays()
      .some(
        ({ workArea: r }) =>
          x < r.x + r.width - 60 &&
          x + width > r.x + 60 &&
          y >= r.y - 20 &&
          y < r.y + r.height - 40,
      )
  )
    bounds = {};
  win = new BrowserWindow({
    width: 1370,
    height: 890,
    ...bounds,
    minWidth: 940,
    minHeight: 620,
    backgroundColor: "#10141c",
    show: !smoke,
    webPreferences: { preload: p.join(__dirname, "pre.js"), offscreen: smoke },
  });
  win.removeMenu();
  if (smoke)
    win.webContents.on("console-message", (d) =>
      f.appendFileSync(p.join(process.cwd(), "console.log"), d.message + "\n"),
    );
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.on("close", () => put("bounds", win.getNormalBounds()));
  win.on("minimize", () => {
    if (prefs.tray) win.hide();
  });
  tray = new Tray(await app.getFileIcon(process.execPath));
  tray.on("click", () => win.show());
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Открыть", click: () => win.show() },
      { label: "Выход", click: () => app.quit() },
    ]),
  );
  if (smoke) prefs = { started: true, page: "Обзор" };
  await win.loadFile("index.html");
  const start = Date.now();
  if (!smoke)
    for (let y of projects)
      if (get("pending/" + y.id, null))
        event(
          y.id,
          "Ошибка",
          "Предыдущая операция прервана. Сравните файлы в разделе снимков.",
        );
  projects.forEach(refresh);
  if (smoke) {
    for (let d of f.readdirSync(p.join(process.cwd(), "lab/repos")))
      await add(p.join(process.cwd(), "lab/repos", d));
    for (let x of projects)
      x.groups = x.name.split(" ")[0] === "Соло" ? "" : x.name.split(" ")[0];
    projects.forEach((x) => (x.links = []));
    projects.find((x) => x.name === "Альфа 1").links = [
      {
        id: projects.find((x) => x.name === "Альфа 2").id,
        type: "Использует API",
      },
    ];
    persist();
    while (count || pending.size) await new Promise((r) => setTimeout(r, 40));
    f.writeFileSync(
      p.join(process.cwd(), "metrics.json"),
      JSON.stringify({
        elapsed: Date.now() - start,
        projects: projects.map((x) => [
          x.name,
          x.info?.items?.length,
          x.info?.status,
          x.info?.error,
        ]),
        memory: process.memoryUsage().rss,
      }),
    );
    setTimeout(async () => {
      try {
        f.writeFileSync(
          p.join(process.cwd(), "screen.png"),
          (await win.webContents.capturePage()).toPNG(),
        );
      } catch(error) {
        console.error(error);
        app.exit(1);
        return;
      }
      const results = await win.webContents
        .executeJavaScript(
          `(async()=>{
        let click=s=>[...document.querySelectorAll('button')].find(e=>e.textContent.includes(s)).click();
        let tools=await api.call('tools'),state=await api.call('state'),id=state.projects.find(x=>x.name==='Альфа 1').id;
        click('Где мы остановились?');
        let report=document.querySelector('dialog textarea').value.includes('Альфа');
        document.querySelector('dialog').close();
        click('Задачи');
        let cards=document.querySelectorAll('.lane button').length;
document.querySelector('.lane button').click();
let inspector=document.querySelector('dialog.inspector[open]')!==null;document.querySelector('dialog').close();
        click('Зависимости');
        let edges=document.querySelectorAll('svg line').length;
        let first=state.projects.find(x=>x.id===id),t=first.info.items.find(t=>t.done);
        let before=await api.call('doc',id,t.file)
        await api.call('move',id,t.file,t,7)
        let archiveKeepsDone=before===await api.call('doc',id,t.file)
        await api.call('move',id,t.file,t,6)
        await api.call('task',id,t.key,{list:[{text:'Тест',done:true}],requires:[]})
        let checklist=(await api.call('state')).projects.find(x=>x.id===id).meta[t.key].list[0].done
        let sha=first.info.commits[0].split(String.fromCharCode(9))[1].split(' ')[0]
        let diff=(await api.call('commit',id,sha)).includes('README.md')
        await api.call('remove',id);
        let left=(await api.call('state')).projects.length;
        return {tools:tools.map(t=>t.log),cards,edges,left,report,inspector,archiveKeepsDone,checklist,diff};
      })()`,
        )
        .catch((e) => ({ error: e.message }));
      results.preserved = f.existsSync(
        p.join(process.cwd(), "lab/repos/Альфа 1/README.md"),
      );
      await add(p.join(process.cwd(), "lab/repos/Альфа 1"));
      f.writeFileSync(
        p.join(process.cwd(), "checks.json"),
        JSON.stringify(results),
      );
      while (count || pending.size) await new Promise((r) => setTimeout(r, 50));
      let usage = process.cpuUsage(),
        startIdle = Date.now();
      await new Promise((r) => setTimeout(r, 3000));
      let elapsed = Date.now() - startIdle,
        cpu = process.cpuUsage(usage);
      f.writeFileSync(
        p.join(process.cwd(), "idle.json"),
        JSON.stringify({
          elapsed,
          cpu,
          memory: app
            .getAppMetrics()
            .map((m) => [m.type, m.memory.workingSetSize]),
        }),
      );
      app.quit();
    }, 1200);
  }
});
app.on("window-all-closed", () => app.quit());
