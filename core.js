const f = require("fs"),
  p = require("path"),
  { spawn } = require("child_process");
const skip =
  /^(?:\.git|node_modules|vendor|target|dist|build|\.?venv|__pycache__|\.cache|\.next|\.research|\.env.*)$/i;
function safe(root, file = "") {
  if (!p.isAbsolute(root) || f.realpathSync.native(root) !== root)
    throw Error("Путь изменён");
  let path = root;
  for (let part of file ? file.split("/") : []) {
    if (
      !part ||
      skip.test(part) ||
      /[\\:*?"<>|]|[. ]$/.test(part) ||
      /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part)
    )
      throw Error("Недопустимый путь");
    path = p.join(path, part);
    let s = f.lstatSync(path, { throwIfNoEntry: false });
    if (
      s &&
      (s.isSymbolicLink() ||
        (s.isFile() && s.nlink > 1) ||
        f.realpathSync.native(path).toLowerCase() !== path.toLowerCase())
    )
      throw Error("Ссылка запрещена");
  }
  return path;
}
function doc(root, file) {
  if (
    !/(\.md$|^openspec\/(?:config\.ya?ml|\.local\/store-checkout\.yaml|changes\/(?:archive\/)?[^/]+\/\.openspec\.yaml)$)/i.test(
      file,
    )
  )
    throw Error("Недопустимый документ");
  let path = safe(root, file);
  if (!f.existsSync(path)) return null;
  if (f.statSync(path).size > 3000000) throw Error("Файл больше 3 МБ");
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
    f.readFileSync(path),
  );
}
function save(root, file, old, data) {
  if (typeof data !== "string" || Buffer.byteLength(data) > 3000000)
    throw Error("Документ превышает 3 МБ");
  let path = safe(root, file),
    tmp = path + "." + crypto.randomUUID();
  if (doc(root, file) !== old) throw Error("Конфликт версий");
  f.mkdirSync(p.dirname(path), { recursive: true });
  f.writeFileSync(tmp, data, { flag: "wx", flush: true });
  try {
    if (doc(root, file) !== old) throw Error("Конфликт версий");
    f.renameSync(tmp, path);
  } finally {
    if (f.existsSync(tmp)) f.unlinkSync(tmp);
  }
}
function tasks(data, file) {
  let stack = [],
    comment = false;
  let fence = "",
    group = "",
    items = [],
    seen = new Map();
  for (let m of data.matchAll(/^([^\r\n]*)/gm)) {
    let s = m[1],
      b = s.match(/^\s*(\x60{3,}|~{3,})/);
    if (b) {
      if (!fence) fence = b[1];
      else if (b[1].startsWith(fence)) fence = "";
      continue;
    }
    if (fence) continue;
    if (comment) {
      comment = !s.includes("-->");
      continue;
    }
    if (s.includes("<!--") && !s.includes("-->")) comment = true;
    if (/^#+ /.test(s)) stack = [];

    if (/^#+ /.test(s)) group = s.replace(/^#+ /, "");
    let a = s.match(/^(\s*[-*+] +\[)([ xX])\]\s+(.+)/);
    if (a) {
      let key = JSON.stringify([file, group, a[3]]),
        n = seen.get(key) || 0;
      seen.set(key, n + 1);
      let indent = a[1].search(/[-*+]/);
      while (stack.length && stack.at(-1).indent >= indent) stack.pop();
      let parent = stack.at(-1)?.key;
      stack.push({ indent, key: key + n });
      items.push({
        parent,
        indent,
        file,
        group,
        key: key + n,
        name: a[3],
        done: a[2] !== " ",
        at: m.index + a[1].length,
      });
    }
  }
  return items;
}
function checkTarget(root, op) {
  if (op !== "Инициализация" && !f.existsSync(safe(root, "openspec")))
    throw Error("Сначала инициализируйте проект в выбранном каталоге");
  for (let name of ["openspec/config.yaml", "openspec/config.yml"]) {
    let text = doc(root, name);
    if (text === null) continue;
    let config;
    try {
      config = require("yaml").parse(text, { maxAliasCount: 10 });
    } catch {
      throw Error("Исправьте синтаксис " + name + " перед записью");
    }
    if (config?.store && !["Привязать Store", "Отвязать Store"].includes(op))
      throw Error(
        "Этот проект использует Store. Подключите каталог хранилища отдельно и выполняйте запись в нём.",
      );
    if (op === "Обновить" && config?.skillsScope !== "project")
      throw Error(
        "Сначала настройте локальные навыки через инициализацию с Codex.",
      );
  }
}
const node = p.join(__dirname, "node_modules/node/bin/node.exe"),
  cli = p.join(__dirname, "node_modules/@fission-ai/openspec/bin/openspec.js");
const commands = {
  Версия: ["--version"],
  Инициализация: [
    "init",
    "--tools",
    "codex",
    "--scope",
    "project",
    "--no-animation",
  ],
  План: ["update", "--dry-run", "--json"],
  Обновить: ["update"],
  Проверить: ["validate", "--all", "--json"],
  Создать: ["new", "change"],
  Статус: ["status", "--json", "--change"],
  Архивировать: ["archive", "--yes", "--json"],
  Stores: ["store", "list"],
  Worksets: ["workset", "list"],
  Presets: ["preset", "--help"],
  Схемы: ["schemas"],
  Диагностика: ["doctor"],
};
function spec(op, name, schema) {
  let args = commands[op];
  if (op === "Зарегистрировать Store")
    args = ["store", "register", safe(schema), "--json"];
  if (op === "Отвязать Store") args = ["store", "unbind", "--json"];
  if (op === "Обновить Presets") args = ["preset", "update"];
  if (op === "Удалить Workset" || op === "Забыть Store") {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(name)) throw Error("Укажите имя");
    args =
      op === "Забыть Store"
        ? ["store", "unregister", name, "--json"]
        : ["workset", "remove", name, "--yes", "--json"];
  }
  if (op === "Проверка Store") args = ["store", "doctor"];
  if (op === "Привязать Store")
    args = ["store", "bind", safe(schema), "--json"];
  if (op === "Подключить Preset" || op === "Создать Workset") {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(name)) throw Error("Проверьте имя");
    args =
      op === "Подключить Preset"
        ? ["preset", "add", name, safe(schema)]
        : [
            "workset",
            "create",
            name,
            ...schema.flatMap((path) => ["--member", safe(path)]),
            "--json",
          ];
  }
  if (!Array.isArray(args)) throw Error("Нет команды");
  if (["Создать", "Статус", "Архивировать"].includes(op)) {
    if (!/^[a-z][a-z0-9-]*$/.test(name))
      throw Error("Нужно имя вида add-search");
    args = [...args, name];
    if (schema && op === "Создать") {
      if (!/^[\w-]+$/.test(schema)) throw Error("Схема");
      args.push("--schema", schema);
    }
  }
  return [cli, ...args];
}
const mask = (s) =>
  s.replace(
    /-----BEGIN [^-]+-----[\s\S]*?(?:-----END [^-]+-----|$)|(?:password|token|secret|api[_-]?key|authorization)\s*[:=].*|(?:sk-|ghp_|github_pat_)[\w-]+/gi,
    "[скрыто]",
  );
function run(cwd, exe, args, job = {}, input) {
  return new Promise((resolve) => {
    if (!p.isAbsolute(exe)) {
      let file = require("./local").lookup(exe);
      if (!file) return resolve({ code: -1, log: "Нет в PATH: " + exe });
      exe = file;
    }
    const env = { ...process.env };
    if (exe === node || p.basename(exe).toLowerCase() === "git.exe") {
      for (const key of Object.keys(env))
        if (
          /(?:PASSWORD|TOKEN|API_KEY|SECRET|^GIT_|^NODE_OPTIONS|^NODE_PATH|^SSH_AUTH_SOCK)/i.test(
            key,
          )
        )
          delete env[key];
    }
    let child = spawn(exe, args, {
      cwd,
      windowsHide: true,
      shell: false,
      env: {
        ...env,
        OPENSPEC_TELEMETRY: "0",
        DO_NOT_TRACK: "1",
        GIT_OPTIONAL_LOCKS: "0",
        GIT_TERMINAL_PROMPT: "0",
        GIT_NO_LAZY_FETCH: "1",
        NODE_OPTIONS: "",
      },
    });
    job.child = child;
    job.log = "";
    child.stdin.on("error", () => {});
    child.stdin.end(input);
    for (let stream of [child.stdout, child.stderr])
      stream
        .setEncoding("utf8")
        .on("data", (s) => (job.log = (job.log + s).slice(-2000000)));
    child.on("error", (e) => (job.log += e.message));
    child.on("close", (code) => {
      delete job.child;
      resolve({ code, log: mask(job.log.trimEnd()) });
    });
  });
}
const git = (cwd, ...args) =>
  run(cwd, "git.exe", [
    "--no-pager",
    "-c",
    "core.fsmonitor=false",
    "-c",
    "core.quotePath=false",
    "-c",
    "submodule.recurse=false",
    ...args,
  ]);
module.exports = {
  skip,
  safe,
  doc,
  save,
  tasks,
  node,
  spec,
  mask,
  run,
  git,
  checkTarget,
};
