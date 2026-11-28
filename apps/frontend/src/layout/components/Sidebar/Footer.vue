<script setup lang="ts">
import { FLAMY_NAME, FLAMY_URL } from "@/constants/branding";

defineProps({
  collapse: {
    type: Boolean,
    required: true,
  },
});
</script>

<template>
  <div class="sidebar-footer" :class="{ 'is-collapsed': collapse }">
    <!--
      Свёрнутое меню шириной 54px не вмещает фразу целиком, поэтому в нём
      остаётся только имя-ссылка. Прятать подпись совсем нельзя: атрибуция
      обязана быть видна в обоих состояниях.
    -->
    <a
      v-if="collapse"
      class="sidebar-footer-brand"
      :href="FLAMY_URL"
      target="_blank"
      rel="noopener noreferrer"
      >{{ FLAMY_NAME }}</a
    >
    <i18n-t v-else keypath="sidebar.developedBy" tag="span" scope="global">
      <template #brand>
        <a
          class="sidebar-footer-brand"
          :href="FLAMY_URL"
          target="_blank"
          rel="noopener noreferrer"
          >{{ FLAMY_NAME }}</a
        >
      </template>
    </i18n-t>
  </div>
</template>

<style lang="scss" scoped>
.sidebar-footer {
  display: flex;
  align-items: center;
  justify-content: center;
  height: $sidebarFooterHeight;
  padding: 0 12px;
  overflow: hidden;
  font-size: 12px;
  line-height: 1.2;
  color: rgb(255 255 255 / 45%);
  text-align: center;
  white-space: nowrap;
  background-color: var(--menuBg);
  border-top: 1px solid rgb(255 255 255 / 6%);
}

.sidebar-footer.is-collapsed {
  padding: 0 4px;
}

.sidebar-footer-brand {
  color: var(--el-color-primary);
  text-decoration: none;

  &:hover,
  &:focus-visible {
    text-decoration: underline;
  }
}
</style>
