# Публичная сборка в GitHub Actions

Workflow [HY2XS Production Build](https://github.com/flamy-studio/HY2XS_Core/actions/workflows/build.yml)
использует штатный `tools/build/build.sh` внутри Debian 13 amd64 на
GitHub-hosted Ubuntu runner. Docker нужен только для сборочной среды:
на целевом сервере архитектура установки не меняется.

## Контракт

- Push в `main`, pull request в `main` и ручной запуск проверяют builder.
- Toolchain и версии берутся из `versions.env`; контрольные суммы проверяет
  штатный builder. На первой публичной сборке Hysteria закреплена через
  `tools/build/hysteria-lock.env` (канал `pinned`, сейчас v2.12.2).
  Этот режим фиксирует выбор версии, но не отменяет сетевую загрузку бинарника.
- `BUN_FLAVOR=x64-baseline`, `GOAMD64=v1`: базовый профиль CPU для amd64.
- Тесты, аудит зависимостей по штатной политике, проверка совместимости
  Hysteria и финальная проверка архива обязательны. Сбой блокирует артефакт.
- Успешная сборка `main` загружает два файла в Actions Artifacts:
  `hy2xs-install-<version>.tar.gz` и `.tar.gz.sha256`. Pull request не
  публикует кандидат. Доступ к Actions Artifacts может требовать входа в GitHub.
- Имя артефакта — `hy2xs-install-linux-amd64-<attempt>`; срок хранения
  запрошен 90 дней (с учётом настроек репозитория). Build ID содержит run ID
  и номер попытки; новая попытка не заменяет прежний артефакт.
- Workflow не имеет прав на запись в репозиторий и не создаёт релизы.

## Получение кандидата

В PowerShell с GitHub CLI:

```powershell
$repo = "flamy-studio/HY2XS_Core"
gh run list --repo $repo --workflow build.yml --branch main --limit 5
$runId = Read-Host "ID успешного запуска"
$attempt = Read-Host "Номер успешной попытки (обычно 1)"
gh run view $runId --repo $repo --attempt $attempt
$dest = Join-Path $PWD "hy2xs-candidate-$runId-$attempt"
gh run download $runId --repo $repo --name "hy2xs-install-linux-amd64-$attempt" --dir $dest
```

На отдельной Debian 13 VM перед установкой проверьте SHA-256 в каталоге
с обоими скачанными файлами, например для 1.0.1:

```bash
sha256sum -c hy2xs-install-1.0.1.tar.gz.sha256
```

Сохраните run ID, attempt, полный commit SHA из сводки запуска, Build ID и
SHA-256 архива в протоколе приёмки. Не редактируйте архив после проверки.

## Граница приёмки и stable

Зелёный CI подтверждает builder layer, а не установку на чистый сервер.
Перед выпуском отдельно проверяются актуальность upstream Hysteria и
встроенного toolchain, установка, панель, firewall, перезагрузка, диагностика
и внешний E2E согласно [матрице](../testing/README.md) и
[историческим отчётам](../acceptance/README.md).

После успешной приёмки тег ставится на точный исходный коммит, из которого
собран кандидат. В GitHub Release вручную загружаются тот же tar.gz и его
sidecar, без пересборки. Если исходники или зависимости изменены, нужен новый
кандидат и его собственная приёмка. До этого статус 1.0.1 — не stable.
