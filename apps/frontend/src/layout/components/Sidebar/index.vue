<script setup lang="ts">
import { useRoute } from "vue-router";

import SidebarItem from "./SidebarItem.vue";
import Logo from "./Logo.vue";
import Footer from "./Footer.vue";

import { usePermissionStore } from "@/store/modules/permission";
import { useAppStore } from "@/store/modules/app";
import variables from "@/styles/variables.module.scss";

const permissionStore = usePermissionStore();
const appStore = useAppStore();

const route = useRoute();
</script>

<template>
  <div class="has-logo">
    <logo :collapse="!appStore.sidebar.opened" />
    <el-scrollbar>
      <el-menu
        :default-active="route.path"
        :collapse="!appStore.sidebar.opened"
        :background-color="variables.menuBg"
        :text-color="variables.menuText"
        :active-text-color="variables.menuActiveText"
        :unique-opened="false"
        :collapse-transition="false"
        mode="vertical"
      >
        <sidebar-item
          v-for="route in permissionStore.routes"
          :item="route"
          :key="route.path"
          :base-path="route.path"
        />
      </el-menu>
    </el-scrollbar>
    <Footer :collapse="!appStore.sidebar.opened" />
  </div>
</template>
