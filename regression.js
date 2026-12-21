const assert = require("node:assert/strict"),
  fs = require("fs"),
  p = require("path"),
  { Worker } = require("worker_threads");
const { safe, doc, save, tasks, git, node, spec, run } = require("./core");
const { replaceMany, capture, delta } = require("./recovery");
const root = fs.realpathSync.native(
  fs.mkdtempSync(p.resolve("lab/Регрессия ")),
);
function scan(dir, search = false) {
  return new Promise((ok, fail) => {
    let w = new Worker(p.resolve("scan.js"), {
      workerData: { root: dir, search },
    });
    w.once("message", ok);
    w.once("error", fail);
  });
}
async function test() {
  let prompt = require("./codex").prepare(
    "Описание\nAPI_KEY=example\nBearer hidden-value\n.env.production",
  );
  assert.equal(
    prompt.includes("example") ||
      prompt.includes("hidden-value") ||
      prompt.includes(".env"),
    false,
  );
  let mock = p.join(
    root,
    "Microsoft/WinGet/Packages/OpenAI.Codex_Microsoft.Winget.Source_8wekyb3d8bbwe",
  );
  fs.mkdirSync(mock, { recursive: true });
  let binary = p.join(mock, "codex-x86_64-pc-windows-msvc.exe");
  fs.writeFileSync(binary, "fixture");
  assert.equal(
    require("./local").lookup(
      "codex.exe",
      { PATH: "", LOCALAPPDATA: root },
      "x64",
    ),
    binary,
  );
  const file = "openspec/changes/test/tasks.md",
    s =
      "## Работа\r\n- [x] Сохранить\r\n  - [ ] Подзадача\r\n<!--\r\n- [ ] Скрыто\r\n-->\r\n";
  save(root, file, null, s);
  let data = await scan(root);
  assert.equal(data.items.length, 2);
  assert.equal(data.items[1].parent, data.items[0].key);
  let before = capture(root);
  save(root, file, s, s + "ещё");
  save(root, "openspec/specs/test/spec.md", null, "добавлено");
  let after = capture(root);
  replaceMany(delta(root, before, after));
  assert.deepEqual(capture(root), before);
  assert.throws(() =>
    replaceMany([
      { root, file, old: s, data: "b" },
      { root, file: "AGENTS.md", old: "конфликт", data: "c" },
    ]),
  );
  assert.equal(doc(root, file), s);
  assert.throws(() => save(root, file, s, "я".repeat(1600000)));
  assert.throws(() => safe(root, "C:/Windows/win.ini"));
  assert.throws(() => safe(root, "aux.md"));
  assert.throws(() => safe(root, "file.md:alternate"));
  let long = "директория/".repeat(30) + "длинное имя.md";
  save(root, long, null, "да");
  assert.equal(doc(root, long), "да");
  let hard = p.join(root, "hard.md");
  fs.linkSync(safe(root, file), hard);
  assert.throws(() => doc(root, "hard.md"));
  fs.unlinkSync(hard);
  assert.equal((await run(root, "missing-specmanager-test.exe", [])).code, -1);
  await assert.rejects(scan(p.join(root, "нет каталога")));
  assert.throws(() => spec("Создать", "--help"));
  assert.throws(() => spec("Подключить Preset", "..", root));
  assert(spec("Создать Workset", "system", [root]).includes(root));
  let g = async (...args) => {
    let r = await git(root, ...args);
    assert.equal(r.code, 0, r.log);
  };
  await g("init");
  await g(
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.invalid",
    "commit",
    "--allow-empty",
    "-m",
    "Старт",
  );
  await g("worktree", "add", "--detach", "ветка");
  await g("init", "вложенный");
  let found = await scan(root, true);
  assert(
    found.includes(p.join(root, "ветка")) &&
      found.includes(p.join(root, "вложенный")),
  );
  let bad = "openspec/config.yaml";
  save(root, bad, null, "[not: valid");
  assert.throws(() => require("./core").checkTarget(root, "Создать"));
  let r = await run(root, node, spec("Статус", "test"));
  console.log("invalid config", r.code, r.log.slice(0, 120));
  console.log(
    "recovery, conflicts, paths, worktree, nested repo, discovery, tasks: ok",
  );
}
test();
