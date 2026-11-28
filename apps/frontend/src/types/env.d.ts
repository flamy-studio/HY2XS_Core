/// <reference types="vite/client" />

declare module "*.vue" {
  import { DefineComponent } from "vue";
  // `object` вместо `{}`: последний допускает любое ненулевое значение,
  // включая 0 и "", то есть не ограничивает ничего. Правило ban-types, под
  // которое здесь стояло подавление, в @typescript-eslint 8 удалено и
  // разделено на точечные — само подавление ссылалось на несуществующее имя.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const component: DefineComponent<object, object, any>;
  export default component;
}

// TypeScript-подсказки для переменных окружения
type ImportMetaEnv = Record<string, string | boolean | undefined>;

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
