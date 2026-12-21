const { app, dialog } = require("electron"),
  fs = require("fs"),
  p = require("path"),
  assert = require("assert/strict");
const root = fs.mkdtempSync(p.resolve("lab/Связи "));
app.disableHardwareAcceleration();
app.setPath("userData", root);
const paths = ["example-api", "ExampleMobileClient", "analytics"].map((n) =>
  p.join(root, n),
);
paths.forEach((d, i) => {
  fs.mkdirSync(d);
  require("child_process").execFileSync("git", ["init", "-q"], {
    cwd: d,
    windowsHide: true,
  });
  if (i === 2) return;
  const change = p.join(d, "openspec/changes/add-search");
  fs.mkdirSync(change, { recursive: true });
  fs.mkdirSync(p.join(d, "openspec/specs/search"), { recursive: true });
  fs.writeFileSync(p.join(d, "openspec/specs/search/spec.md"), "# Поиск");
  fs.writeFileSync(p.join(change, "design.md"), "# Индекс документов");
  fs.writeFileSync(
    p.join(change, "tasks.md"),
    "## Поиск\n- [x] Описать интерфейс\n- [ ] Добавить фильтры\n- [ ] Проверить результаты\n",
  );
});
dialog.showOpenDialog = async () => ({ filePaths: paths });
setTimeout(() => app.exit(1), 100000);
app.once("browser-window-created", (_, win) =>
  win.webContents.once("did-finish-load", async () => {
    try {
      let js = (s) => win.webContents.executeJavaScript(s),
        call = (...args) => js("api.call(..." + JSON.stringify(args) + ")"),
        wait = (ms) => new Promise((r) => setTimeout(r, ms));
      let click = (s) =>
        js("document.querySelector(" + JSON.stringify(s) + ").click()");
      async function capture(n) {
        win.show();
        win.focus();
        await wait(900);
        console.log(n, await js("document.querySelectorAll('.edge').length"));
        assert(
          await js(
            "document.querySelector('section').scrollWidth<=document.querySelector('section').clientWidth",
          ),
        );
        fs.writeFileSync(
          p.resolve("lab/" + n + ".png"),
          (await win.webContents.capturePage()).toPNG(),
        );
      }
      await wait(300);
      await js("document.querySelector('dialog').close()");
      await call("add");
      await wait(1100);
      let [a, b, c] = (await call("state")).projects;
      await call("prefs", null, {
        started: true,
        id: a.id,
        page: "Зависимости",
        hide: true,
      });
      await call("edit", a.id, {
        links: [{ id: b.id, type: "Использует API", desc: "GET /matches" }],
      });
      win.setContentSize(1120, 830);
      await capture("graph");
      await click(".edge");
      await capture("link");
      await js(
        "document.querySelector('.link-form textarea').value='Обновлено'",
      );
      await click(".link-form .primary");
      await wait(350);
      assert.equal(
        (await call("state")).projects[0].links[0].desc,
        "Обновлено",
      );
      await click(".mapbar .primary");
      await js(
        "document.querySelector('.pair label:last-child select').selectedIndex=1",
      );
      await click(".link-form .primary");
      await wait(400);
      assert.equal((await call("state")).projects[0].links.length, 2);
      await click(".maphead button:nth-child(2)");
      await wait(150);
      assert.equal(
        await js("document.querySelectorAll('.link-row').length"),
        2,
      );
      await call("prefs", null, {
        started: true,
        id: b.id,
        page: "Зависимости",
        theme: "Светлая",
      });
      await call("edit", b.id, { groups: "Клиент" });
      win.setSize(940, 640);
      await capture("small");
      assert.equal(await js("document.querySelectorAll('.edge').length"), 1);
      console.log("graph OK");
      for (const [theme, width] of [
        ["Тёмная", 1280],
        ["Светлая", 940],
      ]) {
        await call("prefs", null, {
          started: true,
          hide: false,
          theme,
          page: "Обзор",
          id: a.id,
        });
        await call("edit", a.id, { groups: "Система" });
        win.setSize(width, 800);
        await wait(600);
        const visit = async (selector, count, prefix) => {
          for (let index = 0; index < count; index++) {
            if (width === 940 && prefix === "project")
              await js(
                `{const jump=document.querySelector('.jump');jump.selectedIndex=${index}; jump.dispatchEvent(new Event('change'))}`,
              );
            else
              await js(
                `document.querySelectorAll('${selector}')[${index}].click()`,
              );
            await wait(270);
            assert(
              await js(
                "document.querySelector('section').scrollWidth<=document.querySelector('section').clientWidth && document.querySelector('header').scrollWidth<=document.querySelector('header').clientWidth",
              ),
              prefix + index,
            );
            fs.writeFileSync(
              p.resolve("lab/" + width + prefix + index + ".png"),
              (await win.webContents.capturePage()).toPNG(),
            );
          }
        };
        await visit(".project-tabs button", 13, "project");
        await visit("aside .nav", 6, "global");
      }
      console.log("sections OK");
      app.exit(0);
    } catch (e) {
      console.error(e);
      app.exit(1);
    }
  }),
);
require("./main");
