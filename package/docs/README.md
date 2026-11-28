# HY2XS install package

Этот пакет создаётся production builder'ом на Debian 13 amd64.

Пакет предназначен для чистого Debian 13 target и содержит:

- compiled install-only orchestrator;
- bundled HY2XS admin;
- templates;
- systemd units;
- package metadata и checksums.

Перед установкой скопируйте шаблон в отдельный файл и замените домен,
публичный host и email ACME на собственные значения. Проверьте SSH-порт.
Не меняйте файлы внутри пакета: они входят в его контрольные суммы.

```sh
cp config/hy2xs.env /root/hy2xs-target.env
chmod 600 /root/hy2xs-target.env
nano /root/hy2xs-target.env
./install.sh --config /root/hy2xs-target.env --non-interactive
```

Домен `.invalid` — пример, а не рабочий адрес. Установка выполняется от root
на чистом сервере после подготовки DNS, SSH и доступа через консоль провайдера.

Файл конфигурации обязан быть корректным UTF-8 без BOM/U+FEFF, NUL,
суррогатов и Unicode noncharacters. Установщик читает исходные байты строго и
отвергает повреждение на read-only preflight: молчаливой замены на U+FFFD и
изменений хоста при таком отказе нет.

В baseline нет target-side JavaScript, TypeScript, frontend или Go build step.

## Установка выполняется в две фазы

```text
PHASE 0 — READ ONLY                       выполняет install.sh
  проверка прав и checksums пакета
  clean-host preflight из распакованного архива
        ↓  ноль изменений на сервере
        ↓  exec
PHASE 1 — MUTATION                        выполняет orchestrator
  раскладка orchestrator и runtime-пакета
  установка
```

`install.sh` не изменяет на сервере ничего: он проверяет и передаёт управление.
Всю мутирующую фазу выполняет оркестратор, поэтому при любом отказе известно,
какие именно пути были созданы этой операцией.

HY2XS v1 **не устанавливается поверх** предыдущей установки и не мигрирует её
состояние. Если PHASE 0 обнаружит старую установку, установщик завершится с
ошибкой и **не изменит на сервере ничего**.

Проверить хост, ничего не устанавливая:

```sh
./orchestrator/hy2xs-orchestrator preflight-install --package-dir "$(pwd)" --config /root/hy2xs-target.env
```

Очистка предыдущей установки — отдельная явная операция оператора, она описана
в `docs/operations/14-legacy-cleanup.md` репозитория проекта и выполняется скриптом
`tools/legacy/purge-v0.sh`. Установщик её никогда не запускает сам.
