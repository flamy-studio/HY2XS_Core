<template>
  <log-viewer
    :fetch-logs="logHysteria2Api"
    :export-option="1"
    export-file-name="hysteria2.log"
  />
</template>

<script lang="ts">
export default {
  name: "LogHysteria",
};
</script>

<script setup lang="ts">
/**
 * Журнал Hysteria.
 *
 * Разметка, ширины колонок и обработка выгрузки живут в LogViewer — см.
 * страницу системного журнала.
 */
import LogViewer from "@/components/LogViewer/index.vue";
import { logHysteria2Api } from "@/api/log";
</script>
