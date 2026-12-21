const f = require("fs"),
  p = require("path"),
  assert = require("assert/strict");
const { run, node, spec } = require("./core");
let base = f.realpathSync.native(f.mkdtempSync(p.resolve("lab/Схема ")));
for (let k of [
  "APPDATA",
  "LOCALAPPDATA",
  "USERPROFILE",
  "HOME",
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  "CODEX_HOME",
])
  process.env[k] = p.join(base, k);
let project = p.join(base, "Система"),
  collection = p.join(base, "Коллекция"),
  store = p.join(base, "Store");
f.mkdirSync(project);
f.mkdirSync(p.join(collection, "presets"), { recursive: true });
f.writeFileSync(
  p.join(collection, "presets/strict.yaml"),
  "schema: spec-driven\ncontext: Проверка\n",
);
async function test() {
  let cli = async (args) => {
    let r = await run(project, node, args);
    console.log(args.slice(1, 3).join(" "), r.code, r.log.slice(0, 600));
    assert.equal(r.code, 0);
  };
  await cli(spec("Инициализация"));
  await cli(spec("Создать Workset", "system", [project, collection]));
  await cli(spec("Worksets"));
  await cli(spec("Подключить Preset", "strict", collection));
  await cli(spec("Создать", "check-example"));
  f.cpSync(
    p.resolve("node_modules/@fission-ai/openspec/schemas/spec-driven"),
    p.join(project, "openspec/schemas/custom"),
    { recursive: true },
  );
  await cli(spec("Создать", "check-custom", "custom"));
  await cli([
    spec("Версия")[0],
    "store",
    "setup",
    "local",
    "--path",
    store,
    "--no-init-git",
    "--json",
  ]);
  await cli(spec("Stores"));
  project = p.join(base, "Pointer");
  f.mkdirSync(p.join(project, "openspec"), { recursive: true });
  await run(project, "git.exe", ["init"]);
  f.writeFileSync(
    p.join(project, "openspec/config.yaml"),
    "store:\n  id: local\n  checkout: dedicated\n",
  );
  assert.throws(() => require("./core").checkTarget(project, "Создать"));
  require("./core").checkTarget(project, "Привязать Store");
  let dedicated = p.join(base, "Dedicated");
  f.cpSync(store, dedicated, { recursive: true });
  await cli(spec("Привязать Store", null, dedicated));
  await cli(spec("Отвязать Store"));
  await cli(spec("Забыть Store", "local"));
  await cli(spec("Зарегистрировать Store", null, store));
  await cli(spec("Удалить Workset", "system"));
  assert(f.existsSync(collection));
}
test();
