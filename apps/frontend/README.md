# HY2XS admin frontend

Frontend-часть панели HY2XS admin.

## Языки интерфейса

Поддерживаемые языки:

- русский;
- английский.

Язык по умолчанию — русский.

## Production-сборка

Frontend собирается production builder'ом из [`tools/build`](../../tools/build). На target server frontend не собирается.

Локальная проверка:

```sh
pnpm install --frozen-lockfile
bun test test/i18n-runtime.test.ts
pnpm run verify
```

Runtime-тест обходит все строковые сообщения русского и английского словарей
через установленный `vue-i18n`. Он проверяет не только исключения, но и
compiler diagnostics в `console.error`: некоторые версии компилятора сообщают
ошибку формата без исключения из `t()`.
