const f = require("fs"),
  p = require("path"),
  assert = require("assert/strict"),
  { safe, doc, save, tasks, node, spec, run, git } = require("./core");
async function test() {
  f.mkdirSync("lab/profile", { recursive: true });
  let start = Date.now();
  for (let i = 1; i <= 6; i++) {
    let dir = p.resolve(
      "lab/repos",
      i < 4 ? "Альфа " + i : i < 6 ? "Бета " + i : "Соло 6",
    );
    f.mkdirSync(dir, { recursive: true });
    if (f.existsSync(p.join(dir, ".git"))) continue;
    let g = async (...args) => {
      let r = await git(dir, ...args);
      assert.equal(r.code, 0, r.log);
      return r.log;
    };
    await g("init");
    f.writeFileSync(p.join(dir, "README.md"), "# Тест");
    await g("add", "README.md");
    await g(
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.invalid",
      "commit",
      "-m",
      "Старт",
    );
    f.appendFileSync(p.join(dir, "README.md"), "\nИзменение");
    assert.match(await g("diff", "HEAD"), /Изменение/);
    if (i === 6) continue;
    let cli = async (...a) => {
      let r = await run(dir, node, spec(...a));
      assert.equal(r.code, 0, r.log);
    };
    await cli("Инициализация");
    await cli("Создать", "add-search");
    let file = "openspec/changes/add-search/tasks.md",
      s = "## Поиск\r\n- [x] Макет\r\n- [ ] Проверить поиск <!-- abc -->\r\n";
    save(dir, file, null, s);
    assert.equal(tasks(doc(dir, file), file).length, 2);
    assert.throws(() => save(dir, file, null, "x"));
    assert.throws(() => safe(dir, "../x"));
    await cli("Статус", "add-search");
  }
  console.log("setup ms", Date.now() - start);
  let dir = p.resolve("lab/repos/Альфа 1");
  let job = {},
    r = run(dir, node, ["-e", "setTimeout(()=>{},5000)"], job);
  job.child.kill();
  assert.notEqual((await r).code, 0);
  let t = Date.now();
  for (let d of f.readdirSync("lab/repos"))
    await git(p.resolve("lab/repos", d), "status", "--short", "--branch");
  console.log("6 status ms", Date.now() - t);
}
test();
