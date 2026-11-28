<script setup lang="ts">
import path from "path-browserify";
import { isExternal } from "@/utils/index";
import AppLink from "./Link.vue";

import { translateRouteTitleI18n } from "@/utils/i18n";
import SvgIcon from "@/components/SvgIcon/index.vue";

const props = defineProps({
  /**
   * Route, например level_3_1
   */
  item: {
    type: Object,
    required: true,
  },

  /**
   * Полный path родительского уровня, например /level/level_3/level_3_1
   */
  basePath: {
    type: String,
    required: true,
  },
});

const onlyOneChild = ref(); // Временная переменная для единственного дочернего route

/**
 * Проверяет, есть ли у текущего route только один дочерний route
 *
 * 1: если дочерний route один, возвращает true
 * 2: если дочерних routes нет, возвращает true
 *
 * @param children Массив дочерних routes
 * @param parent Текущий route
 */
function hasOneShowingChild(children = [], parent: any) {
  // Массив дочерних routes для отображения
  const showingChildren = children.filter((item: any) => {
    if (item.meta?.hidden) {
      return false; // Фильтрация скрытого дочернего route
    } else {
      onlyOneChild.value = item; // Запись единственного дочернего route, при нескольких routes переменная onlyOneChild не используется
      return true;
    }
  });

  // 1: если дочерний route один, возвращает true
  if (showingChildren.length === 1) {
    return true;
  }

  // 2: если дочерних routes нет, копирует текущий route как дочерний и возвращает true
  if (showingChildren.length === 0) {
    onlyOneChild.value = { ...parent, path: "", noShowingChildren: true };
    return true;
  }
  return false;
}

/**
 * Разбор path
 *
 * @param routePath Route path
 */
function resolvePath(routePath: string) {
  if (isExternal(routePath)) {
    return routePath;
  }
  if (isExternal(props.basePath)) {
    return props.basePath;
  }
  // Полный path = parent path (/level/level_3) + route path
  const fullPath = path.resolve(props.basePath, routePath); // Relative path → absolute path
  return fullPath;
}
</script>
<template>
  <div v-if="!item.meta || !item.meta.hidden">
    <!-- Route с одним дочерним route показывает этот единственный дочерний route -->
    <template
      v-if="
        hasOneShowingChild(item.children, item) &&
        (!onlyOneChild.children || onlyOneChild.noShowingChildren)
      "
    >
      <app-link v-if="onlyOneChild.meta" :to="resolvePath(onlyOneChild.path)">
        <el-menu-item :index="resolvePath(onlyOneChild.path)">
          <svg-icon
            v-if="onlyOneChild.meta && onlyOneChild.meta.icon"
            :icon-class="onlyOneChild.meta.icon"
          />
          <template #title>
            <el-tooltip
              :content="translateRouteTitleI18n(onlyOneChild.meta.title)"
              placement="right"
            >
              <span class="menu-title">{{
                translateRouteTitleI18n(onlyOneChild.meta.title)
              }}</span>
            </el-tooltip>
          </template>
        </el-menu-item>
      </app-link>
    </template>

    <!-- Содержит несколько дочерних routes  -->
    <el-sub-menu v-else :index="resolvePath(item.path)" teleported>
      <template #title>
        <svg-icon
          v-if="item.meta && item.meta.icon"
          :icon-class="item.meta.icon"
        />
        <el-tooltip
          v-if="item.meta && item.meta.title"
          :content="translateRouteTitleI18n(item.meta.title)"
          placement="right"
        >
          <span class="menu-title">{{
            translateRouteTitleI18n(item.meta.title)
          }}</span>
        </el-tooltip>
      </template>

      <sidebar-item
        v-for="child in item.children"
        :key="child.path"
        :item="child"
        :base-path="resolvePath(child.path)"
      />
    </el-sub-menu>
  </div>
</template>

<style scoped lang="scss">
.menu-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
