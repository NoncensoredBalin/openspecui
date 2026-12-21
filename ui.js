import { marked } from "marked";
import clean from "dompurify";
import { createPatch } from "diff";
import hl from "highlight.js";
import mermaid from "mermaid";
mermaid.initialize({
  startOnLoad: false,
  securityLevel: "strict",
  theme: "dark",
});
const $ = (s) => document.querySelector(s),
  D = $("dialog"),
  S = $("section"),
  A = $("aside"),
  Q = $("#search"),
  call = api.call;
let P = [],
  H = [],
  J = [],
  F = {},
  X,
  page,
  tools,
  first = true,
  timer,
  drag;
const tabs = [
  "Обзор",
  "Задачи",
  "Изменения",
  "Спецификации",
  "Архитектура",
  "Документация",
  "Зависимости",
  "История",
  "Git",
  "Codex",
  "Заметки",
  "Архив",
  "Настройки",
];
const cols = [
  "Идеи",
  "Запланировано",
  "Готово к разработке",
  "В работе",
  "Заблокировано",
  "На проверке",
  "Выполнено",
  "Архив",
];
const date = (t) => new Date(t).toLocaleString("ru"),
  split = (s) =>
    (s || "")
      .split(",")
      .map((a) => a.trim())
      .filter(Boolean),
  find = (id) => P.find((x) => x.id === id),
  match = (...a) => a.join(" ").toLowerCase().includes(Q.value.toLowerCase());
function el(tag, ...children) {
  let e = document.createElement(tag);
  e.append(...children.flat().filter((x) => x != null));
  return e;
}
function div(cls, ...a) {
  let e = el("div", ...a);
  e.className = cls;
  return e;
}
const row = (...a) => div("row", ...a),
  small = (s) => el("small", s),
  box = (...a) => el("article", ...a),
  title = (s) => el("h2", s),
  pre = (s) => el("pre", s || "Нет данных"),
  label = (s, e) => el("label", s, e);
function btn(s, fn, cls = "") {
  let e = el("button", s);
  e.className = cls;
  e.onclick = fn;
  e.title = s;
  return e;
}
const main = (s, fn) => btn(s, fn, "primary");
function field(v = "", hint = "", multi = false) {
  let e = el(multi ? "textarea" : "input");
  e.value = v ?? "";
  e.placeholder = hint;
  return e;
}
function select(arr, val, fn) {
  let e = el("select");
  arr.forEach((a) => e.add(new Option(a, a)));
  if (arr.includes(val)) e.value = val;
  e.onchange = () => fn?.(e.value);
  return e;
}
function toast(s) {
  let e = $("#toast");
  e.textContent = s;
  clearTimeout(timer);
  timer = setTimeout(() => (e.textContent = ""), 6500);
}
window.onunhandledrejection = (e) => {
  toast(e.reason.message);
  if (D.open) D.prepend(pre(e.reason.message));
};
function modal(s, ...a) {
  D.classList.remove("inspector");
  D.replaceChildren(
    row(
      btn("× Закрыть", () => D.close()),
      el("h3", s),
    ),
    ...a.filter((v) => v != null),
  );
  if (!D.open) D.showModal();
}
const pref = (o) => call("prefs", null, Object.assign(F, o)),
  edit = (x, o, t, m) => call("edit", x.id, o, t, m),
  download = (name, data) => call("export", null, name, data);
function go(x, p = "Обзор") {
  D.close();
  X = x;
  page = p;
  Q.value = "";
  pref({ id: x?.id, page: p, q: "" });
  S.scrollTop = 0;
  render();
}
function settings(x) {
  let fields = {},
    labels = {
      name: "Название",
      groups: "Группы через запятую",
      description: "Описание",
      tags: "Теги",
      color: "Цвет",
      icon: "Значок",
      template: "Шаблон Codex",
    };
  let a = Object.entries(labels).map(([k, s]) =>
    label(
      s,
      (fields[k] = field(x[k], "", k === "template" || k === "description")),
    ),
  );
  fields.color.type = "color";
  S.append(
    ...a,
    row(
      main("Сохранить", () =>
        edit(
          x,
          Object.fromEntries(
            Object.entries(fields).map(([k, v]) => [k, v.value]),
          ),
        ),
      ),
      btn(x.star ? "Убрать из избранного" : "В избранное", () =>
        edit(x, { star: !x.star }),
      ),
      btn("Сменить путь", () => call("add", x.id)),
      btn(x.archive ? "Вернуть" : "В архив", () =>
        edit(x, { archive: !x.archive }),
      ),
      btn("Отключить", async () => {
        if (confirm("Отключить без удаления файлов?")) {
          await call("remove", x.id);
          go(null);
        }
      }),
    ),
  );
}
const docs = (x) => x.info?.docs || [],
  items = (x) =>
    (x.info?.items || []).map((t) => ({
      ...t,
      x,
      m: x.meta[t.key] || {},
      stage:
        x.meta[t.key]?.stage === 7
          ? 7
          : t.done
            ? 6
            : x.meta[t.key]?.stage === 6
              ? 1
              : (x.meta[t.key]?.stage ?? 1),
    }));
function summary(x) {
  let i = x.info || {},
    a = items(x),
    n = a.filter((t) => t.done).length;
  return {
    a,
    n,
    i,
    status: i.status?.split("\n")[0]?.slice(3) || "Git недоступен",
    dirty: i.status?.includes("\n"),
    pct: a.length ? Math.round((n * 100) / a.length) : null,
  };
}
function linked(x) {
  return P.filter(
    (y) =>
      x.links?.some((l) => l.id === y.id) ||
      y.links?.some((l) => l.id === x.id),
  ).map((y) => y.name);
}
function card(x) {
  let { a, n, i, status, dirty, pct } = summary(x),
    bar = el("progress");
  bar.value = pct || 0;
  bar.max = 100;
  let e = box(
    row(
      btn(
        (x.star ? "★ " : "") + (x.icon || "◇") + "  " + x.name,
        () => go(x),
        "on",
      ),
      x.groups || "",
    ),
    small(x.root),
    i.error ||
      (!i.stamp
        ? "Чтение…"
        : (i.os ? "OpenSpec" : "Нет OpenSpec") +
          "   ·   " +
          status +
          (dirty ? "   • Есть правки" : "")),
    small(i.commits?.[0]?.split("\t")[1] || "Нет коммита"),
    bar,
    a.length
      ? n +
          " из " +
          a.length +
          "   ·   " +
          pct +
          "%   ·   Осталось " +
          (a.length - n)
      : "Нет данных о задачах",
    small(
      "Изменений " +
        (i.changes?.length ?? "—") +
        "   ·   Блокировок " +
        a.filter((t) => t.stage === 4).length +
        "   ·   Проверка " +
        (x.check || "—"),
    ),
    small(linked(x).join(", ")),
    small(
      H.find((h) => h.id === x.id)
        ? date(H.find((h) => h.id === x.id).time)
        : "",
    ),
    small(i.warnings?.join(", ")),
    row(
      btn("Доска", () => go(x, "Задачи")),
      btn("Проверить", () => run(x, "Проверить")),
      btn("Контекст", () => report([x])),
    ),
  );
  if (x.color) e.style.borderLeft = "3px solid " + x.color;
  e.oncontextmenu = () => go(x, "Настройки");
  return e;
}
function dashboard() {
  let a = P.filter((x) => !!x.archive === !!F.arch),
    all = a.flatMap(items),
    done = all.filter((t) => t.done).length;
  S.append(
    div(
      "stats",
      ...[
        "Проекты",
        "Изменения",
        "Осталось задач",
        "Выполнено",
        "Заблокировано",
      ].map((s, i) =>
        box(
          small(s),
          el(
            "big",
            [
              a.length,
              a.reduce((n, x) => n + (x.info?.changes?.length || 0), 0),
              all.length - done,
              done,
              all.filter((t) => t.stage === 4).length,
            ][i],
          ),
        ),
      ),
    ),
    row(
      main("＋ Добавить", () => call("add")),
      btn("Найти в папке", () => call("find")),
      select(["Карточки", "Таблица", "Список", "Группы"], F.view, (v) => {
        pref({ view: v });
        render();
      }),
      select(
        ["Все группы", ...new Set(P.flatMap((x) => split(x.groups)))],
        F.group,
        (v) => {
          pref({ group: v });
          render();
        },
      ),
      btn(F.arch ? "Активные" : "Архив", () => {
        pref({ arch: !F.arch });
        render();
      }),
    ),
  );
  a = a
    .filter(
      (x) =>
        (!F.group ||
          F.group === "Все группы" ||
          split(x.groups).includes(F.group)) &&
        match(
          x.name,
          x.groups,
          x.tags,
          x.root,
          ...docs(x),
          ...items(x).map((t) => t.name),
        ),
    )
    .sort(
      (a, b) =>
        Number(!!b.star) - Number(!!a.star) || a.name.localeCompare(b.name),
    );
  if (!a.length) S.append(box("Перетащите папки сюда или измените фильтр."));
  if (F.view === "Группы")
    for (let g of new Set(a.flatMap((x) => split(x.groups || "Без группы"))))
      S.append(
        title(g),
        div(
          "grid",
          a
            .filter((x) => split(x.groups || "Без группы").includes(g))
            .map(card),
        ),
      );
  else if (F.view === "Таблица")
    S.append(
      el(
        "table",
        el(
          "tr",
          ["Проект", "Группа", "Ветка", "Задачи", "Проверка"].map((s) =>
            el("th", s),
          ),
        ),
        a.map((x) =>
          el(
            "tr",
            [
              btn(x.name, () => go(x)),
              x.groups,
              summary(x).status,
              summary(x).n + "/" + items(x).length,
              x.check,
            ].map((v) => el("td", v)),
          ),
        ),
      ),
    );
  else if (F.view === "Список")
    a.forEach((x) =>
      S.append(
        row(
          btn(x.name, () => go(x)),
          small(x.root),
          summary(x).status,
        ),
      ),
    );
  else S.append(div("grid", a.map(card)));
  S.append(
    title("Требует внимания"),
    row(
      a
        .filter(
          (x) =>
            x.info?.error ||
            !x.info?.os ||
            summary(x).dirty ||
            x.check === "Ошибка" ||
            items(x).some((t) => t.stage === 4),
        )
        .map((x) => btn(x.name, () => go(x))),
    ),
    title("Продолжить работу"),
    row(
      a
        .flatMap(items)
        .filter((t) => !t.done)
        .slice(0, 6)
        .map((t) => btn(t.name, () => detail(t))),
    ),
    title("Недавняя активность"),
    ...events(a).slice(0, 5).map(eventRow),
    title("Последние ошибки"),
    ...H.filter((h) => h.type === "Ошибка")
      .slice(0, 3)
      .map(eventRow),
  );
}
async function run(x, op, name, schema) {
  if (["Инициализация", "Обновить"].includes(op)) {
    let plan = await call("preview", x.id, op);
    modal(
      op + " · " + x.name,
      small(x.root),
      pre(plan),
      main("Подтвердить изменения", async () => {
        await call("run", x.id, op);
        go(null, "Операции");
      }),
    );
    return;
  }

  if (
    op === "Обновить Presets" &&
    !confirm(
      "OpenSpec может обратиться к удалённым Git-репозиториям пресетов и изменить ссылки на версии. Разрешить обновление?",
    )
  )
    return;
  if (
    [
      "Отвязать Store",
      "Зарегистрировать Store",
      "Забыть Store",
      "Удалить Workset",
    ].includes(op) &&
    !confirm(op + " " + (name || "") + "? Файлы каталогов останутся на диске.")
  )
    return;

  if (
    [
      "Обновить",
      "Инициализация",
      "Архивировать",
      "Создать",
      "Привязать Store",
      "Подключить Preset",
      "Создать Workset",
    ].includes(op) &&
    !confirm(
      x.root +
        "\n" +
        op +
        " " +
        (name || "") +
        "\nВозможны изменения openspec/, .agents/ и .codex/. Архивация переносит изменение и обновляет спецификации. Для обновления сначала посмотрите «План». Продолжить только для доверенного проекта?",
    )
  )
    return;
  return call("run", x.id, op, name, schema).then(() => go(null, "Операции"));
}
async function snapshots(x) {
  let list = await call("snapshots", x.id);
  modal(
    "Снимки документов",
    small(
      "Возврат затрагивает перечисленные файлы. Если содержимое изменилось после операции, запись будет остановлена.",
    ),
    ...list.map((v) =>
      box(
        date(v.time) + " · " + v.op,
        pre(v.files.join("\n")),
        btn("Вернуть документы", async () => {
          if (
            confirm(
              "Вернуть прежние версии и удалить созданные этой операцией документы?",
            )
          ) {
            await call("restore", x.id, v.uid);
            D.close();
          }
        }),
      ),
    ),
  );
}
function changes(x) {
  let key = field("", "Имя Workset, Store или пресета");
  S.append(
    el(
      "details",
      el("summary", "Дополнительные команды OpenSpec"),
      row(
        ...[
          "Зарегистрировать Store",
          "Отвязать Store",
          "Забыть Store",
          "Удалить Workset",
          "Обновить Presets",
        ].map((op) => btn(op, () => run(x, op, key.value))),
      ),
      small(
        "Укажите имя в поле ниже. Для регистрации выберите папку готового Store.",
      ),
    ),
  );
  S.append(
    row(
      btn("Снимки", () => snapshots(x)),
      btn("Проверка Store", () => run(x, "Проверка Store")),
      btn("Привязать Store", () => run(x, "Привязать Store")),
      key,
      btn("Подключить Preset", () => run(x, "Подключить Preset", key.value)),
      btn("Создать Workset", () => {
        let chosen = new Set([x.id]);
        modal(
          "Состав Workset",
          ...P.map((y) => {
            let e = field();
            e.type = "checkbox";
            e.checked = y === x;
            e.disabled = y === x;
            e.onchange = () =>
              e.checked ? chosen.add(y.id) : chosen.delete(y.id);
            return label(y.name, e);
          }),
          main("Создать", () =>
            run(x, "Создать Workset", key.value, [...chosen]),
          ),
        );
      }),
    ),
  );

  let name = field("", "add-search"),
    schema = field("", "Схема по умолчанию");
  S.append(
    row(
      ...[
        "Инициализация",
        "План",
        "Обновить",
        "Проверить",
        "Диагностика",
        "Схемы",
        "Stores",
        "Worksets",
        "Presets",
      ].map((s) => btn(s, () => run(x, s))),
    ),
    small(
      "План показывает изменения обновления. Для Preset выберите папку с presets/. Для Store с checkout: dedicated укажите отдельную рабочую копию. Подключите её как проект для записи.",
    ),
    row(
      name,
      schema,
      main("Создать", () => run(x, "Создать", name.value, schema.value)),
      btn("Конфигурация", () => editor(x, "openspec/config.yaml")),
    ),
  );
  for (let n of x.info?.changes || []) {
    let dir = "openspec/changes/" + n + "/";
    S.append(
      box(
        el("h3", n),
        row(
          ...["Статус", "Архивировать"].map((s) => btn(s, () => run(x, s, n))),
          ...["proposal.md", "design.md", "tasks.md"].map((s) =>
            btn(s, () => editor(x, dir + s)),
          ),
          btn("Задание Codex", () =>
            report([x], "Подготовить спецификацию", n),
          ),
        ),
        ...docs(x)
          .filter((d) => d.startsWith(dir))
          .map((d) => btn(d, () => editor(x, d))),
      ),
    );
  }
}
function detail(t) {
  let f = {},
    labels = {
      description: "Описание",
      priority: "Приоритет",
      due: "Срок",
      tags: "Метки",
      depends: "Зависимости",
      check: "Подзадачи и чек-лист",
      comment: "Комментарии",
      commit: "Связанный коммит",
    };
  let a = Object.entries(labels).map(([k, s]) =>
    label(
      s,
      (f[k] = field(
        t.m[k],
        "",
        ["description", "check", "comment"].includes(k),
      )),
    ),
  );
  f.due.type = "date";
  let requires = new Set(t.m.requires || []),
    checklist = div(""),
    newItem = field("", "Новый пункт"),
    sub = field("", "Новая подзадача"),
    comment = field("", "Добавить комментарий");
  let list = structuredClone(t.m.list || []);
  function showList() {
    checklist.replaceChildren(
      ...list.map((v, i) => {
        let e = field();
        e.type = "checkbox";
        e.checked = v.done;
        e.onchange = () => (v.done = e.checked);
        return row(
          e,
          v.text,
          btn("×", () => {
            list.splice(i, 1);
            showList();
          }),
        );
      }),
    );
  }
  showList();
  let deps = el(
    "details",
    el("summary", "Зависит от задач"),
    ...items(t.x)
      .filter((y) => y.key !== t.key)
      .map((y) => {
        let e = field();
        e.type = "checkbox";
        e.checked = requires.has(y.key);
        e.onchange = () =>
          e.checked ? requires.add(y.key) : requires.delete(y.key);
        return label(y.name, e);
      }),
  );

  modal(
    t.name,
    small(t.file),
    row(
      btn("Открыть файл", () => editor(t.x, t.file)),
      btn("Реализовать в Codex", () =>
        report(
          [t.x],
          "Реализовать задачу",
          t.name + "\n" + (t.m.description || ""),
        ),
      ),
    ),
    row(
      sub,
      btn("Добавить в tasks.md", async () => {
        if (!sub.value.trim()) return;
        await call("child", t.x.id, t.file, t, sub.value);
        D.close();
      }),
    ),
    ...items(t.x)
      .filter((v) => v.parent === t.key)
      .map((y) => btn((y.done ? "✓ " : "○ ") + y.name, () => detail(y))),
    deps,
    checklist,
    row(
      newItem,
      btn("＋ Пункт", () => {
        if (newItem.value.trim())
          list.push({ text: newItem.value, done: false });
        newItem.value = "";
        showList();
      }),
    ),
    ...a,
    ...(t.m.thread || []).map((v) => box(small(date(v.time)), v.text)),
    comment,
    main("Сохранить", async () => {
      let thread = [...(t.m.thread || [])];
      if (comment.value.trim())
        thread.push({ time: Date.now(), text: comment.value });
      await call("task", t.x.id, t.key, {
        list,
        thread,
        requires: [...requires],
        ...Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.value])),
      });
      D.close();
    }),
  );
  D.classList.add("inspector");
}
function renderLane(lane, list, view) {
  if (list.length < 70) {
    for (let t of list) lane.append(view(t));
    return;
  }
  let space = div("virtual"),
    step = 152,
    last = -1;
  space.style.height = list.length * step + "px";
  lane.append(space);
  function draw() {
    let first = Math.max(0, Math.floor(lane.scrollTop / step) - 3);
    if (first === last) return;
    last = first;
    let shown = list.slice(
      first,
      first + Math.ceil((lane.clientHeight || 1100) / step) + 8,
    );
    space.replaceChildren(
      ...shown.map((t, i) => {
        let e = view(t);
        e.style.top = (i + first) * step + "px";
        return e;
      }),
    );
  }
  draw();
  lane.addEventListener("scroll", draw, { passive: true });
  let observer = new ResizeObserver(() => {
    if (!lane.isConnected) return observer.disconnect();
    last = -1;
    draw();
  });
  observer.observe(lane);
}
function board(a) {
  let status = select(["Все статусы", ...cols], F.boardStatus, (v) => {
    pref({ boardStatus: v });
    render();
  });
  S.append(status);

  let all = a
    .flatMap(items)
    .filter((t) =>
      match(t.name, t.group, t.file, t.m.tags, t.m.priority, t.x.name),
    );
  let board = div("board"),
    selected = new Set(),
    target = select(cols);
  cols.forEach((s, i) => {
    if (status.selectedIndex && status.selectedIndex !== i + 1) return;
    let list = all.filter((t) => t.stage === i),
      lane = div("lane", el("h3", s + " · " + list.length));
    lane.ondragover = (e) => e.preventDefault();
    lane.ondrop = (e) => {
      e.preventDefault();
      if (drag) call("move", drag.x.id, drag.file, drag, i);
      drag = null;
    };
    renderLane(lane, list, (t) => {
      let e = btn(t.name, () => detail(t));
      e.prepend(
        small(t.x.name + " / " + t.file.split("/")[2] + " · " + t.group),
      );
      e.append(small([t.m.priority, t.m.tags, t.m.due].join(" ")));
      let mark = field();
      mark.type = "checkbox";
      mark.checked = selected.has(t);
      mark.onclick = (ev) => {
        ev.stopPropagation();
        if (mark.checked) selected.add(t);
        else selected.delete(t);
      };
      let missing = t.m.requires?.filter(
        (k) => !items(t.x).some((v) => v.key === k && v.done),
      ).length;
      if (missing) e.append(small("Ожидает задач: " + missing));
      if (t.m.list?.length)
        e.append(
          small(
            "Чек-лист " +
              t.m.list.filter((v) => v.done).length +
              "/" +
              t.m.list.length,
          ),
        );
      if (t.parent) e.prepend("↳ ");
      e.prepend(mark);
      e.draggable = true;
      e.oncontextmenu = (ev) => {
        ev.preventDefault();
        modal(
          t.name,
          row(
            ...cols.map((s, i) =>
              btn(s, async () => {
                await call("move", t.x.id, t.file, t, i);
                D.close();
              }),
            ),
          ),
          btn("Документ", () => editor(t.x, t.file)),
          btn("Свойства", () => detail(t)),
        );
      };
      e.ondragstart = (ev) => {
        drag = t;
        ev.dataTransfer.setData("text/plain", t.name);
        ev.dataTransfer.effectAllowed = "move";
      };
      e.ondragend = () => (drag = null);
      return e;
    });
    board.append(lane);
  });
  S.append(
    row(
      target,
      btn("Изменить поля", () => {
        if (!selected.size) return toast("Выберите задачи");
        let due = field(),
          priority = field("", "Приоритет"),
          tags = field("", "Метки");
        due.type = "date";
        modal(
          "Изменить отмеченные задачи",
          small("Заполненные поля заменят текущие значения"),
          row(priority, tags, due),
          main("Применить", async () => {
            await call(
              "bulk",
              null,
              [...selected].map((t) => ({ id: t.x.id, key: t.key })),
              { priority: priority.value, due: due.value, tags: tags.value },
            );
            D.close();
          }),
        );
      }),
      btn("Перенести отмеченные", async () => {
        if (!selected.size) return toast("Выберите задачи");
        await call(
          "batch",
          null,
          [...selected].map((t) => ({
            id: t.x.id,
            file: t.file,
            key: t.key,
            revision: t.revision,
          })),
          target.selectedIndex,
        );
      }),
      btn("Экспорт Markdown", () =>
        download(
          "tasks.md",
          all
            .map(
              (t) =>
                "- [" + (t.done ? "x" : " ") + "] " + t.x.name + " · " + t.name,
            )
            .join("\n"),
        ),
      ),
      ...a.flatMap((x) =>
        (x.info?.changes || []).map((n) =>
          btn("＋ " + n, () =>
            editor(x, "openspec/changes/" + n + "/tasks.md"),
          ),
        ),
      ),
    ),
    small(
      "Перенесите карточку в другую колонку. Новые задачи добавляются в tasks.md строками «- [ ] Название».",
    ),
    board,
  );
}
const rules =
  "# Правила проекта\n\nВ начале сессии восстанови контекст по Git и OpenSpec. Изучи спецификации до правок. Сохраняй архитектуру, проверяй связанные проекты. Веди документацию на русском, фиксируй решения. Обновляй tasks.md по факту, запускай тесты и подготовь итоговый отчёт.";
async function editor(x, file) {
  let get = () => call("doc", x.id, file),
    old = await get(),
    draft = await call("draft", x.id, file),
    versions = await call("versions", x.id, file);
  let baseline = draft ? draft.old : old;
  let e = field(draft?.text ?? old ?? "", "", true),
    out = div("card"),
    mode = "Раздельно",
    q = field("", "Поиск"),
    delay;
  async function show() {
    e.hidden = mode === "Просмотр";
    out.hidden = mode === "Правка";
    if (mode === "Сравнить") {
      out.replaceChildren(pre(createPatch(file, old || "", e.value)));
      return;
    }
    out.innerHTML = clean.sanitize(marked.parse(e.value), {
      FORBID_TAGS: [
        "img",
        "style",
        "svg",
        "form",
        "iframe",
        "video",
        "audio",
        "object",
      ],
      FORBID_ATTR: ["style"],
      SANITIZE_NAMED_PROPS: true,
    });
    out.querySelectorAll("a").forEach(
      (a) =>
        (a.onclick = (ev) => {
          ev.preventDefault();
          let link = a.getAttribute("href") || "",
            d = new URL(link, "https://local/" + file).pathname.slice(1);
          if (docs(x).includes(decodeURIComponent(d)))
            editor(x, decodeURIComponent(d));
        }),
    );
    for (let code of out.querySelectorAll("pre code")) {
      if (code.className === "language-mermaid") {
        try {
          let r = await mermaid.render("m" + Date.now(), code.textContent);
          code.innerHTML = clean.sanitize(r.svg);
        } catch {}
      } else hl.highlightElement(code);
    }
  }
  e.oninput = () => {
    call("draft", x.id, file, { text: e.value, old: baseline });
    clearTimeout(delay);
    delay = setTimeout(show, 300);
  };
  function compare() {
    mode = "Сравнить";
    show();
  }
  async function save() {
    let latest = await get();
    if (baseline !== latest) {
      let mine = e.value,
        base = baseline;
      baseline = latest;

      old = latest;
      compare();
      D.prepend(
        small(
          "Конфликт. Сопоставьте исходный текст, правку и версию на диске.",
        ),
      );
      let versions = div(
        "grid",
        box("Исходный", pre(base)),
        box("Моя правка", pre(mine)),
        box("На диске", pre(latest)),
      );
      D.prepend(
        versions,
        row(
          btn("Выбрать диск", () => {
            e.value = latest || "";
            e.oninput();
            compare();
          }),
          btn("Выбрать мою версию", () => {
            e.value = mine;
            e.oninput();
            compare();
          }),
          btn("Объединить вручную", () => e.focus()),
        ),
      );
      return;
    }
    compare();
    if (confirm("Записать " + file + " после проверки различий?")) {
      await call("save", x.id, file, old, e.value);
      D.close();
    }
  }
  q.onchange = () => {
    let n = e.value.indexOf(q.value);
    if (n >= 0) {
      e.focus();
      e.setSelectionRange(n, n + q.value.length);
    }
  };
  modal(
    file,
    row(
      ...["Правка", "Раздельно", "Просмотр", "Сравнить"].map((s) =>
        btn(s, () => {
          mode = s;
          show();
        }),
      ),
      q,
      btn("Внешний редактор", () => call("external", x.id, file)),
    ),
    draft ? small("Восстановлен черновик") : null,
    div("split", e, out),
    row(
      main("Сохранить", save),
      btn("Загрузить с диска", async () => {
        baseline = old = await get();
        e.value = old || "";
        e.oninput();
      }),
      file.endsWith("AGENTS.md")
        ? btn("Добавить правила", () => {
            e.value += "\n" + (F.rules || rules);
            e.oninput();
            compare();
          })
        : null,
      select(["Версии", ...versions.map((v) => date(v.time))], "", (s) => {
        let v = versions.find((v) => date(v.time) === s);
        if (v) {
          e.value = v.old;
          e.oninput();
          compare();
        }
      }),
    ),
  );
  if (draft || file.endsWith("AGENTS.md")) compare();
  else show();
}

let previous = [],
  more = new Map();
function events(a) {
  return [
    ...[...H, ...previous].filter((h) => a.some((x) => x.id === h.id)),
    ...a.flatMap((x) =>
      [...(x.info?.commits || []), ...(more.get(x.id) || [])].map((l) => ({
        id: x.id,
        type: "Git",
        time: Number(l.split("\t")[0]) * 1000,
        msg: l.split("\t")[1],
      })),
    ),
  ].sort((a, b) => b.time - a.time);
}
function eventRow(h) {
  let e = el(
    "details",
    el(
      "summary",
      date(h.time) +
        "   ·   " +
        (find(h.id)?.name || "—") +
        "   ·   " +
        h.type +
        "   " +
        h.msg,
    ),
  );
  if (h.type === "Git")
    e.append(
      btn("Коммит и файлы", async () =>
        modal(h.msg, pre(await call("commit", h.id, h.msg.split(" ")[0]))),
      ),
    );
  if (h.log) e.append(pre(h.log));
  return e;
}
function timeline(a) {
  let from = field(F.from),
    to = field(F.to);
  from.type = to.type = "date";
  let all = events(a),
    types = ["Все события", ...new Set(all.map((h) => h.type))],
    projects = ["Все проекты", ...a.map((y) => y.name)];
  let type = select(types, F.eventType, (v) => {
      pref({ eventType: v });
      render();
    }),
    project = select(projects, F.eventProject, (v) => {
      pref({ eventProject: v });
      render();
    });
  let list = all.filter(
    (h) =>
      (!type.selectedIndex || type.value === h.type) &&
      (!project.selectedIndex || project.value === find(h.id)?.name) &&
      match(h.type, h.msg, find(h.id)?.name) &&
      (!from.value || h.time >= +new Date(from.value + "T00:00")) &&
      (!to.value || h.time <= +new Date(to.value + "T23:59:59.999")),
  );
  function set() {
    pref({ from: from.value, to: to.value });
    render();
  }
  from.onchange = to.onchange = set;
  S.append(
    row(
      project,
      type,
      from,
      to,
      btn("Загрузить более ранние", async () => {
        let old = await call("earlier", null, previous.length),
          count = old.length;
        previous.push(...old);
        for (let x of a) {
          let loaded = more.get(x.id) || [];
          let older = await call(
            "moreGit",
            x.id,
            (x.info?.commits?.length || 0) + loaded.length,
          );
          count += older.length;
          more.set(x.id, [...loaded, ...older]);
        }
        render();
        toast("Загружено событий: " + count);
      }),
      ...["Вчера", "7 дней", "30 дней", "Всё"].map((s, i) =>
        btn(s, () => {
          let day = (n) =>
            new Date(Date.now() - 86400000 * n).toLocaleDateString("sv-SE");
          from.value = i === 3 ? "" : day([1, 6, 29][i]);
          to.value = i ? "" : day(1);
          set();
        }),
      ),
      btn("JSON", () =>
        download("history.json", JSON.stringify(list, null, 2)),
      ),
      btn("CSV", () =>
        download(
          "history.csv",
          "\ufeff" +
            list
              .map((h) =>
                [date(h.time), find(h.id)?.name, h.type, h.msg]
                  .map(
                    (v) =>
                      '"' +
                      String(v)
                        .replace(/^[=+@-]/, "'$&")
                        .replaceAll('"', '""') +
                      '"',
                  )
                  .join(";"),
              )
              .join("\r\n"),
        ),
      ),
    ),
    ...list.map(eventRow),
  );
}
function graph(x) {
  let svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", "100%");
  svg.setAttribute("viewBox", "0 0 820 360");
  function shape(tag, a, text, fn) {
    let e = document.createElementNS(svg.namespaceURI, tag);
    for (let k in a) e.setAttribute(k, a[k]);
    e.textContent = text || "";
    e.onclick = fn;
    svg.append(e);
  }
  function pos(y) {
    let n = (P.indexOf(y) * 6.283) / P.length;
    return [410 + 300 * Math.cos(n), 180 + 140 * Math.sin(n)];
  }
  for (let y of P)
    for (let l of y.links || [])
      if (find(l.id)) {
        let [x1, y1] = pos(y),
          [x2, y2] = pos(find(l.id));
        shape("line", { x1, y1, x2, y2, stroke: "#629991", "stroke-width": 2 });
        shape("text", { x: (x1 + x2) / 2, y: (y1 + y2) / 2 }, l.type);
      }
  for (let y of P) {
    let [a, b] = pos(y);
    shape("circle", {
      cx: a,
      cy: b,
      r: 8,
      fill: y === x ? "orange" : "#69dfc3",
    });
    shape("text", { x: a, y: b + 24, "text-anchor": "middle" }, y.name, () =>
      go(y, "Зависимости"),
    );
  }
  let scale = 1;
  function zoom(d) {
    scale = Math.max(0.5, Math.min(3, scale + d));
    svg.style.width = scale * 100 + "%";
  }
  let viewport = div("graph", svg);
  S.append(
    row(
      btn("＋", () => zoom(0.25)),
      btn("−", () => zoom(-0.25)),
      btn("По ширине", () => zoom(1 - scale)),
    ),
    viewport,
  );
  if (P.length > 1)
    S.append(
      btn("Общая задача", () => {
        let goal = field("", "Цель и критерии приёмки", true),
          checks = P.map((y) => {
            let e = field();
            e.type = "checkbox";
            e.checked = !!x && (x === y || linked(x).includes(y.name));
            return e;
          });
        modal(
          "Межпроектная задача",
          goal,
          ...P.map((y, i) => label(y.name, checks[i])),
          main("Подготовить планы", async () => {
            let a = P.filter((_, i) => checks[i].checked);
            if (a.length < 2) return toast("Выберите два проекта");
            await call(
              "plan",
              null,
              a.map((y) => y.id),
              goal.value,
            );
            report(
              a,
              "Проверить связанные проекты",
              goal.value +
                "\n" +
                a
                  .map(
                    (y) =>
                      "План для " +
                      y.name +
                      " — проверить контракты, согласовать изменения, определить тесты и порядок поставки.",
                  )
                  .join("\n"),
            );
          }),
        );
      }),
    );
  for (let plan of x?.plans || []) {
    let body = field(plan.body, "", true);
    S.append(
      box(
        title(plan.goal),
        row(
          ...plan.members
            .map(find)
            .filter(Boolean)
            .map((y) => btn(y.name, () => go(y, "Зависимости"))),
        ),
        body,
        btn("Сохранить план", () =>
          edit(
            x,
            {
              plans: x.plans.map((p) =>
                p.uid === plan.uid ? { ...p, body: body.value } : p,
              ),
            },
            "План",
            plan.goal,
          ),
        ),
        btn("Контекст системы", () =>
          report(
            plan.members.map(find).filter(Boolean),
            "Проверить связанные проекты",
            plan.goal,
          ),
        ),
      ),
    );
  }
  if (!x || P.length < 2) return;
  let targets = P.filter((y) => y !== x),
    sel = select(targets.map((y) => y.name)),
    kind = select(
      "Использует API|Предоставляет API|Общая база данных|Общая библиотека|Общая авторизация|Общая инфраструктура|Клиент и сервер|Общие спецификации|Зависимость сборки|Другая".split(
        "|",
      ),
    ),
    docsField = field("", "Связанные документы"),
    interfaces = field("", "Интерфейсы взаимодействия"),
    remarks = field("", "Примечания"),
    desc = field("", "Описание связи", true);
  S.append(
    row(
      x.name + " → ",
      sel,
      kind,
      main("Связать", () =>
        edit(x, {
          links: [
            ...(x.links || []),
            {
              id: targets[sel.selectedIndex].id,
              type: kind.value,
              desc: desc.value,
              documents: docsField.value,
              interfaces: interfaces.value,
              notes: remarks.value,
            },
          ],
        }),
      ),
      btn("Анализ последствий", () =>
        report(
          [x, ...P.filter((y) => linked(x).includes(y.name))],
          "Проверить связанные проекты",
        ),
      ),
    ),
    desc,
    row(docsField, interfaces, remarks),
  );
  for (let l of x.links || [])
    S.append(
      row(
        [
          l.type + " → " + find(l.id)?.name,
          l.desc,
          l.documents,
          l.interfaces,
          l.notes,
        ]
          .filter(Boolean)
          .join(" · "),
        btn("Убрать", () => edit(x, { links: x.links.filter((y) => y !== l) })),
      ),
    );
}
const prompts =
  "Исследовать проект|Подготовить спецификацию|Создать техническое задание|Реализовать задачу|Продолжить работу|Исправить ошибку|Провести ревью|Проверить архитектуру|Проверить связанные проекты|Написать тесты|Провести рефакторинг|Обновить документацию|Проверить соответствие спецификации|Подготовить отчёт|Завершить изменение|Передать контекст в новый чат".split(
    "|",
  );
function report(a, op = "", task = "") {
  let write = [3, 4, 5, 9, 10, 11, 14].includes(prompts.indexOf(op)),
    e = field("", "", true);
  e.style.height = "55vh";
  function fill(mode) {
    let context = a
      .map((x) => {
        let { i, status } = summary(x),
          ts = items(x),
          line = (s, v) => s + " — " + (v || "нет данных"),
          next = ts.find((t) => ![4, 6, 7].includes(t.stage));
        return [
          "## " + x.name,
          x.root,
          x.description,
          line("Ветка", status),
          line("Изменения", i.changes?.join(", ")),
          line("Далее", next?.name || "Проверить актуальность требований"),
          ...(mode === "Кратко"
            ? []
            : [
                line("Коммиты", i.commits?.slice(0, 5).join("\n")),
                line("Файлы", i.status),
                line("Связи", linked(x).join(", ")),
                line(
                  "Интерфейсы и договорённости",
                  x.links
                    ?.map((l) =>
                      [
                        l.type,
                        find(l.id)?.name,
                        l.desc,
                        l.documents,
                        l.interfaces,
                        l.notes,
                      ]
                        .filter(Boolean)
                        .join(" · "),
                    )
                    .join("\n"),
                ),
                line(
                  "Планы",
                  x.plans?.map((p) => p.goal + "\n" + p.body).join("\n"),
                ),
                line(
                  "Последние события задач",
                  H.filter((h) => h.id === x.id && h.type === "Задача")
                    .slice(0, 8)
                    .map((h) => date(h.time) + " " + h.msg)
                    .join("\n"),
                ),
                line(
                  "Ошибки",
                  H.filter((h) => h.id === x.id && h.type === "Ошибка")
                    .slice(0, 4)
                    .map((h) => h.msg)
                    .join(", "),
                ),
                line(
                  "Недавно выполнено",
                  H.filter((h) => h.id === x.id && h.type === "Выполнено")
                    .slice(0, 8)
                    .map((h) => date(h.time) + " " + h.msg)
                    .join("\n"),
                ),
                line(
                  "Решения",
                  H.filter((h) => h.id === x.id && h.type === "Решение")
                    .slice(0, 5)
                    .map((h) => h.msg)
                    .join("\n"),
                ),
                line("Заметки", x.notes),
                line(
                  "Требования и критерии приёмки см. в документах",
                  docs(x)
                    .filter((d) => !d.includes("/archive/"))
                    .join("\n"),
                ),
                line(
                  "Задачи",
                  ts
                    .map(
                      (t) =>
                        cols[t.stage] +
                        " · " +
                        t.name +
                        " " +
                        (t.m.description || ""),
                    )
                    .join("\n"),
                ),
                x.template,
              ]),
        ]
          .filter(Boolean)
          .join("\n");
      })
      .join("\n\n");
    e.value = [
      op
        ? write
          ? "Моя просьба: выполни приложенное техническое задание полностью, приступай к реализации."
          : "Только анализ. Не изменяй код или файлы."
        : "",
      op,
      task,
      context,
      op ? F.template : "",
      op
        ? "Сначала прочитай AGENTS.md и требования OpenSpec. Для каждого проекта составь отдельный план. Укажи риски для связанных систем. Не выполняй Git-запись. " +
          (write
            ? "Обнови tasks.md по факту и запусти профильные тесты."
            : "Предложи проверки.") +
          " В отчёте перечисли результаты, файлы, проверки и ограничения."
        : "",
    ]
      .filter(Boolean)
      .join("\n\n")
      .replace(
        /-----BEGIN [^-]+-----[\s\S]*?(?:-----END [^-]+-----|$)|^.*(?:\.env|token|password|secret|api.key|sk-|ghp_).*$/gim,
        "[скрыто]",
      );
  }
  fill("Полный");
  modal(
    op || "Где мы остановились?",
    row(
      btn("Кратко", () => fill("Кратко")),
      btn("Подробно", () => fill("Полный")),
      btn("Новый чат", () => report(a, prompts.at(-1), task)),
    ),
    e,
    row(
      btn("Включить критерии из OpenSpec", async () => {
        for (let x of a) {
          let text = await call("criteria", x.id);
          e.value += "\n\n" + x.name + "\n" + (text || "Критерии не найдены");
        }
      }),
      main("Копировать", async () => {
        e.value = await call("maskPrompt", null, e.value);
        await navigator.clipboard.writeText(e.value);
        toast("Скопировано");
      }),
      btn("Markdown", () => download("context.md", e.value)),
      a.length === 1 && op && !write
        ? btn("Запустить анализ в Codex CLI", () => {
            if (
              confirm(
                "Передать текст и разрешить Codex читать проект? Возможны расходы по тарифу.",
              )
            )
              run(a[0], "Codex", e.value);
          })
        : null,
    ),
  );
}
let protectedProfile = false;
async function templates(x, q) {
  let all = (await call("catalog")).filter((t) => !t.id || t.id === x?.id);
  let name = field("", "Название"),
    body = field("", "Текст запроса", true),
    scope = select(x ? ["Проект", "Все проекты"] : ["Все проекты"]);
  body.style.height = "28vh";
  let id;
  function load(t) {
    id = t?.uid;
    name.value = t?.name || "";
    body.value = t?.text || "";
    scope.value = t?.id ? "Проект" : "Все проекты";
  }
  let list = div(
    "grid",
    all.map((t) =>
      btn((t.id ? "Проект" : "Общий") + " · " + t.name, () => load(t)),
    ),
  );
  modal(
    "Шаблоны заданий",
    list,
    row(
      btn("Новый", () => load()),
      name,
      scope,
    ),
    small(
      "Подстановки — {проект}, {путь}, {задача}, {связи}. Шаблон добавляется к инструкции выбранного действия.",
    ),
    body,
    row(
      main("Сохранить шаблон", async () => {
        await call("catalog", null, {
          uid: id,
          id: scope.value === "Проект" ? x.id : null,
          name: name.value,
          text: body.value,
        });
        await templates(x, q);
      }),
      q
        ? btn("Вставить в задание", () => {
            let values = {
              проект: x.name,
              путь: x.root,
              задача: q.value,
              связи: linked(x).join(", "),
            };
            q.value = body.value.replace(
              /\{(проект|задача|путь|связи)\}/g,
              (_, k) => values[k],
            );
            q.dataset.dirty = "1";
            D.close();
          })
        : null,
      btn("Удалить шаблон", async () => {
        if (id && confirm("Удалить шаблон?")) {
          await call("catalog", null, { uid: id, remove: true });
          await templates(x, q);
        }
      }),
    ),
  );
}
function options() {
  S.append(
    row(
      btn("Каталог шаблонов", () => templates()),
      btn(
        protectedProfile
          ? "Отключить защиту Windows"
          : "Защитить данные Windows",
        async () => {
          if (
            confirm(
              protectedProfile
                ? "Хранить значения SQLite открыто?"
                : "Зашифровать значения в SQLite средствами Windows? Восстановление новых копий потребует того же профиля Windows. Сохраните переносимую копию заранее.",
            )
          ) {
            await call("protect", null, !protectedProfile);
            await sync();
          }
        },
      ),
    ),
    small(
      "Защита распространяется на значения SQLite. Экспорт JSON, CSV и Markdown остаётся открытым.",
    ),
  );
  let template = field(F.template, "", true),
    r = field(F.rules || rules, "", true);
  S.append(
    row(
      select(["Тёмная", "Светлая", "Системная"], F.theme, (v) => {
        pref({ theme: v });
        render();
      }),
      select(["85%", "100%", "115%", "130%"], F.zoom || "100%", (v) => {
        pref({ zoom: v });
        render();
      }),
      ...Object.entries({
        compact: "Компактно",
        tray: "В трей",
        notify: "Уведомления",
      }).map(([k, s]) =>
        btn((F[k] ? "✓ " : "") + s, () => {
          pref({ [k]: !F[k] });
          render();
        }),
      ),
    ),
    label("Общий шаблон Codex", template),
    label("Правила AGENTS.md", r),
    main("Сохранить", () =>
      pref({ template: template.value, rules: r.value }).then(() =>
        toast("Сохранено"),
      ),
    ),
    title("Данные"),
    row(
      btn("Экспорт настроек", () => download("prefs.json", JSON.stringify(F))),
      btn("Импорт настроек", () => call("import", null, "prefs")),
      btn("Реестр", () =>
        download(
          "projects.json",
          JSON.stringify(
            P.map(({ name, root, groups }) => ({ name, root, groups })),
          ),
        ),
      ),
      btn("Копия SQLite", () => download("manager.sqlite")),
      btn("Восстановить", () => {
        if (
          confirm(
            "Заменить реестр и перезапустить? Выбирайте только собственные доверенные копии.",
          )
        )
          call("import");
      }),
      btn("Мастер", () => wizard(0)),
    ),
  );
}
async function wizard(i) {
  let s = [
      "Добро пожаловать в SpecManager",
      "Проверка инструментов",
      "Выбор проектов",
      "Обнаружение OpenSpec",
      "Инициализация",
      "Группы и связи",
      "Шаблоны Codex",
      "Начало работы",
    ][i],
    v = div("");
  if (i === 1) {
    tools = await call("tools");
    tools.forEach((t, n) =>
      v.append(
        pre(["Git", "Node", "Codex CLI", "OpenSpec"][n] + " · " + t.log),
      ),
    );
    v.append(
      "Git for Windows и Codex CLI доступны отдельно. После установки перезапустите приложение.",
    );
  }
  if (i === 1)
    for (let [n, id] of [
      [0, "Git.Git"],
      [2, "OpenAI.Codex"],
    ])
      if (tools[n].code !== 0)
        v.append(
          btn("Установить " + id, async () => {
            if (
              confirm(
                "Запустить установку " + id + " через Windows Package Manager?",
              )
            )
              v.append(pre((await call("install", null, id)).log));
          }),
        );
  if (i === 2)
    v.append(
      btn("Выбрать каталоги", () => call("add")),
      btn("Поиск", () => call("find")),
    );
  if (i === 3 || i === 4)
    for (let x of P)
      v.append(
        row(
          x.name,
          x.info?.os ? "OpenSpec" : x.info?.stamp ? "Нет OpenSpec" : "Ожидание",
          i === 4 && x.info?.stamp && !x.info.os
            ? btn("Инициализировать", async () => {
                if (
                  confirm(
                    x.root +
                      "\n" +
                      (await call("preview", x.id, "Инициализация")) +
                      "\nПродолжить?",
                  )
                ) {
                  await call("run", x.id, "Инициализация");
                  v.append(small("Запущено. Результат в разделе Операции."));
                }
              })
            : null,
        ),
      );
  if (i === 3 || i === 4)
    v.append(
      btn("Обновить", async () => {
        await sync();
        wizard(i);
      }),
    );
  if (i === 5)
    for (let x of P) {
      let groups = field(x.groups, "Группы через запятую"),
        targets = P.filter((y) => y !== x),
        sel = select(["Без новой связи", ...targets.map((y) => y.name)]);
      v.append(
        box(
          x.name,
          row(
            groups,
            sel,
            btn("Сохранить", async () => {
              let y = targets[sel.selectedIndex - 1];
              await edit(x, {
                groups: groups.value,
                links: y
                  ? [...(x.links || []), { type: "Другая", id: y.id }]
                  : x.links || [],
              });
              toast("Сохранено");
            }),
          ),
        ),
      );
    }
  if (i === 6) {
    let e = field(F.template, "Общий шаблон Codex", true);
    v.append(
      e,
      btn("Сохранить шаблон", () =>
        pref({ template: e.value }).then(() => toast("Сохранено")),
      ),
    );
  }
  modal(
    i + 1 + "/8   " + s,
    box(
      i === 0
        ? "Локальный центр разработки. Подключайте только доверенные каталоги. Для начала перетащите папки в окно или пройдите настройку."
        : v,
    ),
    main(i === 7 ? "Открыть панель" : "Далее", () =>
      i === 7 ? go(null) : wizard(i + 1),
    ),
  );
  pref({ started: true });
}
function render() {
  document.body.className =
    (F.theme === "Светлая" ||
    (F.theme === "Системная" &&
      matchMedia("(prefers-color-scheme:light)").matches)
      ? "light "
      : "") + (F.compact ? "compact" : "");
  document.body.style.zoom = F.zoom || "100%";
  document.body.style.height = (100 / parseFloat(F.zoom || 100)) * 100 + "vh";
  A.hidden = !!F.hide;
  A.replaceChildren(
    div("logo", el("b", "◈  "), "SpecManager"),
    ...[
      "Обзор",
      "Задачи",
      "Зависимости",
      "История",
      "Операции",
      "Настройки",
    ].map((s) =>
      btn(
        s === "Обзор" ? "Главная панель" : s,
        () => go(null, s),
        !X && page === s ? "on" : "",
      ),
    ),
    small("Проекты   /   " + P.length),
    ...P.filter((x) => !x.archive).map((x) =>
      btn((x.icon || "◇") + "  " + x.name, () => go(x), X === x ? "on" : ""),
    ),
    btn("＋ Подключить", () => call("add")),
  );
  $("#actions").replaceChildren(
    btn("☰", () => {
      pref({ hide: !F.hide });
      render();
    }),
    btn("↻ Обновить", () => call("refresh", X?.id)),
    btn("Операции · " + J.filter((j) => !j.end).length, () =>
      go(null, "Операции"),
    ),
    main("Где мы остановились?", () =>
      report(
        X
          ? [X]
          : P.filter(
              (x) =>
                !F.group ||
                F.group === "Все группы" ||
                split(x.groups).includes(F.group),
            ),
      ),
    ),
  );
  let x = X,
    a = x ? [x] : P;
  S.replaceChildren(
    el("h1", x ? x.name : page === "Обзор" ? "Главная панель" : page),
  );
  if (x)
    S.append(
      row(tabs.map((s) => btn(s, () => go(x, s), s === page ? "on" : ""))),
      small(x.info?.error || x.root),
    );
  if (page === "Обзор") {
    if (x)
      S.append(
        card(x),
        pre(x.description),
        btn("Проводник", () => call("folder", x.id)),
      );
    else dashboard();
  } else if (page === "Задачи") board(a);
  else if (page === "Зависимости") graph(x);
  else if (page === "История") timeline(a);
  else if (page === "Настройки") x ? settings(x) : options();
  else if (page === "Операции") {
    S.append(
      title("Технический журнал"),
      ...J.map((j) =>
        box(
          row(
            find(j.id)?.name,
            j.op,
            j.state,
            j.start ? date(j.start) : "",
            j.start
              ? Math.round(((j.end || Date.now()) - j.start) / 1000) + " с"
              : "",
            !j.end ? btn("Отмена", () => call("cancel", null, j.uid)) : null,
          ),
          pre(j.log),
        ),
      ),
      ...H.filter((h) => h.log).map(eventRow),
    );
  } else if (page === "Изменения") changes(x);
  else if (page === "Git") {
    let i = x.info || {};
    S.append(
      pre(i.warning || i.base),
      pre(i.status),
      pre(i.branches),
      btn("Различия", async () =>
        modal("Git diff", pre(await call("diff", x.id))),
      ),
      ...events([x])
        .filter((h) => h.type === "Git")
        .map(eventRow),
    );
  } else if (page === "Codex") {
    let q = field("", "Задача, критерии приёмки и ограничения", true);
    S.append(
      btn("Шаблоны заданий", () => templates(x, q)),
      q,
      div(
        "grid",
        prompts.map((s) => btn(s, () => report([x], s, q.value))),
      ),
    );
  } else if (page === "Заметки") {
    let e = field(x.notes, "", true);
    S.append(
      e,
      row(
        ...["Заметка", "Решение", "Отчёт Codex"].map((s) =>
          btn("Сохранить · " + s, () =>
            edit(x, { notes: e.value }, s, e.value),
          ),
        ),
      ),
    );
  } else {
    let file = field("", "docs/guide.md");
    S.append(
      row(
        btn("AGENTS.md", () => editor(x, "AGENTS.md")),
        file,
        btn("Открыть или создать", () => editor(x, file.value)),
      ),
      ...docs(x)
        .filter(
          (d) =>
            match(d) &&
            {
              Архив: d.includes("/archive/"),
              Спецификации: d.includes("/specs/"),
              Архитектура: /design|arch|adr/i.test(d),
              Документация: true,
            }[page],
        )
        .map((d) => row(btn(d, () => editor(x, d)))),
    );
  }
}
async function sync() {
  let s = await call("state");
  P = s.projects;
  protectedProfile = s.protected;
  J = s.jobs;
  H = s.history;
  F = s.prefs;
  X = find(F.id);
  page = F.page || "Обзор";
  if (first) {
    first = false;
    Q.value = F.q || "";
    if (!F.started && !location.search) wizard(0);
  }
  if (!S.querySelector("[data-dirty]")) render();
}
S.oninput = (ev) => {
  if (
    ["INPUT", "TEXTAREA"].includes(ev.target.tagName) &&
    ev.target.type !== "checkbox"
  )
    ev.target.dataset.dirty = "1";
};
S.addEventListener(
  "click",
  (ev) => {
    if (ev.target.closest("button"))
      S.querySelectorAll("[data-dirty]").forEach((e) => delete e.dataset.dirty);
  },
  true,
);
api.listen(sync);
sync();
setInterval(() => {
  if (page === "Операции" && J.some((j) => !j.end)) sync();
}, 1000);
Q.oninput = () => {
  pref({ q: Q.value });
  if (
    !["Настройки", "Заметки", "Codex", "Зависимости", "Изменения"].includes(
      page,
    )
  )
    render();
};
window.ondragover = (e) => e.preventDefault();
window.ondrop = (e) => {
  e.preventDefault();
  if (e.dataTransfer.files.length) api.drop([...e.dataTransfer.files]);
};
window.onkeydown = (e) => {
  if (e.ctrlKey && e.code === "KeyK") {
    e.preventDefault();
    Q.focus();
  }
  if (
    e.ctrlKey &&
    e.code === "KeyS" &&
    D.open &&
    D.querySelector(".split textarea")
  ) {
    e.preventDefault();
    D.querySelector(".primary")?.click();
  }
  if (e.ctrlKey && e.shiftKey && e.code === "KeyP") {
    let q = field("", "Найти действие, проект, задачу или документ"),
      out = div("");
    let entries = [
      ...tabs
        .filter(
          (t) =>
            X ||
            ["Обзор", "История", "Задачи", "Зависимости", "Настройки"].includes(
              t,
            ),
        )
        .map((t) => [t, () => go(X, t)]),
      ["Подключить проект", () => call("add")],
      ["Где мы остановились?", () => report(X ? [X] : P)],
      ...P.flatMap((x) => [
        [x.name, () => go(x)],
        ...items(x).map((t) => [x.name + " · " + t.name, () => detail(t)]),
        ...docs(x).map((d) => [x.name + " · " + d, () => editor(x, d)]),
      ]),
    ];
    q.oninput = () =>
      out.replaceChildren(
        ...entries
          .filter(([n]) => n.toLowerCase().includes(q.value.toLowerCase()))
          .slice(0, 50)
          .map(([n, fn]) => row(btn(n, fn))),
      );
    q.oninput();
    modal("Быстрый переход", q, out);
    q.focus();
  }
};
