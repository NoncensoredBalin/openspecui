const f = require("node:fs"),
  p = require("node:path"),
  assert = require("node:assert/strict");
const { perform } = require("./checkpoint"),
  { args, summary } = require("./codex");
async function test() {
  const base = f.mkdtempSync(p.resolve("lab/Восстановление ")),
    root = p.join(base, "Тестовый проект"),
    dir = p.join(base, "backup");
  f.mkdirSync(root);
  const path = (n) => p.join(root, n);
  f.writeFileSync(path("test.js"), "старое\r\n");
  f.writeFileSync(path("bin.dat"), Buffer.from([1, 0, 9]));
  f.writeFileSync(path(".env"), "hidden");
  const key = require("crypto").randomBytes(32);
  const run = (op, name) => perform({ op, name, key, root, dir });
  assert.equal(run("start").count, 2);
  f.writeFileSync(path("test.js"), "новое");
  f.unlinkSync(path("bin.dat"));
  f.writeFileSync(path("new"), "generated");
  assert.equal(run("end").length, 3);
  const encrypted = f.readFileSync(p.join(dir, "after"));
  f.writeFileSync(p.join(dir, "after"), encrypted.subarray(0, 12));
  assert.throws(() => run("restoreAll", ["new"]), /повреждён/);
  assert(f.existsSync(path("new")));
  f.writeFileSync(p.join(dir, "after"), encrypted);
  assert(run("preview", "test.js").diff.includes("старое"));
  assert.throws(() => run("restore", "../backup"));
  const group = ["bin.dat", "new", "test.js"];
  f.writeFileSync(path("test.js"), "конфликт");
  assert.throws(() => run("restoreAll", group), /Конфликт/);
  assert(!f.existsSync(path("bin.dat")));
  assert(f.existsSync(path("new")));
  f.writeFileSync(path("test.js"), "новое");
  run("restore", "bin.dat");
  assert.deepEqual(f.readFileSync(path("bin.dat")), Buffer.from([1, 0, 9]));
  assert.equal(run("restoreAll", group), 2);
  assert.equal(run("restoreAll", group), 0);
  assert(!f.existsSync(path("new")));
  f.writeFileSync(path("test.js"), "внешняя правка");
  assert.throws(() => run("restore", "test.js"));
  assert.equal(f.readFileSync(path("test.js"), "utf8"), "внешняя правка");
  f.writeFileSync(path("test.js"), "новое");
  run("restore", "test.js");
  assert.equal(f.readFileSync(path("test.js"), "utf8"), "старое\r\n");
  const thread = crypto.randomUUID();
  const events = [
    { type: "thread.started", thread_id: thread },
    {
      type: "item.completed",
      item: { type: "command_execution", command: "npm test", exit_code: 1 },
    },
    {
      type: "item.completed",
      item: { type: "agent_message", text: "Есть вопрос?" },
    },
  ]
    .map((e) => JSON.stringify(e))
    .join("\n");
  assert.equal(summary(events).thread, thread);
  assert.equal(summary(events).checks.length, 1);
  assert.equal(summary(events).answer, "Есть вопрос?");
  assert.deepEqual(args({ resumeThread: thread }, "workspace-write"), [
    "exec",
    "--sandbox",
    "workspace-write",
    "resume",
    "--json",
    thread,
    "-",
  ]);
  const mem = new Map(),
    list = ["a", "b", "c", "d"].map((id) => ({
      id,
      root,
      info: { changes: [], os: true },
      links: [],
    }));
  list[0].links = list.slice(1).map(({ id }) => ({ id }));
  const flow = require("./flow").controller({
    projects: () => list,
    event() {},
    send() {},
    get: (k, d) => structuredClone(mem.get(k) ?? d),
    put: (k, v) => mem.set(k, structuredClone(v)),
    transaction: (fn) => fn(),
  });
  const op = (i, action, rest) =>
    flow.handle(list[i], { op: action, id: "common", ...rest });
  await op(0, "idea", { goal: "Общее", members: ["b", "c", "d"] });
  await op(1, "dependency", { deps: ["a"] });
  await op(2, "dependency", { deps: ["a"] });
  await op(3, "dependency", { deps: ["b", "c"] });
  await assert.rejects(op(0, "dependency", { deps: ["d"] }), /Замкнутая/);
  await op(3, "criteria", { text: "API v2" });
  assert.equal(flow.view(list[0]).work.common.criteria, "API v2");
  await op(0, "pause", { text: "Ждём ответ" });
  assert.equal(flow.view(list[0]).work.common.pause, "Ждём ответ");
  const rel = require("./release");
  const release = {
    tag_name: "v1.0.0",
    assets: [
      {
        name: "SpecManager Setup 1.0.0.exe",
        size: 123,
        digest: "sha256:" + "a".repeat(64),
      },
    ],
  };
  assert(rel.inspect(release, "1.0.0-rc.1").asset);
  assert(!rel.inspect(release, "1.0.0").asset);
  const realFetch = global.fetch;
  try {
    const bytes = Buffer.alloc(123, 1);
    const asset = rel.inspect(release, "0.4.3").asset;
    const initial = f.readdirSync(base);
    global.fetch = async (url) => ({ ok: true, url, body: [bytes] });
    await assert.rejects(rel.download(asset, base), /сумма/);
    await assert.rejects(
      rel.download({ ...asset, size: 10 }, base),
      /превышен/,
    );
    assert.deepEqual(f.readdirSync(base), initial);
    asset.digest =
      "sha256:" +
      require("node:crypto").createHash("sha256").update(bytes).digest("hex");
    assert.deepEqual(f.readFileSync(await rel.download(asset, base)), bytes);
  } finally {
    global.fetch = realFetch;
  }
  release.assets[0].digest = "invalid";
  assert(!rel.inspect(release, "0.4.3").asset);
  assert(
    rel
      .compare([
        { name: "a", doc: { openapi: "3", paths: { "/test": { get: {} } } } },
        { name: "b", doc: { openapi: "3", paths: {} } },
      ])
      .includes("GET /test"),
  );
  const makeRecords = () =>
    list.forEach((y) => {
      y.root = p.join(base, "repo-" + y.id);
      const dir = p.join(y.root, "openspec/changes/common");
      f.mkdirSync(p.join(dir, "specs/login"), { recursive: true });
      for (const [file, text] of Object.entries({
        "proposal.md": "# Тест",
        "design.md": "# Решение",
        "tasks.md": "- [ ] Проверка",
        "specs/login/spec.md":
          "## ADDED Requirements\n\n### Requirement: Login\nSystem SHALL allow login.\n\n#### Scenario: Login\n- **WHEN** requested\n- **THEN** show button\n",
      }))
        f.writeFileSync(p.join(dir, file), text);
    });
  makeRecords();
  const revisions = {};
  for (let i = 0; i < list.length; i++) {
    const res = await op(i, "review", {});
    assert(res.ready, res.reason);
    revisions[list[i].id] = res.revision;
  }
  await assert.rejects(
    op(0, "approveGroup", { criteria: "API v2", revisions: {} }),
  );
  await op(0, "approveGroup", { criteria: "API v2", revisions });
  assert(list.every((y) => flow.view(y).work.common.approved));
  await assert.rejects(
    op(3, "copy", { revision: revisions.d, text: "Проверка" }),
    /Дождитесь/,
  );
  console.log("release OK");
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
