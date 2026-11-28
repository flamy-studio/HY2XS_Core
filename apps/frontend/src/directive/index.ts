import type { App } from "vue";

import { hasRole } from "./permission";

// Глобальная регистрация directive
export function setupDirective(app: App<Element>) {
  // Делает v-hasRole доступным во всех компонентах
  app.directive("hasRole", hasRole);
}
