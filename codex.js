const { mask, run, safe } = require("./core");
function prepare(input) {
  if (typeof input !== "string" || !input.trim()) throw Error("Пустое задание");
  return mask(input).replace(
    /^.*(?:\.env\b|BEGIN .*PRIVATE KEY|github_pat_|Bearer\s+\S+|(?:access|refresh)[_-]?token|password|секретный ключ|пароль).*$/gim,
    "[скрыто]",
  );
}
function analyze(root, job) {
  return run(
    safe(root),
    "codex.exe",
    ["exec", "--sandbox", "read-only", "--json", "-"],
    job,
    prepare(job.input),
  );
}
module.exports = { prepare, analyze };
