const { mask, run, safe } = require("./core");
function prepare(input) {
  if (typeof input !== "string" || !input.trim()) throw Error("Пустое задание");
  return mask(input).replace(
    /^.*(?:\.env\b|BEGIN .*PRIVATE KEY|github_pat_|Bearer\s+\S+|(?:access|refresh)[_-]?token|password|секретный ключ|пароль).*$/gim,
    "[скрыто]",
  );
}
function summary(log) {
  const result = { activity: [], checks: [], answer: "" };
  for (const line of (log || "").split("\n")) {
    if (!line.startsWith("{")) continue;
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    if (e.type === "thread.started" && /^[a-f0-9-]{36}$/i.test(e.thread_id))
      result.thread = e.thread_id;
    if (e.type === "turn.failed" || e.type === "error")
      result.error = String(
        e.error?.message || e.message || "Ошибка Codex",
      ).slice(0, 2000);
    const item = e.item;
    if (!item) continue;
    if (item.type === "agent_message" && item.text)
      result.answer = String(item.text).slice(-20000);
    if (item.type === "command_execution") {
      const label =
        (item.exit_code == null
          ? "Запуск"
          : item.exit_code === 0
            ? "Успешно"
            : "Ошибка") +
        " · " +
        String(item.command).slice(0, 500);
      result.activity.push(label);
      if (
        item.exit_code != null &&
        /\b(test|vitest|jest|pytest|check|validate|typecheck)\b/i.test(
          item.command,
        )
      )
        result.checks.push(label);
    }
    if (item.type === "file_change")
      for (const change of item.changes || [])
        result.activity.push("Файл · " + change.path);
  }
  result.activity = result.activity.slice(-35);
  return result;
}
function args(job, mode) {
  const common = ["exec", "--sandbox", mode];
  return job.resumeThread
    ? [...common, "resume", "--json", job.resumeThread, "-"]
    : [...common, "--json", "-"];
}
function analyze(root, job) {
  return run(
    safe(root),
    "codex.exe",
    args(job, "read-only"),
    job,
    prepare(job.input),
  );
}
function implementation(input) {
  const text = prepare(input).trim();
  const prefix =
    "Моя просьба: выполни приложенное техническое задание полностью, приступай к реализации.";
  return [
    text.startsWith(prefix) ? text : prefix + "\n" + text,
    "Работай только внутри текущего проекта. Не читай секреты. Сохрани чужие изменения. Не выполняй commit, push, сброс или переключение веток. Запусти необходимые проверки и перечисли изменённые файлы, результаты и ограничения.",
  ].join("\n\n");
}
function implement(root, job) {
  return run(
    safe(root),
    "codex.exe",
    args(job, "workspace-write"),
    job,
    job.input,
  );
}
module.exports = { summary, args, prepare, analyze, implementation, implement };
