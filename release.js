const p = require("node:path"),
  fs = require("node:fs"),
  crypto = require("node:crypto");
const repo = "NoncensoredBalin/openspecui";
function inspect(release, current) {
  const version = /^v?(\d+\.\d+\.\d+)$/.exec(release.tag_name)?.[1];
  if (!version || release.prerelease || release.draft)
    throw Error("Нет стабильного выпуска");
  const values = current.split("-")[0].split(".").map(Number);
  const diff = version
    .split(".")
    .map((n, i) => Number(n) - values[i])
    .find((v) => v !== 0);
  const newer = diff === undefined ? current.includes("-") : diff > 0;
  const name = "SpecManager Setup " + version + ".exe";
  const file = release.assets?.find(
    (a) =>
      a.name === name &&
      /^sha256:[a-f0-9]{64}$/.test(a.digest) &&
      a.size > 0 &&
      a.size < 512 * 1024 * 1024,
  );
  return {
    version,
    current,
    newer,
    asset:
      newer && file
        ? {
            name,
            size: file.size,
            digest: file.digest,
            url:
              "https://github.com/" +
              repo +
              "/releases/download/" +
              release.tag_name +
              "/" +
              name.replaceAll(" ", "%20"),
          }
        : null,
  };
}
async function latest() {
  const res = await fetch(
    "https://api.github.com/repos/" + repo + "/releases/latest",
    { redirect: "error", signal: AbortSignal.timeout(12000) },
  );
  if (!res.ok) throw Error("Не удалось получить релиз GitHub · " + res.status);
  return inspect(await res.json(), require("./package.json").version);
}
async function download(asset, base) {
  const res = await fetch(asset.url, { signal: AbortSignal.timeout(240000) });
  if (
    !res.ok ||
    !/^https:\/\/(?:github\.com|release-assets\.githubusercontent\.com|objects\.githubusercontent\.com)\//.test(
      res.url,
    )
  )
    throw Error("Недоступен установщик");
  const hash = crypto.createHash("sha256");
  const dir = await fs.promises.mkdtemp(p.join(base, "SpecManager-")),
    target = p.join(dir, asset.name);
  const temp = target + ".part";
  try {
    const handle = await fs.promises.open(temp, "wx");
    let size = 0;
    try {
      for await (const chunk of res.body) {
        if ((size += chunk.length) > asset.size) throw Error("Размер превышен");
        hash.update(chunk);
        await handle.writeFile(chunk);
      }
      await handle.sync();
    } finally {
      await handle.close();
    }
    if (size !== asset.size || "sha256:" + hash.digest("hex") !== asset.digest)
      throw Error("Контрольная сумма установщика не совпадает");
    await fs.promises.rename(temp, target);
    return target;
  } catch (error) {
    await fs.promises.unlink(temp).catch(() => {});
    await fs.promises.rmdir(dir).catch(() => {});
    throw error;
  }
}
function compare(items) {
  const map = new Map();
  for (const { name, doc } of items) {
    if (!(doc?.openapi || doc?.swagger) || !doc.paths)
      throw Error("Не найден OpenAPI в " + name);
    for (const [path, methods] of Object.entries(doc.paths))
      for (const method of Object.keys(methods).filter((m) =>
        /^(get|post|patch|put|delete|options|head|trace)$/i.test(m),
      )) {
        const id = method.toUpperCase() + " " + path;
        if (!map.has(id)) map.set(id, new Map());
        map
          .get(id)
          .set(name, JSON.stringify([methods.parameters, methods[method]]));
      }
  }
  const result = [];
  for (const [id, defs] of map) {
    if (defs.size !== items.length)
      result.push(
        id + " · присутствует только в " + [...defs.keys()].join(", "),
      );
    else if (new Set(defs.values()).size > 1)
      result.push(id + " · определения различаются");
  }
  if (
    new Set(
      items.map((v) =>
        JSON.stringify(v.doc.components?.schemas || v.doc.definitions),
      ),
    ).size > 1
  )
    result.push("Различаются схемы данных");
  return [
    "Сравнено операций · " + map.size,
    ...result,
    "Структурное сравнение. Порядок полей может влиять на результат. Совместимость и интеграционные тесты требуют отдельной проверки.",
  ].join("\n");
}
module.exports = { inspect, latest, download, compare };
