// Test only: use packaged main/preload/renderer with a new lab profile.
const { app, dialog } = require("electron"),
  assert = require("node:assert/strict"),
  fs = require("fs"),
  p = require("path");
const fromRC = process.argv.includes("--fromRC");
const from043 = process.argv.includes("--from043");
const fresh = !process.argv.includes("--resume"),
  marker = p.resolve("lab/upgrade-profile.txt");
const root = fresh
  ? fs.mkdtempSync(p.resolve("lab/Upgrade-"))
  : fs.readFileSync(marker, "utf8");
assert(root.startsWith(p.resolve("lab") + p.sep + "Upgrade-"));
if (fresh) fs.writeFileSync(marker, root);
app.disableHardwareAcceleration();
app.setPath("userData", root);
const folders = fs
  .readdirSync("lab/repos")
  .map((d) => fs.realpathSync.native(p.resolve("lab/repos", d)));
dialog.showOpenDialog = async () => ({ filePaths: folders });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => app.exit(1), 60000);
app.once("browser-window-created", (_, win) =>
  win.webContents.once("did-finish-load", async () => {
    try {
      const js = (code) => win.webContents.executeJavaScript(code),
        api = (...args) => js("api.call(..." + JSON.stringify(args) + ")");
      await wait(400);
      if (fresh) {
        await js("document.querySelector('dialog').close()");
        await api("prefs", null, {
          started: true,
          theme: "Светлая",
          page: "Обзор",
        });
        await api("add");
        const [x, y] = (await api("state")).projects;
        await api("edit", x.id, {
          notes: "До обновления",
          links: [{ id: y.id, type: "Использует API" }],
        });
        await api("draft", x.id, "README.md", { text: "Черновик" });
        await api("protect", null, true);
      } else {
        const data = await api("state"),
          [x, y] = data.projects;
        assert.equal(data.projects.length, 6);
        assert(data.protected);
        assert.equal(x.notes, "До обновления");
        assert.equal(x.links[0].id, y.id);
        assert.equal(data.prefs.theme, "Светлая");
        assert.equal((await api("draft", x.id, "README.md")).text, "Черновик");
        assert(await js("!!document.querySelector('.mode')"));
        if (!fromRC) {
          const copy = fs
            .readdirSync(root)
            .filter((n) => n.startsWith("before-040"))
            .sort()
            .at(-1);
          assert(copy);
          const db = new (require("node:sqlite").DatabaseSync)(
            p.join(root, copy),
            { readOnly: true },
          );
          assert.equal(
            db.prepare("pragma quick_check").get().quick_check,
            "ok",
          );
          assert.equal(
            db.prepare("select count(*) n from kv where k='flow/version'").get()
              .n,
            from043 ? 1 : 0,
          );
          db.close();
        }
      }
      console.log(
        fresh ? "Old protected profile created" : "Profile migration OK",
      );
      app.exit(0);
    } catch (e) {
      console.error(e);
      app.exit(1);
    }
  }),
);
require(
  p.resolve(
    "dist",
    fresh
      ? fromRC
        ? "v1.0.0-rc.1"
        : from043
          ? "v0.4.3"
          : "v0.3.6"
      : "v" + require("./package.json").version,
    "win-unpacked/resources/app/main.js",
  ),
);
