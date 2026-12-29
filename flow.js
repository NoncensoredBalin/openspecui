const {
  safe,
  doc,
  mask,
  tasks,
  spec,
  node,
  run,
  checkTarget,
} = require("./core");
const { prepare } = require("./codex");
const f = require("fs"),
  crypto = require("crypto"),
  p = require("path");
const hash = (v) => crypto.hash("sha256", JSON.stringify(v));
function check(v, max = 18000) {
  if (typeof v !== "string" || v.length > max)
    throw Error("Некорректное значение");
  return v;
}
function key(v) {
  if (!/^[a-z][a-z0-9-]{0,99}$/.test(check(v)) || v === "constructor")
    throw Error("Нужно имя вида add-search");
  return v;
}
function setup(root) {
  checkTarget(root, "Инициализация");
  const paths = ["openspec", ".agents/skills", ".codex/skills", "AGENTS.md"];
  const exists = paths.filter((name) => f.existsSync(safe(root, name)));
  return {
    token: hash([root, exists]),
    exists,
    blocked: exists.some(
      (name) =>
        name === "openspec" ||
        name === "AGENTS.md" ||
        f.readdirSync(safe(root, name)).some((s) => /^openspec/i.test(s)),
    ),
  };
}
function verifySetup(root, token) {
  const plan = setup(root);
  if (plan.blocked || token !== plan.token)
    throw Error(
      "Проект изменился или уже содержит инструкции. Сравните файлы перед настройкой.",
    );
}
function snapshot(root, id) {
  const base = "openspec/changes/" + key(id);
  let files = {},
    size = 0;
  function walk(dir) {
    for (const e of f
      .readdirSync(safe(root, dir), { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name))) {
      const path = dir + "/" + e.name;
      if (require("./core").skip.test(e.name)) continue;
      if (e.isDirectory()) {
        walk(path);
        continue;
      }
      if (e.isSymbolicLink()) throw Error("Ссылка в составе задания");
      if (!/\.md$|\/\.openspec\.yaml$/i.test(path)) continue;
      const s = doc(root, path);
      if ((size += s.length) > 2000000)
        throw Error("Слишком большой план для автоматической проверки");
      files[path.slice(base.length + 1)] = s;
    }
  }
  walk(base);
  const normalized = Object.entries(files).map(([k, s]) => {
    if (k === "tasks.md") {
      const chars = s.split("");
      for (const t of tasks(s, k)) chars[t.at] = " ";
      s = chars.join("");
    }
    return [k, s.replace(/\r\n/g, "\n").trimEnd()];
  });
  return {
    version: hash([root, id, normalized]),
    content: hash(normalized),
    revision: hash(files),
    files: Object.fromEntries(
      Object.entries(files).map(([k, s]) => [k, mask(s)]),
    ),
  };
}
async function validate(root, id) {
  checkTarget(root, "Статус");
  const status = await run(root, node, spec("Статус", key(id)));
  if (status.code !== 0) return { reason: status.log };
  let info;
  try {
    info = JSON.parse(status.log);
  } catch {
    return { reason: "Не удалось прочитать статус схемы" };
  }
  if (!info.isComplete)
    return {
      reason:
        "Нужны документы OpenSpec: " +
        (info.artifacts || [])
          .filter((v) => v.status !== "done")
          .map((v) => v.id)
          .join(", "),
    };
  const result = await run(root, node, [
    spec("Версия")[0],
    "validate",
    id,
    "--type",
    "change",
    "--json",
  ]);
  try {
    if (
      result.code === 0 &&
      JSON.parse(result.log).items.some((v) => v.id === id && v.valid)
    )
      return { verified: true, schema: info.schemaName };
  } catch {}
  return { reason: result.log || "Не удалось подтвердить требования" };
}
function controller({ get, put, event, send, projects, transaction }) {
  const path = (id) => "flow/v1/" + id;
  const read = (x) => get(path(x.id), { work: {}, decisions: {} });

  const baselineKey = (x, id) => "flow/approved/" + x.id + "/" + id;
  function touch(x, file) {
    const id = file.split("/")[2];
    if (!file.startsWith("openspec/changes/") || !id || id === "archive")
      return;
    const d = read(x);
    if (d.last !== id) {
      d.last = id;
      put(path(x.id), d);
    }
  }
  function reconcile(x, prev, info) {
    if (!prev?.outlines || !info.outlines) return;
    const d = read(x);
    for (const [old, o] of Object.entries(prev.outlines)) {
      if (info.changes.includes(old) || !o.content) continue;
      if (
        info.docs.some(
          (f) =>
            f.startsWith("openspec/changes/archive/") &&
            f.includes("-" + old + "/"),
        )
      ) {
        if (d.work[old]) {
          d.work[old].archived = true;
          put(path(x.id), d);
        }
        continue;
      }
      const matches = Object.keys(info.outlines).filter(
        (n) => !prev.outlines[n] && info.outlines[n].content === o.content,
      );
      if (
        matches.length !== 1 ||
        Object.values(prev.outlines).filter((v) => v.content === o.content)
          .length !== 1
      )
        continue;
      const n = matches[0];
      if (d.work[n]) continue;
      if (d.work[old]) {
        const { approved, completed, ...rest } = d.work[old];
        d.work[n] = rest;
        delete d.work[old];
      }
      if (d.pin === old) d.pin = n;
      if (d.last === old) d.last = n;
      put(path(x.id), d);
    }
  }
  function view(x) {
    const data = read(x);
    return {
      ...data,
      work: Object.fromEntries(
        Object.entries(data.work).map(([k, { baseline, ...v }]) => [k, v]),
      ),
    };
  }
  const tickets = new Map();
  async function handle(x, a) {
    if (!x || !a) throw Error("Выберите проект");
    const { op, id } = a,
      list = projects(),
      root = x.root;
    const data = read(x);
    const save = (msg, notify = true) => {
      put(path(x.id), data);
      if (msg) event(x.id, "Задание", msg);
      if (notify) send();
    };
    if (op === "setup") return setup(root);
    if (op === "draft") {
      data.draft = check(a.text);
      save(null, false);
      return;
    }
    if (op === "decision") {
      const k = check(a.ref, 3000);
      if (
        !["Отложено", "Отклонено", "В задании", "Рассмотреть"].includes(a.state)
      )
        throw Error("Решение");
      data.decisions["r:" + k] = a.state;
      save(a.state + " · " + k);
      return;
    }
    if (op === "pin" && !id) {
      data.pin = null;
      save("Снято закрепление");
      return;
    }
    key(id);
    const existing = Object.hasOwn(data.work, id) ? data.work[id] : {};
    const has = x.info?.changes?.includes(id);
    if (op === "approveGroup") {
      const members = list.filter(
        (y) => existing.group && read(y).work[id]?.group === existing.group,
      );
      if (members.length < 2 || members.length !== existing.members?.length)
        throw Error("Проверьте состав группы");
      const batch = members.map((y) => {
        const snap = snapshot(y.root, id),
          d = read(y);
        if (
          tickets.get(y.id + "/" + id) !== snap.revision ||
          a.revisions?.[y.id] !== snap.revision ||
          d.work[id].criteria !== a.criteria
        )
          throw Error("Сверьте документы и критерии заново");
        return { y, d, snap };
      });
      transaction(() => {
        for (const { y, d, snap } of batch) {
          d.work[id].approved = snap.version;
          d.work[id].impact = false;
          put(baselineKey(y, id), snap.files);
          put(path(y.id), d);
        }
      });
      for (const { y } of batch)
        event(y.id, "Общий план", "Согласовано · " + id);
      send();
      return;
    }
    if (op === "pause") {
      existing.pause = String(a.text || "")
        .trim()
        .slice(0, 2000);
      data.work[id] = existing;
      save("Контекст · " + id + " · " + existing.pause);
      return;
    }
    if (op === "criteria") {
      const members = list.filter(
        (y) => existing.group && read(y).work[id]?.group === existing.group,
      );
      if (!members.length) throw Error("Нет общего задания");
      transaction(() => {
        for (const y of members) {
          const d = read(y),
            work = d.work[id];
          work.criteria = String(a.text || "").slice(0, 4000);
          tickets.delete(y.id + "/" + id);
          delete work.approved;
          delete work.completed;
          put(path(y.id), d);
        }
      });
      event(x.id, "Общий план", id + " · изменены критерии");
      send();
      return;
    }
    if (op === "idea") {
      const goal = check(a.goal).trim();
      if (
        !goal ||
        has ||
        existing.goal ||
        f.existsSync(safe(root, "openspec/changes/" + id))
      )
        throw Error("Проверьте описание и уникальность имени");
      const members = [
        x,
        ...list.filter(
          (y) =>
            y !== x &&
            a.members?.includes(y.id) &&
            (x.links?.some((l) => l.id === y.id) ||
              y.links?.some((l) => l.id === x.id)),
        ),
      ];
      for (const y of members) {
        if (
          !y.info?.os ||
          y.info.error ||
          y.archive ||
          read(y).work[id] ||
          f.existsSync(safe(y.root, "openspec/changes/" + id))
        )
          throw Error("Проверьте подготовку и имя задания в " + y.name);
      }
      if (members.length !== 1 + (a.members || []).length)
        throw Error("Состав связанных проектов изменился");
      const group = crypto.randomUUID();
      transaction(() => {
        for (const y of members) {
          let d = read(y);
          d.work[id] = {
            goal,
            group,
            members: members.map((z) => z.id),
            time: Date.now(),
            impact: y !== x,
          };
          if (y === x) {
            d.last = id;
            d.draft = "";
            if (a.ref) d.decisions["r:" + check(a.ref, 3000)] = "В задании";
          }
          put(path(y.id), d);
        }
      });
      for (const y of members) event(y.id, "Идея", goal);
      send();
      return;
    }
    if (!has && !existing.goal) throw Error("Задание недоступно");
    if (op === "pin") {
      data.pin = id;
      save("Закреплено · " + id);
      return;
    }
    if (op === "touch") {
      data.last = id;
      save(null, false);
      return;
    }
    if (op === "exclude" && existing.impact && !has) {
      delete data.work[id];
      save("Изменения не нужны · " + id);
      return;
    }
    if (op === "dependency") {
      const deps = [...new Set(a.deps || [a.dep].filter(Boolean))];
      const verified = new Set();
      function visit(current, path) {
        if (path.has(current)) throw Error("Замкнутая зависимость");
        if (verified.has(current)) return;
        const y = list.find((z) => z.id === current),
          w = y && read(y).work[id];
        if (
          !w ||
          !existing.group ||
          existing.group !== w.group ||
          !existing.members.includes(current)
        )
          throw Error("Связанный проект недоступен");
        for (const parent of w.deps || [w.dep].filter(Boolean))
          visit(parent, new Set([...path, current]));
        verified.add(current);
      }
      for (const d of deps) visit(d, new Set([x.id]));
      if (
        JSON.stringify(existing.deps || [existing.dep].filter(Boolean)) !==
        JSON.stringify(deps)
      ) {
        tickets.delete(x.id + "/" + id);
        delete existing.approved;
        delete existing.completed;
      }
      existing.deps = deps;
      existing.dep = deps[0] || null;
      data.work[id] = existing;
      save("Изменён порядок · " + id);
      return;
    }
    const snap = snapshot(root, id);
    const ticket = x.id + "/" + id;
    if (op === "review") {
      const result = await validate(root, id);
      if (
        !projects().includes(x) ||
        root !== x.root ||
        snapshot(root, id).revision !== snap.revision
      )
        throw Error("Документы изменились. Откройте план снова.");
      const ready =
        !!result.verified &&
        !!snap.files["proposal.md"]?.trim() &&
        tasks(snap.files["tasks.md"] || "", "tasks.md").length > 0;
      if (ready) tickets.set(ticket, snap.revision);
      else tickets.delete(ticket);
      return {
        ...snap,
        ...result,
        ready,
        baseline: get(baselineKey(x, id), {}),
        approved: existing.approved === snap.version,
      };
    }
    if (snap.revision !== a.revision)
      throw Error("Версия изменилась. Сравните план заново.");
    if (op === "rework") {
      delete existing.approved;
      delete existing.completed;
      tickets.delete(ticket);
    } else if (op === "approve") {
      if (tickets.get(ticket) !== snap.revision)
        throw Error("Сначала проверьте документы");
      existing.approved = snap.version;
      put(baselineKey(x, id), snap.files);
      existing.impact = false;
      delete existing.completed;
    } else if (op === "copy" || op === "complete") {
      if (existing.approved !== snap.version)
        throw Error("Проверьте изменения плана");
      for (const dep of existing.deps || [existing.dep].filter(Boolean)) {
        const y = list.find((t) => t.id === dep);
        if (!y?.info?.os || y.info.error)
          throw Error("Связанный проект недоступен");
        const prev = read(y).work[id];
        if (!prev?.completed || prev.group !== existing.group)
          throw Error("Дождитесь проверки результата в " + y.name);
        if (!prev.archived && snapshot(y.root, id).revision !== prev.completed)
          throw Error("Результат связанного проекта изменился");
      }
      if (op === "copy") return prepare(check(a.text, 100000));
      if (tasks(snap.files["tasks.md"] || "", "tasks.md").some((t) => !t.done))
        throw Error("Остались задачи");
      existing.completed = snap.revision;
    } else throw Error("Нет операции");
    data.work[id] = existing;
    data.last = id;
    save(
      {
        approve: "Согласовано",
        complete: "Результат принят",
        rework: "На доработку",
      }[op] +
        " · " +
        id,
    );
  }
  return { handle, view, touch, reconcile };
}
module.exports = { controller, verifySetup, snapshot, validate };
