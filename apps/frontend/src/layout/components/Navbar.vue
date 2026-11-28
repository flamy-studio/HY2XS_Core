<script setup lang="ts">
import { storeToRefs } from "pinia";
import { useRoute, useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import { useAppStore } from "@/store/modules/app";
import { useAdminStore } from "@/store/modules/admin";

const appStore = useAppStore();
const adminStore = useAdminStore();
const { t } = useI18n();

const route = useRoute();
const router = useRouter();

const { device } = storeToRefs(appStore); // Тип устройства: desktop — широкий экран, mobile — узкий экран

/**
 * Показать или скрыть левое меню.
 */
function toggleSideBar() {
  appStore.toggleSidebar(true);
}

/**
 * Полноэкранный режим через VueUse.
 */
const { isFullscreen, toggle } = useFullscreen();

/**
 * Выход из системы.
 *
 * Отмена диалога — это ОТВЕТ оператора, а не ошибка. ElMessageBox отклоняет
 * промис при нажатии «Отмена», и цепочка без разбора отказа оставляла в
 * консоли необработанное отклонение промиса на каждый передумавший выход.
 */
async function logout() {
  try {
    await ElMessageBox.confirm(t("common.logoutConfirm"), t("common.warning"), {
      confirmButtonText: t("navbar.logout"),
      cancelButtonText: t("common.cancel"),
      type: "warning",
    });
  } catch {
    return;
  }

  await adminStore.logout();
  router.push(`/login?redirect=${route.fullPath}`);
}
</script>

<template>
  <!-- Верхняя навигационная панель -->
  <div class="navbar">
    <!-- Хлебные крошки слева -->
    <div class="navbar-left">
      <hamburger
        :is-active="appStore.sidebar.opened"
        @toggleClick="toggleSideBar"
      />
      <breadcrumb />
    </div>

    <!-- Настройки навигации справа -->
    <div class="navbar-actions">
      <!-- Настройки навигации, скрытые на узком экране -->
      <div class="setting-container" v-if="device !== 'mobile'">
        <!-- Полноэкранный режим -->
        <div class="setting-item" @click="toggle">
          <svg-icon
            :icon-class="isFullscreen ? 'exit-fullscreen' : 'fullscreen'"
          />
        </div>
        <!-- Выбор языка -->
        <lang-select class="setting-item" />
      </div>

      <!-- Аватар пользователя -->
      <div class="avatar-dropdown">
        <el-dropdown trigger="click">
          <div class="avatar-container">
            <el-avatar :size="32" class="avatar-icon">
              <i-ep-user-filled />
            </el-avatar>
            <i-ep-caret-bottom class="w-3 h-3" />
          </div>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item @click="logout">
                {{ $t("navbar.logout") }}
              </el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </div>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.navbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 50px;
  background-color: #fff;
  box-shadow: 0 0 1px #0003;

  .navbar-left,
  .navbar-actions,
  .setting-container,
  .avatar-dropdown {
    display: flex;
    align-items: center;
    height: 100%;
  }

  .setting-container {
    .setting-item {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 30px;
      height: 50px;
      line-height: normal;
      color: #5a5e66;
      cursor: pointer;

      &:hover {
        background: rgb(249 250 251 / 100%);
      }
    }
  }

  .avatar-container {
    display: flex;
    gap: 6px;
    align-items: center;
    justify-content: center;
    height: 50px;
    padding: 0 8px;
    margin: 0;
    cursor: pointer;
    border-radius: 8px;

    &:hover {
      background: rgb(249 250 251 / 100%);
    }

    .avatar-icon {
      font-size: 18px;
    }
  }

  .avatar-dropdown {
    :deep(.el-dropdown) {
      display: flex;
      align-items: center;
      height: 100%;
    }
  }
}
</style>
