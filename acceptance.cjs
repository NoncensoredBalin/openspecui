// Local profile only. No external accounts, no AI requests.
const { app, screen, dialog } = require("electron"),
  fs = require("fs"),
  p = require("path"),
  assert = require("assert/strict");
const repeat = process.argv.includes("--resume"),
  marker = p.resolve("lab/acceptance-profile.txt");
const root = repeat
  ? fs.readFileSync(marker, "utf8")
  : fs.mkdtempSync(p.resolve("lab/Приёмка "));
if (!root.startsWith(p.resolve("lab") + p.sep + "Приёмка "))
  throw Error("profile");
const profile = p.join(root, "profile"),
  project = p.join(root, "Песочница"),
  report = p.resolve("acceptance.json");
if (!repeat) {
  fs.writeFileSync(marker, root);
  fs.mkdirSync(profile);
  fs.mkdirSync(project);
}
app.setPath("userData", profile);
let log = repeat ? JSON.parse(fs.readFileSync(report)) : {};
const folders = fs
  .readdirSync("lab/repos")
  .map((d) => fs.realpathSync.native(p.resolve("lab/repos", d)));
const unc = (s) => s.replace(/^([A-Za-z]):/, "\\\\localhost\\$1$");
const paths = [[...folders, unc(folders[0])], [unc(project)]];
dialog.showMessageBoxSync = (_,opts) => opts.message.startsWith("Доверяете") ? 1 : 0;
dialog.showOpenDialog = async () => ({ filePaths: paths.shift() });
const wait = (n) => new Promise((r) => setTimeout(r, n));
function save() {
  fs.writeFileSync(report, JSON.stringify(log, null, 2));
}
function fail(e) {
  log.error = e.stack;
  save();
  app.exit(1);
}
setTimeout(() => fail(Error("Timeout")), 75000);
app.once("browser-window-created", (_, win) => {
  win.webContents.once("did-finish-load", async () => {
    try {
      let js = (s) => win.webContents.executeJavaScript(s),
        api = (...args) => js("api.call(..." + JSON.stringify(args) + ")"),
        state = () => api("state");
      let poll = async (fn) => {
        for (let i = 0; i < 80; i++) {
          let v = await fn();
          if (v) return v;
          await wait(180);
        }
        throw Error(fn.toString());
      };
      let click = (s, area = "document") =>
        js(
          "(()=>{let b=[..." +
            area +
            '.querySelectorAll("button")].find(b=>b.textContent.includes(' +
            JSON.stringify(s) +
            '));if(!b)throw Error("Кнопка "+' +
            JSON.stringify(s) +
            ");b.click()})()",
        );
      let tab = (s) => click(s, 'document.querySelector("section")');
      await wait(350);
      if (repeat) {
        let data = await state();
        assert.equal(data.projects.length, 6);
        assert.equal(
          data.projects.filter((x) => x.groups === "Альфа").length,
          3,
        );
        assert.equal(data.projects.filter((x) => x.plans?.length).length, 2);
        assert.equal(data.prefs.page, "История");
        assert.equal(
          screen.getDisplayMatching(win.getBounds()).id,
          log.display,
        );
        log.reopen = true;
        log.windowRestored = true;
        save();
        app.exit(0);
        return;
      }
      await js(
        "document.querySelector('.mode').click();document.querySelector('dialog .primary').click()",
      );
      await wait(250);
      await click("Подключить");
      await poll(async () => {
        let a = (await state()).projects;
        return a.length === 6 && a.every((x) => x.info?.stamp);
      });
      let data = await state();
      log.duplicate = data.projects.length === 6;
      for (let x of data.projects)
        await api("edit", x.id, {
          groups: x.name.split(" ")[0] === "Соло" ? "" : x.name.split(" ")[0],
        });
      let [a, b] = data.projects;
      await api("edit", a.id, {
        links: [{ id: b.id, type: "Использует API", desc: "GET /test" }],
      });
      await api("plan", null, [a.id, b.id], "Контракт");
      let pair = (await state()).projects.slice(0, 2);
      assert(pair[0].plans[0].uid === pair[1].plans[0].uid);
      log.sharedPlan = true;
      await api("prefs", null, { ...(await state()).prefs, tray: true });
      win.minimize();
      await poll(() => !win.isVisible());
      win.show();
      win.restore();
      await poll(() => win.isVisible() && !win.isMinimized());
      log.minimize = true;
      await click("Задачи", 'document.querySelector("aside")');
      await js(`(()=>{
      let lanes=document.querySelectorAll('.lane'),card=lanes[1].querySelector('button')
      let dataTransfer=new DataTransfer()
      card.dispatchEvent(new DragEvent('dragstart',{dataTransfer,bubbles:true}))
      lanes[3].dispatchEvent(new DragEvent('drop',{dataTransfer,bubbles:true,cancelable:true}))
      })()`);
      await poll(async () =>
        (await state()).projects.some((x) =>
          Object.values(x.meta).some((m) => m.stage === 3),
        ),
      );
      log.dragEvents = true;
      await click("Подключить");
      let current = async () =>
        (await state()).projects.find((x) => x.name === "Песочница");
      let x = await poll(async () => {
        let x = await current();
        return x?.info?.stamp && x;
      });
      log.unc = x.root.startsWith("\\\\");
      assert(log.unc);
      let job = async (op, name) => {
        await api("run", x.id, op, name);
        let j = await poll(async () =>
          (await state()).jobs.find((j) => j.op === op && j.end),
        );
        assert.equal(j.state, "Завершено", j.log);
        log[op] = true;
      };
      assert(
        (await api("preview", x.id, "Инициализация")).includes(
          "openspec/config.yaml",
        ),
      );
      await job("Инициализация");
      let preview = await api("preview", x.id, "Обновить");
      assert(preview.length > 0);
      log.preview = true;
      await job("Создать", "acceptance");
      await poll(async () =>
        (await current()).info?.changes?.includes("acceptance"),
      );
      if (process.argv.includes("--without-watch")) await wait(3300);
      let base = "openspec/changes/acceptance/";
      fs.cpSync(
        "openspec/changes/desktop/specs",
        p.join(project, base, "specs"),
        { recursive: true },
      );
      fs.copyFileSync(
        "openspec/changes/desktop/proposal.md",
        p.join(project, base, "proposal.md"),
      );
      fs.writeFileSync(
        p.join(project, base, "tasks.md"),
        "- [ ] Проверка системы\r\n",
      );
      let task = await poll(async () => (await current()).info?.items?.[0]);
      log.external = true;
      if (process.argv.includes("--without-watch")) {
        assert((await state()).history.some((h) => h.type === "Наблюдение"));
        log.fallback = true;
      }
      await api("move", x.id, task.file, task, 6);
      assert(
        fs.readFileSync(p.join(project, task.file), "utf8").includes("[x]"),
      );
      await job("Проверить");
      await job("Архивировать", "acceptance");
      await poll(async () =>
        (await current()).info?.docs?.includes(
          "openspec/specs/desktop-0/spec.md",
        ),
      );
      assert(
        (await api("doc", x.id, "openspec/specs/desktop-0/spec.md")).includes(
          "Requirement",
        ),
      );
      log.spec = true;
      await click("Песочница");
      await tab("Codex");
      await api("catalog", null, {
        id: x.id,
        name: "Вставка",
        text: "Задача для {проект}",
      });
      await tab("Шаблоны заданий");
      await poll(() =>
        js("document.querySelector('dialog').textContent.includes('Вставка')"),
      );
      await click("Вставка", 'document.querySelector("dialog")');
      await click("Вставить в задание", 'document.querySelector("dialog")');
      assert.equal(
        await js("document.querySelector('section textarea').value"),
        "Задача для Песочница",
      );
      log.templateUI = true;
      await tab("Реализовать задачу");
      let prompt = await js("document.querySelector('dialog textarea').value");
      assert(
        prompt.startsWith(
          "Моя просьба: выполни приложенное техническое задание полностью, приступай к реализации.",
        ) && prompt.includes(x.root),
      );
      log.prompt = true;
      await js("document.querySelector('dialog').close()");
      await click("Где мы остановились");
      assert(
        (await js("document.querySelector('dialog textarea').value")).includes(
          "desktop-0",
        ),
      );
      log.context = true;
      await js("document.querySelector('dialog').close()");
      let moved = project + " offline";
      fs.renameSync(project, moved);
      try {
        await api("refresh", x.id);
        await poll(async () => (await current()).info?.error);
        log.unavailable = true;
        fs.mkdirSync(project);
        try {
          await assert.rejects(api("diff",x.id),/Папка заменена/);
          log.replacementBlocked=true;
        } finally {
          fs.renameSync(project,project+" replacement");
        }
      } finally {
        fs.renameSync(moved, project);
      }
      await api("refresh", x.id);
      await poll(async () => (await current()).info?.stamp);
      log.reconnected = true;
      await click("Главная панель");
      await api("remove", x.id);
      await wait(300);
      await click("История");
      await poll(async () => (await state()).prefs.page === "История");
      let secondary =
        screen
          .getAllDisplays()
          .find(
            (d) =>
              d.id !== screen.getPrimaryDisplay().id &&
              d.workArea.width >= 1000 &&
              d.workArea.height >= 700,
          ) || screen.getPrimaryDisplay();
      win.setBounds({
        x: secondary.workArea.x + 10,
        y: secondary.workArea.y + 10,
        width: 980,
        height: 670,
      });
      await wait(300);
      log.display = secondary.id;
      save();
      win.close();
    } catch (e) {
      fail(e);
    }
  });
});
if (process.argv.includes("--without-watch")) {
  const nativeWatch = fs.watch;
  fs.watch = (dir, ...args) =>
    String(dir).startsWith("\\\\")
      ? Object.assign(new (require("node:events").EventEmitter)(), {
          close() {},
        })
      : nativeWatch(dir, ...args);
}
require("./main");
