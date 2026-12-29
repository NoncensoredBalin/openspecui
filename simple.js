import { createPatch } from "diff";
const change = (x, op, id, options = {}) =>
  api.call("flow", x.id, { op, id, ...options });
const filterLinks = (P, x) =>
  P.filter(
    (y) =>
      y !== x &&
      (x.links?.some((l) => l.id === y.id) ||
        y.links?.some((l) => l.id === x.id)),
  );
const inside = (x, id) => x.info?.changes?.includes(id);
const entry = (x, id) => {
  const w = x.flow.work[id];
  return w && Object.hasOwn(x.flow.work, id) && !(w.archived && inside(x, id))
    ? w
    : {};
};
const available = (x) => x.info?.stamp && !x.info.error;
const names = (x) => [
  ...new Set([
    ...(x.info?.changes || []),
    ...Object.keys(x.flow.work).filter(
      (k) =>
        !x.info?.docs?.some(
          (d) => d.includes("/archive/") && d.includes("-" + k + "/"),
        ),
    ),
  ]),
];
const titleOf = (x, id) =>
  entry(x, id).goal || x.info?.outlines?.[id]?.title || id;
export function simple(ctx) {
  const {
    A,
    S,
    D,
    Q,
    P,
    F,
    X,
    H,
    J,
    page,
    go,
    call,
    pref,
    el,
    div,
    small,
    row,
    btn,
    main,
    label,
    field,
    title,
    pre,
    modal,
    toast,
    items,
    editor,
    run,
    glyph,
    timeline,
    options,
    operations,
    find,
    refresh,
  } = ctx;
  const group = (x, id) =>
    P.filter(
      (y) => entry(x, id).group && entry(y, id).group === entry(x, id).group,
    );
  const grouped = new Map();
  function tasksFor(x, id) {
    if (!grouped.has(x)) {
      const byFile = new Map();
      for (const task of items(x)) {
        if (!byFile.has(task.file)) byFile.set(task.file, []);
        byFile.get(task.file).push(task);
      }
      grouped.set(x, byFile);
    }
    return grouped.get(x).get("openspec/changes/" + id + "/tasks.md") || [];
  }
  function state(x, id) {
    const w = entry(x, id),
      o = x.info?.outlines?.[id],
      tasks = tasksFor(x, id);
    const done = tasks.filter((t) => t.done).length;
    let stage = "Ожидаем документы";
    if (!available(x)) stage = "Нет доступа";
    else if (w.completed && w.completed === o?.revision) stage = "Принято";
    else if (w.approved && w.approved !== o?.version) stage = "План изменён";
    else if (w.approved)
      stage =
        done === tasks.length && done ? "Проверить результат" : "В работе";
    else if (o?.proposal && tasks.length) stage = "Проверить предложение";
    else if (inside(x, id)) stage = "Черновик";
    else if (w.impact) stage = "Проверить влияние";
    return { stage, done, tasks, w };
  }
  const panel = (name, ...nodes) => {
    const d = el("details", el("summary", name), ...nodes);
    return d;
  };
  function heading(name, ...controls) {
    S.append(div("desk-heading", el("h1", name), row(...controls)));
  }
  const active = P.filter((x) => !x.archive);
  const unavailable = (x) =>
    x.info?.error
      ? x.info.error +
        (x.info.lastRead
          ? " · Последнее чтение " + ctx.date(x.info.lastRead)
          : "")
      : "Читаем папку…";
  function dependency(w, id) {
    for (const dep of w.deps || [w.dep].filter(Boolean)) {
      const y = find(dep);
      if (!y || !available(y)) return "Связанный проект недоступен";
      const prev = entry(y, id);
      if (
        !prev.completed ||
        prev.group !== w.group ||
        (!prev.archived && prev.completed !== y.info?.outlines?.[id]?.revision)
      )
        return "Ожидает проверки · " + y.name;
    }
    return "";
  }
  function shell() {
    ctx.sidebar(() => attach("add"));
    S.replaceChildren();
    S.dataset.page = page;
    S.classList.remove("project");
  }
  async function attach(op, files) {
    const ids = files ? await api.drop(files) : await call(op);
    if (ids?.length) await setup(ids);
  }
  async function setup(ids, after) {
    const list = (await call("state")).projects.filter((x) =>
      ids.includes(x.id),
    );
    const out = div("setup-list"),
      chosen = [],
      apply = main("Подготовить", async () => {
        apply.disabled = true;
        const selected = chosen.filter((c) => c.check.checked);
        for (const c of chosen) c.check.disabled = true;
        for (const { x, check, token, result } of selected) {
          try {
            await call("run", x.id, "Инициализация", { token });
            result.textContent = "В очереди";
            check.disabled = true;
          } catch (e) {
            result.textContent = e.message;
            check.disabled = false;
            check.checked = false;
          }
        }
        const update = async () => {
          if (!out.isConnected || !D.open) return;
          const s = await call("state");
          let running = false;
          for (const c of selected.filter((c) => c.check.disabled)) {
            const j = s.jobs
              .filter((j) => j.id === c.x.id && j.op === "Инициализация")
              .at(-1);
            c.result.textContent = j?.state || "Проверяем";
            if (
              !j?.end ||
              (j.state === "Завершено" &&
                s.projects.some(
                  (x) =>
                    x.id === c.x.id &&
                    !x.info?.os &&
                    !x.info?.error &&
                    x.info?.stamp < j.end,
                ) &&
                Date.now() - j.end < 8000)
            )
              running = true;
            else if (j.state !== "Завершено") {
              c.check.disabled = false;
              c.check.checked = false;
              c.result.textContent += " · " + (j.log || "").slice(0, 200);
            }
          }
          if (running) setTimeout(update, 650);
          else {
            apply.hidden = true;
            out.append(
              main("Продолжить", async () => {
                D.close();
                await refresh();
                if (after) after();
                else go(null);
              }),
              btn("Повторить проверку", () => setup(ids, after)),
            );
          }
        };
        await update();
      });
    function count() {
      const n = chosen.filter((c) => c.check.checked).length;
      apply.disabled = !n;
      apply.textContent = "Подготовить выбранные · " + n;
    }
    for (const x of list) {
      const result = small(""),
        check = field();
      check.type = "checkbox";
      let details = null;
      try {
        const plan = await change(x, "setup");
        if (plan.exists.includes("openspec"))
          result.textContent = "OpenSpec уже подключён";
        else if (plan.blocked) {
          result.textContent =
            "Есть инструкции. Автоматическая запись пропущена.";
          details = panel(
            "Сравнить инструкции",
            pre(await call("doc", x.id, "AGENTS.md")),
            title("Предлагаемые правила"),
            pre(ctx.rules),
            small(
              "Существующие навыки Codex проверяйте отдельно. Самостоятельная настройка доступна в экспертном режиме.",
            ),
          );
        } else {
          details = panel(
            "Какие файлы изменятся",
            pre(await call("preview", x.id, "Инициализация")),
          );
          check.checked = true;
          check.onchange = count;
          chosen.push({ x, check, token: plan.token, result });
          result.textContent =
            "Будут созданы документы OpenSpec и инструкции Codex";
        }
      } catch (e) {
        result.textContent = e.message;
      }
      out.append(
        el(
          "article",
          row(check.checked ? check : null, el("strong", x.name)),
          small(x.root),
          result,
          details,
        ),
      );
    }
    count();
    modal(
      "Подготовить проекты для Codex?",
      small(
        "Изменения затронут только выбранные папки. Перед подтверждением проверьте пути.",
      ),
      out,
      row(
        apply,
        btn("Позже", () => D.close()),
      ),
    );
  }
  async function prompt(x, text, guard, plan) {
    const clean = await call("maskPrompt", null, text);
    const e = field(clean, "", true);
    e.className = "request";
    const status = small(
      plan
        ? "Подтвердите изменения для запуска Codex CLI или скопируйте запрос в чат."
        : "Вставьте текст в чат проекта " + x.name + ". Отправка вручную.",
    );
    modal(
      "Запрос для Codex · " + x.name,
      small(x.root),
      e,
      row(
        plan
          ? main("Реализовать", async () =>
              run(x, "Codex · Реализация", await guard(e.value), plan),
            )
          : null,
        (plan ? btn : main)("Скопировать", async () => {
          const value = guard
            ? await guard(e.value)
            : await call("maskPrompt", null, e.value);
          e.value = value;
          await navigator.clipboard.writeText(value);
          status.textContent = "Скопировано. Вставьте в чат " + x.name;
        }),
        btn("Закрыть", () => D.close()),
      ),
      status,
    );
  }
  const context = (x) =>
    [
      "Проект " + x.name,
      "Папка " + x.root,
      x.description,
      "Учитывай AGENTS.md и действующую архитектуру. Не читай и не передавай секреты. Веди документацию на русском.",
    ]
      .filter(Boolean)
      .join("\n");
  function research(x) {
    return prompt(
      x,
      context(x) +
        "\nИсследуй существующий проект без правок кода. Опиши назначение, функции, архитектуру, данные, API, зависимости и риски с путями к источникам. Отделяй предположения от фактов. Сохрани описание в openspec/project.md. Подготовь документацию в стандартных спецификациях OpenSpec. Не заменяй существующие требования без сравнения и согласования. В openspec/recommendations.md добавь только новые рекомендации, по одной строке вида «- Проблема — последствия — предложение (путь к источнику)». Не создавай задачи без решения пользователя.",
    );
  }
  async function plan(x, id, goal, comment = "", peers = [], direct = false) {
    await change(x, "touch", id);
    const spec = "openspec/changes/" + id + "/";
    const deliver = direct
      ? async (project, request) => {
          const e = field(request, "", true);
          e.className = "request";
          modal(
            "Подготовить план · " + project.name,
            small(
              "Codex получит право записи в проект. Инструкция ограничивает работу документами, технически доступны и исходники.",
            ),
            e,
            main("Подготовить документы", () =>
              run(project, "Codex · Реализация", e.value, { planning: true }),
            ),
          );
        }
      : prompt;
    return deliver(
      x,
      [
        context(x),
        "Задание: " + goal,
        entry(x, id).criteria,
        comment && "Замечания: " + comment,
        peers.length &&
          "Проверь влияние на связанные проекты в режиме чтения. Составь общий план и опиши порядок, контракты и отдельные шаги по каждому затронутому проекту. Не меняй другие репозитории. " +
            peers.map((y) => y.name + " · " + y.root).join(", "),
        "Сначала изучи проект и задай уточняющие вопросы. Подготовь только документацию изменения " +
          spec +
          " по действующей схеме OpenSpec. Если каталог существует, продолжи работу без потери правок. В proposal.md простыми словами изложи результат, сценарий, риски, проекты и критерии приёмки. Подготовь требования, решение и tasks.md с проверяемыми шагами и тестами. Проверь OpenSpec. Остановись для согласования. Не меняй код и не приступай к реализации.",
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }
  function idea(x, ref = "") {
    if (!available(x)) return toast("Дождитесь проверки папки");
    const text = field(
      ref || x.flow.draft || "",
      "Например, хочу добавить вход через Telegram",
      true,
    );
    text.maxLength = 18000;
    text.oninput = () => {
      x.flow.draft = text.value;
      return change(x, "draft", null, { text: text.value });
    };
    D.addEventListener("close", () => refresh(), { once: true });
    const slug = field("change-" + crypto.randomUUID().slice(0, 8));
    const peers = filterLinks(P, x),
      boxes = peers.map((y) => {
        const check = field();
        check.type = "checkbox";
        return check;
      });
    const mode = el(
      "select",
      ...["Сначала подготовить план", "Сразу реализовать", "Только анализ"].map(
        (t) => new Option(t, t),
      ),
    );
    const method = el(
      "select",
      ...["Подготовить текст для чата", "Запустить через Codex CLI"].map(
        (t) => new Option(t, t),
      ),
    );
    const submit = main(
      x.info.os ? "Подготовить запрос" : "Подготовить проект",
      async () => {
        const goal = text.value.trim(),
          id = slug.value.trim();
        if (!goal) {
          text.focus();
          return;
        }
        if (mode.selectedIndex) {
          const analysis = mode.selectedIndex === 2;
          const request =
            (analysis
              ? "Только анализ. Не изменяй файлы."
              : "Моя просьба: выполни приложенное техническое задание полностью, приступай к реализации.") +
            "\n" +
            context(x) +
            "\n" +
            goal;
          if (!method.selectedIndex) return prompt(x, request);
          if (
            analysis &&
            !confirm("Передать запрос Codex CLI для анализа? Возможны расходы.")
          )
            return;
          return run(x, analysis ? "Codex" : "Codex · Реализация", request);
        }
        if (!x.info.os) {
          await change(x, "draft", null, { text: goal });
          return setup([x.id], () => idea(find(x.id), ref));
        }
        const related = peers.filter((_, i) => boxes[i].checked);
        await change(x, "idea", id, {
          goal,
          ref,
          members: related.map((y) => y.id),
        });
        await plan(x, id, goal, "", related, method.selectedIndex === 1);
      },
    );
    modal(
      "Новое задание · " + x.name,
      label("Что хотите сделать?", text),
      row(label("Как выполнить", mode), label("Способ передачи", method)),
      peers.length
        ? panel(
            "Проверить влияние на связанные проекты",
            ...peers.map((y, i) => label(y.name, boxes[i])),
            small(
              "Создадим связанные черновики для анализа в отдельных чатах. Каждый выбранный проект должен быть подготовлен.",
            ),
          )
        : null,
      panel("Параметры OpenSpec", label("Имя изменения", slug)),
      submit,
    );
    mode.onchange = method.onchange = () => {
      D.querySelectorAll("details").forEach(
        (d) => (d.hidden = !!mode.selectedIndex),
      );
      submit.textContent =
        !mode.selectedIndex && !x.info.os
          ? "Подготовить проект"
          : method.selectedIndex
            ? "Продолжить"
            : "Подготовить запрос";
    };
    text.focus();
  }
  function chooseProject() {
    if (!active.length) return attach("add");
    if (active.length === 1) return idea(active[0]);
    modal(
      "Для какого проекта?",
      ...active.map((x) =>
        btn(x.name + " · " + x.root, () => idea(x), "doc-link"),
      ),
    );
  }
  function workRow(x, id) {
    const { stage, tasks, done } = state(x, id),
      pinned = x.flow.pin === id;
    const progress = el("progress");
    progress.max = tasks.length || 1;
    progress.value = done;
    const body = div(
      "work-copy",
      el("strong", titleOf(x, id)),
      small(
        (dependency(entry(x, id), id) || stage) +
          (tasks.length ? " · " + done + " из " + tasks.length : ""),
      ),
      tasks.length ? progress : null,
    );
    const act = main(
      stage === "Принято"
        ? "Итоги"
        : stage === "Проверить предложение"
          ? "Ознакомиться"
          : stage === "Ожидаем документы"
            ? "Открыть идею"
            : "Продолжить",
      () => resume(x, id),
    );
    return div(
      "work-row",
      body,
      row(
        btn(pinned ? "Открепить" : "Закрепить", () =>
          change(x, "pin", pinned ? null : id),
        ),
        act,
      ),
    );
  }
  function recommendations(x) {
    const list = x.info?.suggestions || [];
    if (!list.length)
      S.append(
        small("Рекомендаций пока нет. После исследования они появятся здесь."),
      );
    for (const ref of list) {
      const status = x.flow.decisions["r:" + ref];
      const b = el(
        "article",
        el("strong", ref),
        small(status || "К рассмотрению"),
        row(
          ...(status && status !== "Рассмотреть"
            ? [
                btn("Вернуть", () =>
                  change(x, "decision", null, { ref, state: "Рассмотреть" }),
                ),
              ]
            : [
                main("Создать задание", () => idea(x, ref)),
                ...["Отложено", "Отклонено"].map((state, i) =>
                  btn(i ? "Отклонить" : "Отложить", () =>
                    change(x, "decision", null, { ref, state }),
                  ),
                ),
              ]),
        ),
      );
      S.append(b);
    }
  }
  function resume(x, id) {
    const { w, tasks, stage } = state(x, id),
      next = tasks.find(
        (t) =>
          !t.done &&
          ![4, 7].includes(t.stage) &&
          !t.m.requires?.some(
            (k) => !items(x).some((a) => a.key === k && a.done),
          ),
      );
    const others = group(x, id).filter((y) => y !== x);
    const order = selectDependency(x, id, w, others);
    const list = div("steps");
    function show(start = 0) {
      list.lastElementChild?.matches("button.more") &&
        list.lastElementChild.remove();
      for (const t of tasks.slice(start, start + 40))
        list.append(
          btn(
            (t.done ? "✓ " : t.stage === 4 ? "Блокировка · " : "○ ") + t.name,
            () => ctx.detail(t),
            "doc-link",
          ),
        );
      if (tasks.length > start + 40)
        list.append(btn("Показать ещё", () => show(start + 40), "more"));
    }
    show();
    const archive =
      stage === "Принято"
        ? btn("Архивировать", () => {
            const paths = x.info.docs.filter((f) =>
              f.startsWith("openspec/changes/" + id + "/"),
            );
            modal(
              "Перенести задание в архив?",
              small(x.name + " · " + x.root),
              el(
                "p",
                "OpenSpec перенесёт задание в архив и может обновить действующие требования. Будет создан резервный снимок документов.",
              ),
              pre(paths.join("\n")),
              main("Архивировать", async () => {
                await call("run", x.id, "Архивировать", id, {
                  accepted: w.completed,
                });
                D.close();
              }),
            );
          })
        : null;
    modal(
      x.name + " · " + titleOf(x, id),
      small(stage + " · " + id),
      w.dep
        ? small(
            "Ожидаемые проекты · " +
              (w.deps || [w.dep])
                .map((d) => find(d)?.name || "вне реестра")
                .join(", "),
          )
        : null,
      title("Где остановились"),
      w.goal ? el("p", w.goal) : null,
      w.pause ? pre(w.pause) : null,
      btn("Запомнить причину остановки", () => {
        const note = field(w.pause || "", "Что осталось и почему?", true);
        modal(
          "Контекст для продолжения",
          note,
          main("Сохранить", async () => {
            await change(x, "pause", id, { text: note.value });
            D.close();
          }),
        );
      }),
      div(
        "summary-note",
        tasks.length
          ? "Выполнено " +
              tasks.filter((t) => t.done).length +
              " из " +
              tasks.length +
              ". Заблокировано: " +
              tasks.filter((t) => t.stage === 4).length
          : "Список задач ещё не получен.",
      ),
      ...J.filter((j) => j.id === x.id && j.plan?.id === id)
        .slice(-1)
        .map((j) => btn("Последний запуск · " + j.state, () => focusRun(j))),
      title("Следующий шаг"),
      el(
        "p",
        stage === "В работе"
          ? next?.name || "Проверьте блокировки и зависимости"
          : stage,
      ),
      row(
        inside(x, id)
          ? main("Проверить план и результат", () => review(x, id))
          : main("Подготовить задание для Codex", () =>
              plan(x, id, titleOf(x, id), "", others),
            ),
        archive,
        w.impact && !inside(x, id)
          ? btn("Доработка не нужна", async () => {
              await change(x, "exclude", id);
              D.close();
            })
          : null,
      ),
      tasks.length ? panel("Задачи · " + tasks.length, list) : null,
      inside(x, id)
        ? btn("Добавить подзадачу", () => ctx.taskForm(x, id))
        : null,
      inside(x, id) && !w.approved
        ? btn("Уточнить задание в Codex", () =>
            plan(x, id, titleOf(x, id), "", others),
          )
        : null,
      ...tasks
        .filter((t) => t.done)
        .slice(-3)
        .map((t) => small("✓ " + t.name)),
      ...tasks
        .filter((t) => t.stage === 4)
        .slice(0, 3)
        .map((t) => small("Заблокировано · " + t.name)),
      others.length
        ? panel(
            "Общий план и порядок работы",
            ...others.map((y) =>
              btn(
                y.name + " · " + state(y, id).stage,
                () => resume(y, id),
                "doc-link",
              ),
            ),
            order,
            btn("Открыть общую страницу", () => go(null, "Системы")),
          )
        : null,
      panel(
        "Последние события проекта",
        ...H.filter((h) => h.id === x.id)
          .slice(0, 5)
          .map((h) => small(ctx.date(h.time) + " · " + h.type + " · " + h.msg)),
        pre(x.info?.commits?.slice(0, 3).join("\n")),
      ),
      panel(
        "Изменённые файлы и предупреждения",
        pre(x.info?.status),
        small(x.info?.warnings?.join(", ")),
      ),
    );
  }
  function selectDependency(x, id, w, others) {
    const selected = new Set(w.deps || [w.dep].filter(Boolean));
    return div(
      "steps",
      small("До начала работы дождаться приёмки"),
      ...others.map((y) => {
        const check = field();
        check.type = "checkbox";
        check.checked = selected.has(y.id);
        check.onchange = async () => {
          const next = new Set(selected);
          if (check.checked) next.add(y.id);
          else next.delete(y.id);
          try {
            await change(x, "dependency", id, { deps: [...next] });
            w.deps = [...next];
            selected.clear();
            next.forEach((v) => selected.add(v));
          } catch (e) {
            check.checked = !check.checked;
            throw e;
          }
        };
        return label(y.name, check);
      }),
    );
  }
  async function review(x, id) {
    const wait = small("Проверяем документы и требования OpenSpec…");
    modal("Проверка плана", wait);
    const r = await change(x, "review", id);
    if (!D.open || !wait.isConnected) return;
    const files = r.files,
      revision = r.revision,
      w = entry(x, id),
      others = group(x, id).filter((y) => y !== x);
    const diff =
      Object.keys(r.baseline).length && !r.approved
        ? [...new Set([...Object.keys(files), ...Object.keys(r.baseline)])]
            .filter((k) => files[k] !== r.baseline[k])
            .map((k) =>
              pre(createPatch(k, r.baseline[k] || "", files[k] || "")),
            )
        : [];
    const edit = btn("Доработать", () => {
      const input = field("", "Что изменить?", true);
      modal(
        "Замечания",
        input,
        main("Подготовить запрос", async () => {
          if (!input.value.trim()) return input.focus();
          await change(x, "rework", id, { revision });
          await plan(x, id, titleOf(x, id), input.value, others);
        }),
      );
    });
    const approve = async () => {
      if (!r.approved) await change(x, "approve", id, { revision });
      const body = [
        "Моя просьба: выполни приложенное техническое задание полностью, приступай к реализации.",
        entry(x, id).criteria || "",
        context(x),
        "Цель: " + titleOf(x, id),
        "Согласованное изменение: openspec/changes/" +
          id +
          "/. Изучи предложение, требования, дизайн и задачи. Реализуй только согласованный объём в этом проекте.",
        ...others.map(
          (y) =>
            y.name +
            " · " +
            y.root +
            " · " +
            state(y, id).stage +
            " · " +
            (inside(y, id)
              ? "Изучи контракт openspec/changes/" +
                id +
                "/ в этом проекте без записи."
              : "Проверь действующие спецификации openspec/specs/ без записи.") +
            " " +
            (x.links || [])
              .filter((l) => l.id === y.id)
              .map((l) =>
                [l.type, l.desc, l.interfaces, l.documents]
                  .filter(Boolean)
                  .join(" · "),
              )
              .join("\n"),
        ),
        "При новых требованиях, расширении функций, новых зависимостях или риске потери данных остановись до изменений и запроси согласование. Не меняй соседние проекты. Обновляй tasks.md по факту. Проведи необходимые тесты и проверку OpenSpec. В отчёте перечисли файлы, проверки, результаты и ограничения. Не архивируй без решения пользователя.",
      ].join("\n");
      const guard = (text) => change(x, "copy", id, { revision, text });
      await prompt(x, await guard(body), guard, { id, revision });
    };
    const checked = tasksFor(x, id);
    const blocked = dependency(w, id);
    const proposal = div("proposal");
    const titles = {
      why: "Зачем это нужно",
      "what changes": "Что изменится",
      impact: "На что повлияет",
      capabilities: "Возможности",
      risks: "Риски",
    };
    for (const line of (
      files["proposal.md"] || "Описание ещё не получено."
    ).split(/\r?\n/)) {
      const h = line.match(/^#{1,6}\s+(.+)/);
      if (h) proposal.append(title(titles[h[1].toLowerCase()] || h[1]));
      else if (line.trim())
        proposal.append(el("p", line.replace(/^[-*] /, "• ")));
    }
    modal(
      "Решение · " + x.name,
      small(titleOf(x, id)),
      r.ready
        ? small("Документы проверены · " + r.schema)
        : el(
            "article",
            "Требуется проверка",
            pre(
              r.reason ||
                "Нет описания или задач. Проверьте схему в экспертном режиме.",
            ),
          ),
      proposal,
      blocked ? el("article", blocked) : null,
      others.length
        ? panel(
            "Общий план",
            ...others.map((y) =>
              small(
                y.name + " · " + state(y, id).stage + " · " + titleOf(y, id),
              ),
            ),
          )
        : null,
      diff.length ? panel("Что изменилось после согласования", ...diff) : null,
      ...Object.entries(files)
        .filter(([k]) => k !== "proposal.md")
        .map(([k, v]) =>
          panel(
            k === "tasks.md"
              ? "План выполнения"
              : k === "design.md"
                ? "Техническое решение"
                : k.endsWith("spec.md")
                  ? "Требования · " + k.split("/").at(-2)
                  : k,
            pre(v),
          ),
        ),
      panel(
        "Проверки проекта",
        ...H.filter((h) => h.id === x.id && h.msg === "Проверить")
          .slice(0, 3)
          .map((h) => small(ctx.date(h.time) + " · " + h.type)),
        small("Сверьте результат и тесты с отчётом из чата."),
      ),
      row(
        r.ready && !blocked
          ? main(
              r.approved
                ? "Запрос на реализацию"
                : diff.length
                  ? "Подтвердить текущую версию"
                  : "Согласовать и продолжить",
              approve,
            )
          : null,
        edit,
        !blocked &&
          r.ready &&
          r.approved &&
          checked.length &&
          checked.every((t) => t.done)
          ? btn("Принять результат", async () => {
              if (confirm("Результат и тесты проверены?")) {
                await change(x, "complete", id, { revision });
                D.close();
              }
            })
          : null,
      ),
    );
  }
  function project(x) {
    heading(
      x.name,
      available(x)
        ? btn("Команда Codex", () => ctx.askCodex(x), "ask-codex")
        : null,
      main("＋ Новое задание", () => idea(x)),
    );
    S.append(
      div(
        "row desk-tabs",
        ...["Обзор", "О проекте", "Документы", "История", "Рекомендации"].map(
          (s) =>
            btn(
              s === "Обзор" ? "Задания" : s,
              () => go(x, s),
              s === page ? "on" : "",
            ),
        ),
      ),
    );
    if (!available(x)) {
      S.append(pre(unavailable(x)));
      return;
    }
    if (!x.info.os)
      S.append(
        div(
          "prep",
          small("Подготовьте папку для документации и заданий."),
          main("Подготовить проект", () => setup([x.id])),
        ),
      );
    if (page === "Документы") {
      const files = x.info.docs.filter((file) => ctx.match(file));
      S.append(
        ...files.map((file) => btn(file, () => editor(x, file), "doc-link")),
      );
      if (!files.length) S.append(small("Документы не найдены"));
      return;
    }
    if (page === "История") return timeline([x]);
    if (page === "Рекомендации") return recommendations(x);
    if (page === "О проекте") {
      const events = H.filter((h) => h.id === x.id);
      const last = J.filter((j) => j.id === x.id && j.report).at(-1);
      S.append(
        title("Состояние проекта"),
        small(
          "Активных изменений · " +
            (x.info.changes?.length || 0) +
            " · проверка OpenSpec · " +
            (x.check || "нет данных"),
        ),
        last
          ? btn("Последний запуск · " + last.state, () => focusRun(last))
          : small("Запусков Codex пока нет"),
        panel(
          "Последние события",
          ...events
            .slice(0, 5)
            .map((h) => small(ctx.date(h.time) + " · " + h.msg)),
        ),
      );
      S.append(
        small(x.root),
        small(
          "Git · " +
            (x.info.base || "Нет данных") +
            " · OpenSpec " +
            (x.info.os ? "подготовлен" : "не настроен"),
        ),
        el("p", x.description || "Описание пока не добавлено"),
        row(
          btn("Исследовать через Codex", () => research(x)),
          btn("Открыть папку", () => call("folder", x.id)),
        ),
      );
      if (x.info.docs.includes("openspec/project.md"))
        S.append(
          btn(
            "Открыть паспорт проекта",
            () => editor(x, "openspec/project.md"),
            "doc-link",
          ),
        );
      const links = filterLinks(P, x);
      S.append(
        title("Связанные проекты"),
        ...links.map((y) => btn(y.name, () => go(y), "doc-link")),
        btn("Настроить связи", () => go(x, "Зависимости")),
      );
      return;
    }
    const list = names(x).filter((id) =>
      ctx.match(titleOf(x, id), id, ...tasksFor(x, id).map((t) => t.name)),
    );
    if (!list.length)
      S.append(
        el(
          "article",
          el("h3", Q.value ? "Ничего не найдено" : "С чего начать?"),
          small("Опишите идею или сначала попросите Codex изучить проект."),
          btn("Исследовать проект", () => research(x)),
        ),
      );
    else S.append(...list.map((id) => workRow(x, id)));
  }
  function focusRun(j) {
    go(null, "Операции");
    document.getElementById("job-" + j.uid)?.focus();
    document.getElementById("job-" + j.uid)?.scrollIntoView({ block: "start" });
  }
  function issues() {
    const out = [];
    for (const x of active) {
      const push = (text, action, open) => out.push({ x, text, action, open });
      if (x.info?.error)
        push(unavailable(x), "Повторить", () => call("refresh", x.id));
      for (const id of names(x)) {
        const { stage, tasks } = state(x, id);
        const reason =
          dependency(entry(x, id), id) ||
          (tasks.some((t) => t.stage === 4)
            ? "Заблокировано"
            : [
                  "Проверить предложение",
                  "План изменён",
                  "Проверить результат",
                  "Проверить влияние",
                ].includes(stage)
              ? stage
              : "");
        if (reason)
          push(reason + " · " + titleOf(x, id), "Рассмотреть", () =>
            resume(x, id),
          );
      }
      const rec = (x.info?.suggestions || []).filter(
        (v) =>
          !["В задании", "Отклонено", "Отложено"].includes(
            x.flow.decisions["r:" + v],
          ),
      );
      if (rec.length)
        push("Рекомендации · " + rec.length, "Посмотреть", () =>
          go(x, "Рекомендации"),
        );
      for (const j of J.filter(
        (j) =>
          j.id === x.id &&
          j.end &&
          ["Ошибка", "Требуется действие пользователя"].includes(j.state) &&
          !F.resolved?.includes(j.uid),
      ).reverse()) {
        push(j.op + " · " + (j.decision || j.state), "Открыть", () =>
          focusRun(j),
        );
        out.at(-1).uid = j.uid;
      }
    }
    return out;
  }
  function bucket(x, id) {
    const { w, tasks, stage } = state(x, id);
    if (stage === "Принято") return "Завершено";
    if (
      dependency(w, id) ||
      tasks.some((t) => t.stage === 4) ||
      /Проверить|изменён|Нет доступа/.test(stage)
    )
      return "Требует внимания";
    if (stage === "В работе" || tasks.some((t) => t.stage === 3))
      return "В работе";
    return "Запланировано";
  }
  function attention() {
    const list = issues();
    heading("Требует внимания", small("Всего · " + list.length));
    for (const item of list)
      S.append(
        el(
          "article",
          div(
            "desk-heading",
            el("strong", item.x.name),
            row(
              item.uid
                ? btn("Скрыть", async () => {
                    await pref({
                      resolved: [...(F.resolved || []), item.uid].slice(-300),
                    });
                    ctx.render();
                  })
                : null,
              main(item.action, item.open),
            ),
          ),
          el("p", item.text),
        ),
      );
    if (!list.length)
      S.append(small("Сейчас нет вопросов, требующих решения."));
  }
  function systems() {
    heading(
      "Системы",
      btn("Карта связей", () => go(null, "Зависимости")),
    );
    const systems = new Map(),
      seen = new Set();
    for (const x of active)
      for (const g of new Set(
        (x.groups || "")
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
      )) {
        if (!systems.has(g)) systems.set(g, []);
        systems.get(g).push(x);
      }
    for (const [name, projects] of systems)
      S.append(
        el(
          "article",
          el("h3", name),
          row(
            ...projects.map((x) => btn(x.name, () => go(x))),
            btn("История системы", () => {
              S.replaceChildren();
              heading(name, btn("Назад", systemsBack));
              timeline(projects);
            }),
          ),
        ),
      );
    function systemsBack() {
      go(null, "Системы");
    }
    if (!systems.size)
      S.append(
        small(
          "Нажмите правой кнопкой на проект слева и выберите «Группы проекта».",
        ),
      );
    S.append(title("Общие задания"));
    for (const x of active)
      for (const [id, w] of Object.entries(x.flow.work)) {
        if (!w.group || seen.has(w.group) || w.members?.length < 2) continue;
        seen.add(w.group);
        const members = group(x, id),
          tasks = members.flatMap((y) => tasksFor(y, id));
        const criteria = field(
          w.criteria || "",
          "Что должно работать во всех проектах?",
          true,
        );
        const linked = members.map((y) => y.id);
        const approveGroup = btn("Согласовать общий план", async () => {
          const marker = small("Сверяем планы…");
          modal("Общий план", marker);
          const reviews = [],
            revisions = {};
          let ready = members.length === w.members.length;
          for (const y of members) {
            if (!marker.isConnected || !D.open) return;
            marker.textContent = "Проверяем · " + y.name;
            if (!inside(y, id)) {
              ready = false;
              reviews.push(small(y.name + " · сначала подготовьте документы"));
              continue;
            }
            const r = await change(y, "review", id);
            revisions[y.id] = r.revision;
            ready = ready && r.ready;
            reviews.push(
              panel(
                y.name + " · " + (r.ready ? "готово" : "требуется проверка"),
                pre(r.reason || r.files["proposal.md"]),
                ...Object.entries(r.files)
                  .filter(([k]) => k !== "proposal.md")
                  .map(([k, v]) => panel(k, pre(v))),
              ),
            );
          }
          if (!D.open || !marker.isConnected) return;
          modal(
            "Согласование общего плана",
            small(w.criteria || "Общие критерии не указаны"),
            ...reviews,
            ready
              ? main("Согласовать выбранные планы", async () => {
                  await change(x, "approveGroup", id, {
                    revisions,
                    criteria: w.criteria,
                  });
                  D.close();
                })
              : small("Сначала подготовьте и проверьте все проекты."),
          );
        });
        const check = btn("Проверить все проекты", async () => {
          for (const y of members) await run(y, "Проверить");
        });
        S.append(
          el(
            "article",
            el("h3", titleOf(x, id)),
            small(
              "Принято проектов " +
                members.filter((y) => entry(y, id).completed).length +
                " из " +
                w.members.length +
                " · выполнено задач " +
                tasks.filter((t) => t.done).length +
                " из " +
                tasks.length,
            ),
            ...members.map((y) =>
              row(
                btn(y.name, () => resume(y, id)),
                small(dependency(entry(y, id), id) || state(y, id).stage),
                small("OpenSpec · " + (y.check || "Не проверено")),
              ),
            ),
            panel(
              "Критерии приёмки",
              criteria,
              btn("Сохранить для всех", async () => {
                if (
                  confirm(
                    "Изменение критериев сбросит согласование и приёмку всех участников. Продолжить?",
                  )
                )
                  await change(x, "criteria", id, { text: criteria.value });
              }),
            ),
            panel(
              "Общая история",
              ...H.filter((h) => linked.includes(h.id) && h.time >= w.time)
                .slice(0, 30)
                .map((h) =>
                  small(
                    ctx.date(h.time) + " · " + find(h.id)?.name + " · " + h.msg,
                  ),
                ),
            ),
            row(
              approveGroup,
              check,
              btn("Сравнить OpenAPI", async () => {
                const result = await call("apiCompare", null, linked);
                if (result) modal("Различия контрактов", pre(result));
              }),
              btn("Сверить контракты в Codex", () =>
                prompt(
                  x,
                  [
                    "Проведи анализ без записи. Сопоставь контракты API, модели данных и интеграционные тесты. Укажи несовместимости, непроверенные условия и источники.",
                    w.criteria,
                    ...members.map(
                      (y) =>
                        y.name + " · " + y.root + "/openspec/changes/" + id,
                    ),
                  ].join("\n"),
                ),
              ),
            ),
          ),
        );
      }
    if (!seen.size)
      S.append(
        small(
          "Создайте задание и выберите связанные проекты для совместной проработки.",
        ),
      );
  }
  function desktop() {
    const unready = active.filter((x) => available(x) && !x.info.os);
    heading(
      "Рабочий стол",
      unready.length > 1
        ? btn("Подготовить проекты · " + unready.length, () =>
            setup(unready.map((x) => x.id)),
          )
        : null,
      active.length ? btn("Найти в папке", () => attach("find")) : null,
      active.length ? main("＋ Подключить проекты", () => attach("add")) : null,
    );
    if (!active.length) {
      S.append(
        div(
          "welcome",
          title("Начните с папки проекта"),
          el(
            "p",
            "Выберите одну или несколько папок или перетащите их сюда. Подготовку файлов вы подтвердите отдельно.",
          ),
          row(
            main("Выбрать папки", () => attach("add")),
            btn("Найти в папке", () => attach("find")),
          ),
        ),
      );
      return;
    }
    const alerts = issues(),
      running = J.filter((j) => !j.end);
    if (alerts.length || running.length)
      S.append(
        div(
          "work-strip",
          alerts.length
            ? btn("Требует внимания · " + alerts.length, () =>
                go(null, "Внимание"),
              )
            : null,
          running.length
            ? btn("Выполняется и в очереди · " + running.length, () =>
                go(null, "Операции"),
              )
            : null,
          small(alerts[0]?.x.name || ""),
        ),
      );
    const cards = active
      .slice()
      .sort((a, b) => Number(!!b.star) - Number(!!a.star))
      .filter((x) =>
        ctx.match(x.name, x.root, ...names(x).map((k) => titleOf(x, k))),
      )
      .map((x) => {
        const ids = names(x),
          pin = x.flow.pin,
          last = x.flow.last;
        const id = ids.includes(pin)
          ? pin
          : ids.includes(last)
            ? last
            : ids.find((k) => state(x, k).stage !== "Принято") || ids[0];
        const rec = (x.info?.suggestions || []).filter(
          (s) =>
            !["В задании", "Отклонено"].includes(x.flow.decisions["r:" + s]),
        ).length;
        const recent = H.find((h) => h.id === x.id);
        const content = !available(x)
          ? small(unavailable(x))
          : !x.info.os
            ? row(
                main("Подготовить проект", () => setup([x.id])),
                small("OpenSpec пока не настроен"),
              )
            : id
              ? workRow(x, id)
              : row(
                  btn("Исследовать проект", () => research(x)),
                  small("Активных заданий нет"),
                );
        return el(
          "article",
          div(
            "desk-heading",
            btn(x.name, () => go(x), "project-name"),
            row(
              rec
                ? btn("Рекомендации · " + rec, () => go(x, "Рекомендации"))
                : null,
              available(x)
                ? btn("Команда Codex", () => ctx.askCodex(x), "ask-codex")
                : null,
              btn(x.flow.draft ? "Вернуться к идее" : "＋ Новое задание", () =>
                idea(x),
              ),
            ),
          ),
          pin && !ids.includes(pin)
            ? btn("Закрепление недоступно · Снять", () =>
                change(x, "pin", null),
              )
            : null,
          content,
          ...J.filter((j) => j.id === x.id && !j.end)
            .slice(0, 1)
            .map((j) => btn(j.op + " · " + j.state, () => focusRun(j))),
          small(
            recent
              ? ctx.date(recent.time) +
                  " · " +
                  (recent.type === "Реестр"
                    ? "Подключён проект"
                    : recent.type === "Файлы"
                      ? "Обновлены документы"
                      : recent.type + " · " + recent.msg.slice(0, 85))
              : x.root,
          ),
        );
      });
    S.append(
      cards.length
        ? div("desk-list", ...cards)
        : small("По вашему запросу проектов нет"),
    );
  }
  shell();
  if (page === "Внимание") attention();
  else if (page === "Системы") systems();
  else if (page === "Настройки") {
    heading("Настройки");
    options();
  } else if (page === "Операции") {
    heading("Операции");
    operations();
  } else if (page === "Зависимости") {
    heading(
      X?.name || "Карта связей",
      btn("Назад", () => (X ? go(X) : go(null, "Системы"))),
    );
    ctx.graph(X);
  } else if (X) project(X);
  else if (page === "История") {
    heading("История");
    timeline(P);
  } else if (page === "Задания" || page === "Задачи") {
    const filter = el(
      "select",
      ...[
        "Все этапы",
        "Запланировано",
        "В работе",
        "Требует внимания",
        "Завершено",
      ].map((v) => new Option(v, v)),
    );
    filter.value = F.workFilter || "Все этапы";
    filter.onchange = () => {
      pref({ workFilter: filter.value });
      ctx.render();
    };
    filter.setAttribute("aria-label", "Этап задания");
    heading("Все задания", filter, main("Новое задание", chooseProject));
    for (const x of active) {
      const list = names(x).filter(
        (id) =>
          ctx.match(
            x.name,
            id,
            titleOf(x, id),
            ...tasksFor(x, id).map((t) => t.name),
          ) &&
          (!filter.selectedIndex || bucket(x, id) === filter.value),
      );
      if (list.length)
        S.append(title(x.name), ...list.map((id) => workRow(x, id)));
    }
    if (!S.querySelector(".work-row"))
      S.append(small("Нет заданий по выбранным условиям."));
  } else desktop();
  return attach;
}
