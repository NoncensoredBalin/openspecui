const { app, screen, dialog } = require("electron"),
  fs = require("fs"),
  p = require("path"),
  assert = require("assert/strict");
const repeat = process.argv.includes("--resume");
const marker = p.resolve("lab/stress-profile.txt");
const root = repeat
  ? fs.readFileSync(marker, "utf8")
  : fs.mkdtempSync(p.resolve("lab/Доска "));
if (!root.startsWith(p.resolve("lab") + p.sep + "Доска "))
  throw Error("profile");
if (!repeat) fs.writeFileSync(marker, root);
const profile = p.join(root, "profile"),
  project = p.join(root, "Проект"),
  resultFile = p.resolve("stress.json");
const file = p.join(project, "openspec/changes/large/tasks.md");
if (!repeat) {
  fs.mkdirSync(profile);
  fs.mkdirSync(p.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    Array.from(
      { length: 5000 },
      (_, i) => "- [ ] 1." + (i + 1) + " Задача " + (i + 1),
    ).join("\r\n"),
  );
  fs.mkdirSync(p.join(project, "node_modules"));
  fs.writeFileSync(p.join(project, "node_modules/ignored.md"), "# ignore");
}
app.setPath("userData", profile);
dialog.showMessageBoxSync = (_,opts) => opts.message.startsWith("Доверяете") ? 1 : 0;
dialog.showOpenDialog = async () => ({ filePaths: [project] });
let log = repeat ? JSON.parse(fs.readFileSync(resultFile)) : {};
const wait = (n) => new Promise((r) => setTimeout(r, n));
function finish(code) {
  fs.writeFileSync(resultFile, JSON.stringify(log, null, 2));
  app.exit(code);
}
setTimeout(() => {
  log.timeout = true;
  finish(1);
}, 60000);
app.once("browser-window-created", (_, win) => {
  // Keep the test viewport rendering when another window obscures the monitor.
  win.webContents.setBackgroundThrottling(false);
  win.webContents.once("did-finish-load", async () => {
    try {
      const js = (code) => win.webContents.executeJavaScript(code);
      await wait(400);
      if (repeat) {
        let previous = await js("api.call('state')");
        assert.equal(previous.projects.length, 1);
        assert(previous.protected);
        assert.equal((await js("api.call('catalog')"))[0].name, "Сохранить");
        log.restart = true;
        let id = previous.projects[0].id;
        assert.equal(
          (await js("api.call('draft','" + id + "','README.md')")).text,
          "Черновик",
        );
        log.survivedDraft = true;
        await js("api.call('protect',null,false)");
        assert.equal((await js("api.call('state')")).protected, false);
        log.unprotect = true;
        return finish(0);
      }
      let displays = screen.getAllDisplays();
      log.displays = [];
      for (let { workArea: r, id } of displays) {
        if (r.width < 940 || r.height < 620) continue;
        win.setBounds({ x: r.x + 5, y: r.y + 5, width: 940, height: 620 });
        await wait(180);
        let match = screen.getDisplayMatching(win.getBounds()).id === id;
        log.displays.push(match);
      }
      win.setBounds({
        x: screen.getPrimaryDisplay().workArea.x + 10,
        y: screen.getPrimaryDisplay().workArea.y + 10,
        width: 1240,
        height: 840,
      });
      win.show();
      win.focus();
      let start = Date.now();
      await js(
        "document.querySelector('.mode').click();document.querySelector('dialog .primary').click();api.call('add')",
      );
      let current;
      for (let n = 0; n < 40; n++) {
        await wait(150);
        current = (await js("api.call('state')")).projects[0];
        if (current?.info?.stamp) break;
      }
      log.scanMs = Date.now() - start;
      assert.equal(current.info.items.length, 5000);
      assert.equal(current.info.docs.length, 1);
      let id = current.id,
        key = current.info.items[0].key;
      await js(
        "api.call('task'," +
          JSON.stringify(id) +
          "," +
          JSON.stringify(key) +
          ",{priority:'Высокий'})",
      );
      await wait(250);
      log.renderMs = await js(
        "(()=>{let a=performance.now();[...document.querySelectorAll('aside button')].find(e=>e.textContent==='Задачи').click();document.body.offsetHeight;return performance.now()-a})()",
      );
      await wait(350);
      log.domCards = await js(
        "document.querySelectorAll('.lane button').length",
      );
      assert(log.domCards > 0 && log.domCards < 50);
      await js(
        "document.querySelector('.virtual').parentElement.scrollTop=9999999",
      );
      for (let i = 0; i < 30; i++) {
        await wait(100);
        log.lastVisible = await js(
          "document.querySelector('.virtual').textContent.includes('Задача 5000')",
        );
        if (log.lastVisible) break;
      }
      log.viewport = await js(
        "(()=>{const e=document.querySelector('.virtual').parentElement;return [e.scrollTop,e.scrollHeight,e.clientHeight,document.visibilityState]})()",
      );
      assert(log.lastVisible);
      fs.writeFileSync(
        p.resolve("board.png"),
        (await win.webContents.capturePage()).toPNG(),
      );
      fs.writeFileSync(
        file,
        fs.readFileSync(file, "utf8").replace("Задача 1", "Новое имя"),
      );
      await wait(2300);
      let changed = (await js("api.call('state')")).projects[0];
      assert.equal(changed.info.items[0].name, "1.1 Новое имя");
      assert.equal(changed.meta[changed.info.items[0].key].priority, "Высокий");
      log.rename = true;
      await js("api.call('catalog',null,{name:'Сохранить',text:'Задание'})");
      await js("api.call('draft','" + id + "','README.md',{text:'Черновик'})");
      await js("api.call('protect',null,true)");
      fs.writeFileSync(resultFile, JSON.stringify(log, null, 2));
      process.exit(0);
    } catch (e) {
      log.error = e.stack;
      finish(1);
    }
  });
});
require("./main");
