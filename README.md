# HY2XS Core

<p align="center">
  <img src="apps/frontend/src/assets/logo.png" width="96" alt="HY2XS logo">
</p>

<p align="center">
  <b>Свой сервер Hysteria2. Своя панель управления.</b><br>
  Готовый пакет для развёртывания на Debian 13 — без сборки проекта на сервере.
</p>

<p align="center">
  <a href="https://github.com/flamy-studio/HY2XS_Core/actions/workflows/build.yml"><img alt="Production build" src="https://github.com/flamy-studio/HY2XS_Core/actions/workflows/build.yml/badge.svg?branch=main"></a>
  <img alt="Debian 13" src="https://img.shields.io/badge/Debian-13-A81D33">
  <img alt="amd64" src="https://img.shields.io/badge/architecture-amd64-555555">
  <img alt="systemd" src="https://img.shields.io/badge/runtime-systemd-111827">
  <img alt="nftables" src="https://img.shields.io/badge/firewall-nftables-2563eb">
  <img alt="AGPL-3.0-only" src="https://img.shields.io/badge/license-AGPL--3.0--only-green">
</p>

[Документация](docs/README.md) · [Установка](docs/guide.md#быстрый-старт-для-нового-сервера) · [Приёмка](docs/acceptance/README.md) · [Изменения](CHANGELOG.md)

## Что такое HY2XS

HY2XS Core — установщик и веб-панель для собственного сервера Hysteria2.
Он берёт на себя подготовку сервисов, конфигурации и сетевых правил, а после
установки позволяет управлять доступом через браузер. В основе — официальный
Hysteria2, а не отдельная реализация протокола.

Собираете пакет один раз на отдельной машине. На целевом сервере запускаете
установщик: Go, Bun, Node.js и frontend-toolchain там не нужны.

## Возможности

- Управление пирами и выдача клиентских конфигураций.
- Статистика трафика, состояние сервера и системные журналы в панели.
- TLS через ACME или собственные сертификаты; встроенное управление сервисами systemd.
- Проверка конфигурации и целостности пакета перед установкой; контролируемое применение nftables с защитным откатом при сбое.
- Команды проверки состояния и диагностики с удалением секретов из support-bundle.
- Русский и английский интерфейс панели.

## Перед установкой

| Требование | Поддерживаемый профиль |
| --- | --- |
| Сервер | Чистый Debian 13, amd64 (x86_64), systemd |
| Сеть | Публичный IPv4, DNS A-запись на этот сервер |
| Доступ | SSH по ключу; порт должен совпадать с конфигурацией |
| Порты по умолчанию | SSH TCP/2323, Hysteria UDP/443, ACME HTTP-01 TCP/80 |
| Панель | `127.0.0.1:8080`, доступ через SSH-туннель |

**Важно:** установщик рассчитан на отдельный чистый сервер. Профиль по
умолчанию управляет nftables (`takeover`); заранее убедитесь, что есть
доступ к консоли провайдера. HY2XS не перенастраивает sshd за вас и не
открывает панель в Интернет.

## Как начать

1. Подготовьте чистый Debian 13 и DNS. Настройте SSH по инструкции, не закрывая действующую сессию до проверки нового входа.
2. Получите готовый `hy2xs-install-<version>.tar.gz` и соответствующий `.sha256` из проверенного выпуска. Если готового публичного пакета ещё нет, используйте [инструкцию сборки](docs/build/02-build-layer-and-package.md). ZIP исходников GitHub не является install-пакетом.
3. Проверьте SHA-256 архива, распакуйте его и перейдите в каталог `hy2xs-install`. Скопируйте конфигурацию за пределы архива, укажите свои домен, публичный host, email ACME и SSH-порт. Значения `.invalid` — только примеры.
4. Запустите установку от root с отдельным source-config, как описано в [пошаговом руководстве](docs/guide.md#быстрый-старт-для-нового-сервера).
5. Получите bootstrap-учётные данные на сервере и откройте панель через SSH local forwarding. Создайте первый пир в интерфейсе.

Оператору доступны [подробная установка и настройка](docs/guide.md),
[production runbook](docs/operations/13-production-runbook.md) и
[разбор типовых ошибок](docs/operations/12-operations-and-troubleshooting.md).

## Состояние проекта

Линия HY2XS **1.0.0** прошла внутреннюю production-приёмку на Debian 13 с
официальным клиентом Hysteria 2.12.2: сборка, чистая установка, перезагрузка,
панель, пиры, диагностика и реальный внешний E2E. Вердикт исторического RC5 —
`PASS / PRODUCTION E2E VALIDATED`.

Публичная редакция **1.0.1** готовится к повторной приёмке.
Сборки-кандидаты доступны после успешного прогона [GitHub Actions](https://github.com/flamy-studio/HY2XS_Core/actions/workflows/build.yml);
это не stable-релизы. Готовые принятые выпуски публикуются в
[Releases](https://github.com/flamy-studio/HY2XS_Core/releases).
Порядок сборки и продвижения — в [документации CI](docs/build/ci.md).

Публичная копия содержит обезличенные отчёты и нейтральный шаблон настройки.
Результат исходной приёмки не является подтверждением нового публичного
бинарного артефакта: для него необходим отдельный выпуск с собственным SHA-256
и повторной проверкой. [Протоколы приёмки](docs/acceptance/README.md).

## Что не входит в HY2XS

В текущей линии нет поддержки ARM64, других дистрибутивов, IPv6 production
baseline, автоматического обновления Hysteria2 на работающем узле, миграции
с 0.x, биллинга и multi-node управления. Для перехода с предыдущего поколения
нужна [чистая установка](docs/operations/14-legacy-cleanup.md).

## Под капотом

Go + Vue — панель управления; Bun + TypeScript — оркестратор установки;
SQLite — данные панели; systemd + nftables — эксплуатационный контур.

| Документация | Для чего |
| --- | --- |
| [Руководство](docs/guide.md) | Установка, конфигурация и эксплуатация |
| [Архитектура](docs/architecture/01-architecture-baseline.md) | Разделение build и target, границы системы |
| [Панель](docs/admin/04-admin-panel.md) | Управление, API и контракты |
| [Сборка](docs/build/02-build-layer-and-package.md) | Toolchain, lock-файлы и release package |
| [Runtime](docs/runtime/08-orchestrator-spec.md) | Preflight, применение и восстановление |
| [Тестирование](docs/testing/README.md) | Проверки по слоям и матрица сценариев |
| [Приёмка](docs/acceptance/README.md) | Результаты реальных прогонов |

## Лицензия

[GNU Affero General Public License v3.0 only (AGPL-3.0-only)](LICENSE).
Сторонние компоненты сохраняют собственные лицензии.

---

<p align="center">Разработано во <a href="https://flamy.studio">Flamy Studio</a>.</p>
