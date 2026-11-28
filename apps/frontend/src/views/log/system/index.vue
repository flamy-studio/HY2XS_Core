<template>
  <log-viewer
    :fetch-logs="logSystemApi"
    :export-option="0"
    export-file-name="hy2xs-admin.log"
  />
</template>

<script lang="ts">
export default {
  name: "LogSystem",
};
</script>

<script setup lang="ts">
/**
 * Журнал админки.
 *
 * Разметка, ширины колонок и обработка выгрузки живут в LogViewer: страница
 * системного журнала и страница журнала Hysteria были побайтово одинаковы и
 * несли одни и те же дефекты в двух экземплярах.
 */
import LogViewer from "@/components/LogViewer/index.vue";
import { logSystemApi } from "@/api/log";
</script>
