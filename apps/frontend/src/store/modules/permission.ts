import { RouteRecordRaw } from "vue-router";
import { defineStore } from "pinia";
import { asyncRoutes, constantRoutes } from "@/router";
import { store } from "@/store";

const modules = import.meta.glob("../../views/**/**.vue");
const Layout = () => import("@/layout/index.vue");

/**
 * Use meta.role to determine if the current user has permission
 *
 * @param roles Набор ролей пользователя
 * @param route Маршрут
 * @returns
 */
const hasPermission = (roles: string[], route: RouteRecordRaw) => {
  if (route.meta && route.meta.roles) {
    // Роль admin имеет все права, проверка пропускается
    if (roles.includes("admin")) {
      return true;
    }
    return roles.some((role) => {
      if (route.meta?.roles !== undefined) {
        return (route.meta.roles as string[]).includes(role);
      }
    });
  }
  return false;
};

/**
 * Рекурсивная фильтрация доступных async/dynamic routes
 *
 * @param routes Async/dynamic routes, возвращённые API
 * @param roles Набор ролей пользователя
 * @returns Возвращает async/dynamic routes, доступные пользователю
 */
const filterAsyncRoutes = (routes: RouteRecordRaw[], roles: string[]) => {
  const asyncRoutes: RouteRecordRaw[] = [];

  routes.forEach((route) => {
    const tmpRoute = { ...route }; // Копирование объекта через spread operator ES6

    // Проверка доступа пользователя/роли к маршруту
    if (hasPermission(roles, tmpRoute)) {
      if (tmpRoute.component?.toString() == "Layout") {
        tmpRoute.component = Layout;
      } else {
        const component = modules[`../../views/${tmpRoute.component}.vue`];
        if (component) {
          tmpRoute.component = component;
        } else {
          tmpRoute.component = modules[`../../views/error-page/404.vue`];
        }
      }

      if (tmpRoute.children) {
        tmpRoute.children = filterAsyncRoutes(tmpRoute.children, roles);
      }

      asyncRoutes.push(tmpRoute);
    }
  });

  return asyncRoutes;
};

// setup
export const usePermissionStore = defineStore("permission", () => {
  // state
  const routes = ref<RouteRecordRaw[]>([]);

  // actions
  function setRoutes(newRoutes: RouteRecordRaw[]) {
    routes.value = constantRoutes.concat(newRoutes);
  }

  /**
   * Генерация dynamic routes
   *
   * @param roles Набор ролей пользователя
   * @returns
   */
  function generateRoutes(roles: string[]) {
    // Получение доступных routes по ролям
    const accessedRoutes = filterAsyncRoutes(asyncRoutes, roles);
    setRoutes(accessedRoutes);
    return accessedRoutes;
  }

  return { routes, setRoutes, generateRoutes };
});

// Вне setup
export function usePermissionStoreHook() {
  return usePermissionStore(store);
}
