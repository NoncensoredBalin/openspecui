const f = require("fs"),
  p = require("path"),
  assert = require("assert/strict"),
  { safe, doc, save, tasks, node, spec, run, git } = require("./core");
async function check() {
  let dir = p.resolve("lab/Проверка " + Date.now());
  f.mkdirSync(dir, { recursive: true });
  let cli = async (...a) => {
    let r = await run(dir, node, spec(...a));
    assert.equal(r.code, 0, r.log);
    console.log(a[0], r.log.slice(0, 100));
  };
  if (!f.existsSync(p.join(dir, "openspec"))) await cli("Инициализация");
  let name = "verify-" + Date.now();
  await cli("Создать", name);
  let path = "openspec/changes/" + name + "/";
  f.cpSync("openspec/changes/desktop/specs", p.join(dir, path, "specs"), {
    recursive: true,
  });
  save(
    dir,
    path + "proposal.md",
    null,
    f.readFileSync("openspec/changes/desktop/proposal.md", "utf8"),
  );
  let file = path + "tasks.md",
    s =
      "\ufeff## Кириллица\r\n- [ ] Тест <!-- keep -->\r\n~~~\n- [ ] Пример\n~~~\n";
  save(dir, file, null, s);
  assert.equal(tasks(s, file).length, 1);
  let watcher = f.watch(dir, { recursive: true }),
    observed = false;
  watcher.on("change", (_, n) => {
    if (n.endsWith("tasks.md")) observed = true;
  });
  f.appendFileSync(p.join(dir, file), "\n");
  assert.throws(() => save(dir, file, s, "lost"));
  save(dir, file, s + "\n", s.replace("[ ]", "[x]"));
  assert.equal(doc(dir, file), s.replace("[ ]", "[x]"));
  // Avoid discovering the parent SpecManager checkout above lab.
  const missing = await git(dir, "--git-dir=.git", "status");
  assert.notEqual(missing.code, 0);
  assert.match(missing.log, /\.git/);
  await cli("Проверить");
  watcher.close();
  assert(observed);
  await cli("Архивировать", name);
  assert(f.existsSync(p.join(dir, "openspec/specs/desktop-0/spec.md")));
  let link = p.join(dir, "link");
  if (!f.existsSync(link))
    f.symlinkSync(p.resolve("lab/repos"), link, "junction");
  assert.throws(() => safe(dir, "link/test.md"));
  assert.throws(() => safe(dir, "../test.md"));
  console.log("ok");
}
check();
