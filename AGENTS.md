# SpecManager
Работай на русском. Начни с README.md, RESULTS.md и openspec/changes/{desktop,workspace}/tasks.md. Сверь изменения на диске и версии в package-lock.json. Сохраняй архитектуру и документируй решения. Перед изменениями проверь зависимости между UI, IPC, SQLite, CLI и файлами.
Тестируй только в lab. Не подключай реальные проекты без разрешения. Не запускай платный Codex. Поддерживай локальную работу, изоляцию renderer и сохранность байтов Markdown. Отключай телеметрию OpenSpec переменной OPENSPEC_TELEMETRY=0.
Используй Node 24, npm test, openspec validate --all --strict и build.cmd. Для проверки EXE из корня после npm test используй dist/v0.3.3/win-unpacked/SpecManager.exe --smoke. Убедись, что checks.json, metrics.json и screen.png свежие. CLI тесты требуют возможности создать junction. Обнови tasks.md и отчёт по факту проверок. При сообщении о push укажи проект, ветку и короткий SHA.


Дополнительные прогоны Electron в lab описаны в RESULTS.md. Профили acceptance и stress рассчитаны на два последовательных запуска. Не запускай экземпляры одновременно. Не подключай виртуальные машины пользователя. Перед выпуском сверь SHA256 основных ресурсов из установщика и portable с файлами сборки. Для обновления версии проверь package.json, package-lock.json, build.directories.output, README и AGENTS.
