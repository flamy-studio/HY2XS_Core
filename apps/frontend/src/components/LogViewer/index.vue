<template>
  <div class="app-container">
    <div class="page-toolbar">
      <el-form :model="queryParams" :inline="true">
        <el-form-item :label="$t('log.numLine')" prop="numLine">
          <el-select
            v-model="queryParams.numLine"
            style="width: 200px"
            @change="load"
          >
            <el-option
              v-for="option in LINE_OPTIONS"
              :key="option"
              :label="String(option)"
              :value="option"
            />
          </el-select>
        </el-form-item>
        <el-form-item prop="export">
          <el-button :loading="exporting" @click="handleExport">
            <template #icon>
              <i-ep-download />
            </template>
            {{ $t("common.export") }}
          </el-button>
        </el-form-item>
        <el-form-item prop="refresh">
          <el-button @click="load">
            <template #icon>
              <i-ep-refresh />
            </template>
            {{ $t("common.refresh") }}
          </el-button>
        </el-form-item>
      </el-form>
    </div>

    <el-card shadow="never">
      <el-table v-loading="loading" :data="records" class="log-table">
        <!--
          Ширины заданы явно и по назначению колонки.

          Без width/min-width Element Plus делит доступную ширину между
          колонками практически поровну: уровень и время получали по трети
          строки, а сообщение — тоже треть, хотя именно оно и является
          содержимым журнала. У Hysteria в msg приезжает диагностический JSON,
          поэтому колонка сообщения растягивается за счёт остатка, а служебные
          колонки зафиксированы.
        -->
        <el-table-column
          prop="level"
          label="level"
          width="110"
          align="center"
        />
        <el-table-column prop="msg" label="msg" min-width="640" align="left">
          <template #default="scope">
            <!--
              Сообщение ПЕРЕНОСИТСЯ, а не обрезается многоточием: у Hysteria
              это диагностический JSON, и обрезанная строка не отвечает ни на
              один вопрос, ради которого страницу открыли.
            -->
            <span class="log-message">{{ scope.row.msg }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="time" label="time" width="200" align="center" />
      </el-table>
    </el-card>
  </div>
</template>

<script setup lang="ts">
/**
 * Общая страница журнала: системного и Hysteria.
 *
 * Обе страницы были побайтово одинаковы, кроме вызываемого API, и обе несли
 * одни и те же три дефекта: колонки без ширин, экспорт с сетевым запросом ВНЕ
 * try и пустой catch, глушивший всё остальное. Починка в двух местах разошлась
 * бы снова — как разошлись форма ответа и обработка ошибок до этого.
 *
 * Различие между страницами вынесено в параметры: чем читать и что выгружать.
 */
import { AxiosPromise, AxiosResponse } from "axios";
import { ElMessage } from "element-plus";
import { onMounted, reactive, ref } from "vue";
import { useI18n } from "vue-i18n";

import { exportLogApi } from "@/api/log";
import { LogDto } from "@/api/log/types";
import { saveResponseAsFile } from "@/utils/download";

/** Строка журнала в объёме, который показывает таблица. */
interface LogRow {
  level: string;
  msg: string;
  time: string;
}

const props = defineProps<{
  /** Чтение страницы журнала. */
  fetchLogs: (query: LogDto) => AxiosPromise<PageVo<LogRow>>;
  /** Значение option для выгрузки: 0 — журнал админки, 1 — журнал Hysteria. */
  exportOption: number;
  /** Имя файла, если сервер его не назвал. */
  exportFileName: string;
}>();

const LINE_OPTIONS = [100, 200, 300];

const { t } = useI18n();

const loading = ref(false);
const exporting = ref(false);
const records = ref<LogRow[]>([]);
const queryParams = reactive<LogDto>({ numLine: LINE_OPTIONS[0] });

async function load() {
  loading.value = true;
  try {
    const { data } = await props.fetchLogs(queryParams);
    // Ответ обязан нести records на любой ветке — это контракт LogSystemPage.
    // Запасное значение здесь стоит не вместо контракта, а чтобы отказ формы
    // ответа не превращался в исключение внутри таблицы.
    records.value = data?.records ?? [];
  } finally {
    loading.value = false;
  }
}

/**
 * Выгрузка журнала.
 *
 * Сетевой запрос находится ВНУТРИ try. Раньше он стоял перед ним, поэтому его
 * отказ не ловился этим catch вовсе, а сам catch был пуст: оператор не получал
 * ни файла, ни причины.
 *
 * Отказ показывается ОДИН раз. Выгрузка приходит бинарным потоком и не
 * проходит через общий разбор конверта — у Blob нет полей code и errors, —
 * поэтому фразу здесь даёт сама страница.
 */
async function handleExport() {
  exporting.value = true;
  try {
    const response: AxiosResponse = await exportLogApi({
      option: props.exportOption,
    });
    saveResponseAsFile(response, props.exportFileName);
    ElMessage.success(t("common.downloadSuccess"));
  } catch {
    ElMessage.error(t("log.exportFailed"));
  } finally {
    exporting.value = false;
  }
}

onMounted(load);
</script>

<style scoped>
.log-message {
  display: inline-block;
  width: 100%;
  font-family: var(--el-font-family-mono, monospace);
  font-size: 12px;
  line-height: 1.5;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
