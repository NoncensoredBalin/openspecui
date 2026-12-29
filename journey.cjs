const { app, dialog } = require("electron"),
  fs = require("fs"),
  p = require("path"),
  assert = require("assert/strict");
const repeat = process.argv.includes("--resume"),
  marker = p.resolve("lab/journey-path.txt");
const core = require("./core"),
  realRun = core.run,
  launches = [];
core.run = async (root, exe, args, job, input) => {
  if (exe !== "codex.exe") return realRun(root, exe, args, job, input);
  launches.push({ root, args, input });
  if (args.includes("workspace-write") && paths.includes(root))
    fs.writeFileSync(p.join(root, "mock-result.txt"), "lab");
  return {
    code: 0,
    log:
      JSON.stringify({
        type: "thread.started",
        thread_id: crypto.randomUUID(),
      }) +
      "\n" +
      JSON.stringify({
        type: "item.completed",
        item: { type: "agent_message", text: "Тестовый результат" },
      }),
  };
};
require("./codex");
core.run = realRun;
const root = repeat
  ? fs.readFileSync(marker, "utf8")
  : fs.mkdtempSync(p.resolve("lab/Маршрут "));
assert(root.startsWith(p.resolve("lab") + p.sep + "Маршрут "));
if (!repeat) fs.writeFileSync(marker, root);
app.disableHardwareAcceleration();
app.setPath("userData", root);
const paths = ["Сервис", "Клиент", "Отчёты", "Спорт", "Аналитика", "Сайт"].map(
  (n) => p.join(root, n),
);
if (repeat) {
  const db = new (require("node:sqlite").DatabaseSync)(
    p.join(root, "manager.sqlite"),
  );
  db.exec("delete from kv where k='flow/version'");
  db.close();
} else {
  for (const dir of paths) {
    fs.mkdirSync(dir);
    require("child_process").execFileSync("git", ["init", "-q"], {
      cwd: dir,
      windowsHide: true,
    });
  }
  fs.writeFileSync(p.join(paths[2], "AGENTS.md"), "Сохранить\r\n");
}
dialog.showMessageBoxSync = (_, opts) =>
  opts.message.startsWith("Доверяете") ? 1 : 0;
dialog.showOpenDialog = async () => ({ filePaths: paths });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function poll(fn) {
  for (let i = 0; i < 130; i++) {
    if (await fn()) return;
    await wait(250);
  }
  throw Error("timeout " + fn);
}
setTimeout(() => app.exit(1), 130000);
app.once("browser-window-created", (_, win) => {
  win.webContents.on("console-message", (d) =>
    console.log(d.message.slice(0, 200)),
  );
  win.webContents.once("did-finish-load", async () => {
    const js = (s) => win.webContents.executeJavaScript(s),
      api = (...args) => js("api.call(..." + JSON.stringify(args) + ")"),
      state = () => api("state");
    async function click(s) {
      await js("document.querySelector(" + JSON.stringify(s) + ").click()");
      await wait(250);
    }
    async function shot(n) {
      win.show();
      win.focus();
      await wait(1000);
      fs.writeFileSync(
        p.resolve("lab/" + n + ".png"),
        (await win.webContents.capturePage()).toPNG(),
      );
    }
    try {
      await poll(() => js("!!document.querySelector('.mode')"));
      win.show();
      win.focus();
      win.setContentSize(1120, 780);
      if (repeat) {
        const s = await state();
        assert.equal(s.projects[0].flow.pin, "add-login");
        assert.equal(s.projects[0].flow.draft, "Черновик");
        assert(s.protected);
        assert(s.jobs.some((j) => j.report?.thread && j.files));
        assert(fs.readdirSync(root).some((n) => n.startsWith("before-040")));
        await poll(async () =>
          (await state()).projects.every((x) => x.info?.stamp),
        );
        const measure = () =>
          js(
            "(()=>{let t=performance.now();document.querySelector('aside .nav').click();document.body.offsetHeight;return performance.now()-t})()",
          );
        const six = await measure();
        const dirs = Array.from({ length: 18 }, (_, i) =>
          p.join(root, "extra-" + i),
        );
        for (const d of dirs) {
          fs.mkdirSync(p.join(d, "openspec/changes/demo"), { recursive: true });
          fs.writeFileSync(
            p.join(d, "openspec/changes/demo/tasks.md"),
            "- [ ] Тест",
          );
          require("child_process").execFileSync("git", ["init", "-q"], {
            cwd: d,
            windowsHide: true,
          });
        }
        dialog.showOpenDialog = async () => ({ filePaths: dirs });
        const start = Date.now();
        await api("add");
        await poll(async () => {
          const r = await state();
          return (
            r.projects.length === 24 && r.projects.every((x) => x.info?.stamp)
          );
        });
        const scan = Date.now() - start;
        const many = await measure();
        assert(
          await js(
            "(()=>{const list=document.querySelector('.project-list');return list.querySelectorAll('.nav').length===24 && list.scrollHeight>list.clientHeight && document.querySelector('aside > .nav:last-child').getBoundingClientRect().bottom<=innerHeight})()",
          ),
        );
        await js(
          "document.querySelector('#search').value='extra-17';document.querySelector('#search').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}))",
        );
        assert(
          await js(
            "document.querySelector('dialog[open]').textContent.includes('extra-17')",
          ),
        );
        await js("document.querySelector('dialog').close()");
        fs.writeFileSync(
          "lab/scale040.json",
          JSON.stringify({ six, many, scan, rss: process.memoryUsage().rss }),
        );
        console.log("resume protected OK");
        app.exit(0);
        return;
      }
      const acceptTrust = dialog.showMessageBoxSync;
      dialog.showMessageBoxSync = () => 0;
      assert.deepEqual(await api("add"), []);
      assert.equal((await state()).projects.length, 0);
      dialog.showMessageBoxSync = acceptTrust;
      await click(".welcome .primary");
      await poll(() =>
        js("document.querySelectorAll('.setup-list input').length===5"),
      );
      await js(
        "[...document.querySelectorAll('.setup-list input')].slice(2).forEach(b=>b.click())",
      );
      await shot("prepare040");
      await click("dialog .row .primary");
      await poll(
        async () =>
          (await state()).projects.filter((x) => x.info?.os).length === 2,
      );
      await wait(1000);
      await js("document.querySelector('dialog').close()");
      assert(!fs.existsSync(p.join(paths[3], "openspec")));
      assert.equal(
        fs.readFileSync(p.join(paths[2], "AGENTS.md"), "utf8"),
        "Сохранить\r\n",
      );
      const [a, b] = (await state()).projects;
      const flow = (x, op, id, rest = {}) =>
        api("flow", x.id, { op, id, ...rest });
      await api("edit", a.id, {
        links: [{ id: b.id, type: "Использует API" }],
      });
      await wait(450);
      await click(".desk-list article .desk-heading .row button:last-child");
      await js(
        "document.querySelector('dialog textarea').value='Вход через Telegram';document.querySelector('dialog details:last-of-type input').value='add-login';document.querySelector('dialog input[type=checkbox]').click()",
      );
      await click("dialog .primary");
      assert(
        await js(
          "document.querySelector('dialog textarea').value.includes('add-login')",
        ),
      );
      await js("document.querySelector('dialog').close()");
      const id = "add-login";
      await flow(a, "pin", id);
      await flow(b, "dependency", id, { dep: a.id });
      await assert.rejects(flow(a, "dependency", id, { dep: b.id }));
      const dir = p.join(paths[0], "openspec/changes", id);
      fs.mkdirSync(p.join(dir, "specs/login"), { recursive: true });
      const write = (file, text) => fs.writeFileSync(p.join(dir, file), text);
      write(
        "proposal.md",
        "# Вход через Telegram\n\n## Why\nПользователь входит без пароля.\n\n## What Changes\nДобавить кнопку.\n\n## Impact\nСервис и клиент.",
      );
      const partial = await flow(a, "review", id);
      assert(!partial.ready);
      write("design.md", "## Решение\nПроверка входа");
      write("tasks.md", "- [ ] Проверить вход\r\n");
      write(
        "specs/login/spec.md",
        "## ADDED Requirements\n\n### Requirement: Login\nSystem SHALL allow login.\n\n#### Scenario: Login\n- **WHEN** requested\n- **THEN** show button\n",
      );
      fs.writeFileSync(
        p.join(paths[0], "openspec/recommendations.md"),
        "- Проверить ошибки\n- Проверить ошибки",
      );
      await poll(
        async () => (await state()).projects[0].info?.suggestions?.length === 1,
      );
      await click(".ask-codex");
      assert(await js("document.querySelector('dialog .primary').disabled"));
      let confirmation,
        allow = false;
      dialog.showMessageBoxSync = (_, opts) => {
        confirmation = opts;
        return allow ? 1 : 0;
      };
      await js(
        "let cmd=document.querySelector('dialog textarea');cmd.value='Добавь поиск';cmd.oninput()",
      );
      await click("dialog .primary");
      assert(
        confirmation.message.includes(a.root) &&
          confirmation.detail.includes("Добавь поиск"),
      );
      assert.equal(launches.length, 0);
      assert(await js("document.querySelector('dialog').open"));
      allow = true;
      await click("dialog .primary");
      const finished = async () => !(await state()).jobs.some((j) => !j.end);
      await poll(finished);
      assert.equal(launches[0].root, a.root);
      assert.deepEqual(launches[0].args, [
        "exec",
        "--sandbox",
        "workspace-write",
        "--json",
        "-",
      ]);
      assert(fs.existsSync(p.join(a.root, "mock-result.txt")));
      assert(!fs.existsSync(p.join(b.root, "mock-result.txt")));
      await js("document.querySelector('dialog').close()");
      const positions = () =>
        js(
          "Array.from(document.querySelectorAll('header button'),b=>b.getBoundingClientRect().x)",
        );
      const simplePositions = await positions();
      const firstJob = (await state()).jobs.find((j) =>
        j.files?.some((v) => v.file === "mock-result.txt"),
      );
      assert(firstJob);
      assert(firstJob.audits?.some((t) => t.label.includes("OpenSpec")));
      assert(
        (await api("previewSource", a.id, firstJob.uid, "mock-result.txt"))
          .matches,
      );
      await api("restoreSource", a.id, firstJob.uid, "mock-result.txt");
      assert(!fs.existsSync(p.join(a.root, "mock-result.txt")));
      await click("#actions button:nth-child(2)");
      await poll(() =>
        js(
          "document.querySelector('.run-report')?.textContent.includes('Тестовый результат')",
        ),
      );
      await shot("monitor-rc");
      await click("aside .nav");
      await shot("desktop040");
      await js(
        "[...document.querySelectorAll('aside .nav')].find(e=>e.textContent==='Системы').click()",
      );
      await poll(() =>
        js(
          "document.querySelector('section').textContent.includes('Вход через Telegram')",
        ),
      );
      await shot("systems-rc");
      await js(
        "[...document.querySelectorAll('aside .nav')].find(e=>e.textContent==='Требует внимания').click()",
      );
      assert(
        await js(
          "document.querySelector('section').textContent.includes('Вход через Telegram')",
        ),
      );
      await shot("attention-rc");
      await click("aside .nav");

      await click(".mode");
      await click("dialog .primary");
      assert(await js("!!document.querySelector('.stats')"));
      assert.deepEqual(await positions(), simplePositions);
      await click(".mode");
      await click("dialog .primary");
      assert(await js("!!document.querySelector('.desk-list')"));
      await click(".work-row .primary");
      await shot("resume040");
      await click("dialog .primary");
      await poll(() => js("!!document.querySelector('.proposal')"));
      await shot("review040");
      const review = await flow(a, "review", id);
      assert(review.ready, review.reason);
      const revision = review.revision;
      await click("dialog .primary");
      await poll(() => js("!!document.querySelector('dialog .request')"));
      assert(
        await js(
          "document.querySelector('dialog .request').value.startsWith('Моя просьба: выполни приложенное техническое задание полностью, приступай к реализации.')",
        ),
      );
      await click("dialog .primary");
      await poll(finished);
      assert.equal(launches.length, 2);
      assert(launches[1].input.includes(id));
      const job = (await state()).jobs.find((j) => j.plan?.id === id);
      assert(job.report.thread);
      await api("run", a.id, "Codex · Реализация", "Продолжить", {
        resume: job.uid,
      });
      await poll(finished);
      assert(launches[2].args.includes(job.report.thread));
      await js("document.querySelector('dialog').close()");
      assert.equal(
        await flow(a, "copy", id, { revision, text: "готово" }),
        "готово",
      );
      write("tasks.md", "- [x] Проверить вход\r\n");
      await assert.rejects(flow(a, "copy", id, { revision, text: "устарело" }));
      const done = await flow(a, "review", id);
      assert(done.approved);
      await flow(a, "complete", id, { revision: done.revision });
      write("proposal.md", "Новый объём работ");
      const updated = await flow(a, "review", id);
      assert(!updated.approved);
      await assert.rejects(
        flow(a, "copy", id, { revision: updated.revision, text: "устарело" }),
      );
      const taskPath = "openspec/changes/" + id + "/tasks.md";
      const before = await api("doc", a.id, taskPath);
      await api("appendTask", a.id, taskPath, "Проверить пробелы");
      assert.equal(
        await api("doc", a.id, taskPath),
        before + "- [ ] Проверить пробелы\r\n",
      );
      await flow(a, "draft", null, { text: "Черновик" });
      await api("prefs", null, {
        ...(await state()).prefs,
        theme: "Светлая",
        compact: true,
      });
      await api("edit", a.id, { groups: "Система" });
      win.setContentSize(940, 680);
      await shot("light040");
      assert(await js("document.querySelectorAll('.job-notice').length<=1"));
      assert(
        await js(
          "document.querySelector('section').scrollWidth<=document.querySelector('section').clientWidth",
        ),
      );
      await api("protect", null, true);
      console.log("journey OK");
      app.exit(0);
    } catch (e) {
      console.error(
        e,
        await js("document.querySelector('dialog').innerText.slice(0,380)"),
      );
      app.exit(1);
    }
  });
});
require("./main");
