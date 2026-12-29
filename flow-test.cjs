const f = require("fs"),
  p = require("path"),
  assert = require("node:assert/strict"),
  { controller, verifySetup, snapshot } = require("./flow");
async function test() {
  const root = f.mkdtempSync(p.resolve("lab/Задание "));
  const memory = new Map(),
    x = { root, id: "x", info: { changes: [], os: true } };
  const flow = controller({
    projects: () => [x],
    event() {},
    send() {},
    put: (k, v) => memory.set(k, structuredClone(v)),
    get: (k, d) => structuredClone(memory.get(k) ?? d),
    transaction: (fn) => fn(),
  });
  const op = (op, rest = {}) => flow.handle(x, { op, id: "example", ...rest });
  const { token } = await op("setup");
  verifySetup(root, token);
  f.writeFileSync(p.join(root, "AGENTS.md"), "Мои правила");
  assert.throws(() => verifySetup(root, token));
  await op("idea", { goal: "Тест", members: [] });
  await op("pin");
  const dir = p.join(root, "openspec/changes/example");
  f.mkdirSync(dir, { recursive: true });
  const file = p.join(dir, "tasks.md");
  const raw = "\ufeff## Этап\r\n- [ ] Проверка <!-- заметка -->\r\n";
  f.writeFileSync(file, raw);
  const first = snapshot(root, "example");
  await assert.rejects(op("approve", { revision: first.revision }));
  assert.throws(() => snapshot(root, "../example"));
  f.writeFileSync(file, raw.replace("[ ]", "[x]"));
  const second = snapshot(root, "example");
  assert.equal(first.version, second.version);
  assert.notEqual(first.revision, second.revision);
  f.appendFileSync(file, "- [ ] Другой результат\r\n");
  assert.notEqual(first.version, snapshot(root, "example").version);
  flow.reconcile(
    x,
    { outlines: { example: first } },
    { changes: ["new-name"], outlines: { "new-name": second }, docs: [] },
  );
  assert.equal(flow.view(x).pin, "new-name");
  assert.equal(flow.view(x).work["new-name"].goal, "Тест");
  console.log("flow OK");
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
