import type { App } from "vue";
import { createPinia } from "pinia";

const store = createPinia();

// Глобальная регистрация store
export function setupStore(app: App<Element>) {
  app.use(store);
}

export { store };
