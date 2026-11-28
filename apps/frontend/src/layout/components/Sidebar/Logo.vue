<script lang="ts" setup>
defineProps({
  collapse: {
    type: Boolean,
    required: true,
  },
});

const logo = ref(new URL(`../../../assets/logo.png`, import.meta.url).href);
</script>

<template>
  <div class="sidebar-logo">
    <transition name="sidebarLogoFade">
      <router-link
        v-if="collapse"
        key="collapse"
        class="sidebar-logo-link"
        to="/"
      >
        <img :src="logo" class="sidebar-logo-image" />
      </router-link>

      <router-link v-else key="expand" class="sidebar-logo-link" to="/">
        <img :src="logo" class="sidebar-logo-image" />
        <span class="sidebar-logo-title">HY2XS</span>
      </router-link>
    </transition>
  </div>
</template>

<style lang="scss" scoped>
.sidebar-logo {
  width: 100%;
  height: 50px;
  background-color: var(--menuBg);
  border-bottom: 1px solid rgb(255 255 255 / 6%);
}

.sidebar-logo-link {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
}

.sidebar-logo-image {
  width: 20px;
  height: 20px;
}

.sidebar-logo-title {
  margin-left: 12px;
  font-size: 14px;
  font-weight: 700;
  color: #fff;
}

.sidebarLogoFade-enter-active {
  transition: opacity 2s;
}

.sidebarLogoFade-leave-active,
.sidebarLogoFade-enter-from,
.sidebarLogoFade-leave-to {
  opacity: 0;
}
</style>
