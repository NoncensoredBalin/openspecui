const { app, dialog } = require("electron"),
  fs = require("fs"),
  p = require("path"),
  assert = require("assert/strict");
const root = fs.mkdtempSync(p.resolve("lab/Интеграция ")),
  out = p.resolve("integration.json"),
  file = p.join(root, "backup.sqlite"),
  settings = p.join(root, "prefs.json");
app.setPath("userData", root);
const project = p.join(root, "Проект");
fs.mkdirSync(project);
fs.writeFileSync(
  p.join(project, "README.md"),
  "# Текст\n\n~~~mermaid\ngraph LR\nA-->B\n~~~\n\n<script>window.bad=true</script>",
);
let open = [project, settings, file],
  save = [settings, file];
dialog.showMessageBoxSync = (_,opts) => opts.message.startsWith("Доверяете") ? 1 : 0;
dialog.showOpenDialog = async () => ({ filePaths: [open.shift()] });
dialog.showSaveDialog = async () => ({ filePath: save.shift() });
let done = false;
app.relaunch = () => {
  done = true;
};
const exit = app.exit.bind(app);
app.exit = () => {};
let log = {};
const finish = (code) => {
  fs.writeFileSync(out, JSON.stringify(log, null, 2));
  exit(code);
};
setTimeout(() => {
  log.timeout = true;
  finish(1);
}, 45000);
app.once("browser-window-created", (_, win) => {
  win.webContents.once("did-finish-load", async () => {
    try {
      let result = await win.webContents.executeJavaScript(
        "(" + renderer.toString() + ")()",
      );
      Object.assign(log, result);
      win.show();
      win.focus();
      await new Promise((resolve) => setTimeout(resolve, 500));
      fs.writeFileSync(
        p.resolve("editor.png"),
        (await win.webContents.capturePage()).toPNG(),
      );
      await win.webContents.executeJavaScript("api.call('import')");
      const { DatabaseSync } = require("node:sqlite"),
        db = new DatabaseSync(p.join(root, "manager.sqlite"), {
          readOnly: true,
        });
      log.restore =
        done &&
        (
          await require("./local").vault(db, require("electron").safeStorage)
        ).decode(db.prepare("select v from kv where k='projects'").get().v)
          .length === 1;
      log.encryptedBackup =
        db.prepare("select count(*) n from kv where v not like 'dpapi:%'").get()
          .n === 0;
      assert(Object.values(log).every(Boolean));
      finish(0);
    } catch (e) {
      log.error = e.stack;
      finish(1);
    }
  });
});
async function renderer() {
  const call = api.call,
    wait = (ms) => new Promise((r) => setTimeout(r, ms)),
    state = () => call("state");
  let log = {};
  await wait(250);
  document.querySelector("dialog").close();
  await call("add");
  await wait(700);
  let x = (await state()).projects[0],
    id = x.id;
  await call("prefs", null, {
    expert: true,
    started: true,
    theme: "Светлая",
    folded: ["Тест"],
  });
  await call(
    "export",
    null,
    "prefs.json",
    JSON.stringify((await state()).prefs),
  );
  await call("prefs", null, { theme: "Тёмная" });
  await call("import", null, "prefs");
  log.settings = (await state()).prefs.theme === "Светлая";
  await call("protect", null, true);
  log.protected = (await state()).protected;
  await call("catalog", null, { name: "Общий", text: "Обзор {проект}" });
  const saved = await call("catalog", null, {
    name: "Задача",
    text: "Проверить {задача}",
    id,
  });
  log.templates = saved.length === 2 && saved[1].id === id;
  await call("run", id, "Инициализация");
  for (let i = 0; i < 80; i++) {
    if ((await state()).jobs[0]?.end) break;
    await wait(200);
  }
  log.init = (await state()).jobs[0]?.state === "Завершено";
  let snaps = await call("snapshots", id);
  log.snapshots = snaps.length > 0;
  if (snaps[0]) {
    await call("restore", id, snaps[0].uid);
    log.rollback = (await call("doc", id, "openspec/config.yaml")) === null;
  }
  await call("export", null, "backup.sqlite");
  let click = (n) =>
    [...document.querySelectorAll("button")]
      .find((e) => e.textContent.includes(n))
      .click();
  await wait(1300);
  let file = "openspec/changes/testing/tasks.md";
  await call("save", id, file, null, "- [ ] Родитель\r\n- [ ] Следующая\r\n");
  await wait(1500);
  let fetchItems = async () => (await state()).projects[0].info.items;
  let [parent] = await fetchItems();
  await call("child", id, file, parent, "Подзадача");
  await wait(1500);
  let rows = await fetchItems();
  log.child = rows.length === 3 && rows[1].parent === parent.key;
  await call("task", id, rows[0].key, { requires: [rows[2].key] });
  try {
    await call("task", id, rows[2].key, { requires: [rows[0].key] });
    log.cycle = false;
  } catch (err) {
    log.cycle = err.message.includes("Циклическая");
  }
  let selected = rows.map(({ key, revision }) => ({ key, revision, file, id }));
  await call("bulk", null, selected, { priority: "Важно" });
  await call("batch", null, selected, 6);
  log.batch = (await call("doc", id, file)).split("[x]").length === 4;
  let current = (await state()).projects[0];
  log.priority = rows.every((t) => current.meta[t.key].priority === "Важно");
  await wait(1300);
  document.querySelector(".project-list button").click();
  const jump = (value) => {
    let menu = document.querySelector(".jump");
    menu.value = value;
    menu.dispatchEvent(new Event("change"));
  };
  jump("История");
  log.timeline = !!document.querySelector("section details");
  jump("Документация");
  click("README.md");
  await wait(1400);
  log.markdown = !!document.querySelector("dialog h1") && !window.bad;
  log.mermaid = !!document.querySelector("dialog svg");
  let e = document.querySelector("dialog textarea");
  e.value = "правка";
  e.dispatchEvent(new Event("input"));
  await wait(300);
  log.draft = (await call("draft", id, "README.md")).text === "правка";
  let old = await call("doc", id, "README.md");
  await call("save", id, "README.md", old, "внешняя версия");
  document.querySelector("dialog .primary").click();
  await wait(300);
  log.conflict = document
    .querySelector("dialog")
    .textContent.includes("Конфликт");
  await call("remove", id);
  return log;
}
require("./main");
