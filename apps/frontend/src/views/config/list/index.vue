<template>
  <div class="app-container">
    <div class="page-toolbar">
      <el-form inline>
        <el-form-item>
          <el-button type="primary" @click="submitForm" :icon="Select">
            {{ $t("common.save") }}
          </el-button>
        </el-form-item>
      </el-form>
    </div>

    <el-alert
      :title="$t('config.orchestratorManaged')"
      type="info"
      :closable="false"
      style="margin-bottom: 12px"
    />

    <el-card shadow="never">
      <el-form
        ref="dataFormRef"
        :rules="dataFormRules"
        :model="dataForm"
        label-position="top"
      >
        <el-tooltip
          :content="$t('config.resetTrafficCronTip')"
          placement="bottom"
        >
          <el-form-item
            :label="$t('config.resetTrafficCron')"
            prop="resetTrafficCron"
          >
            <el-select
              v-model="dataForm.resetTrafficCron"
              filterable
              allow-create
              clearable
              :placeholder="$t('config.resetTrafficCron')"
              style="width: 50%"
            >
              <el-option
                v-for="item in cronResetTraffic"
                :key="item.value"
                :label="item.key"
                :value="item.value"
              />
            </el-select>
          </el-form-item>
        </el-tooltip>
      </el-form>
    </el-card>
  </div>
</template>

<script lang="ts">
export default {
  name: "index",
};
</script>

<script setup lang="ts">
// Сетевые настройки самой панели (порт, web-контекст, HTTPS, пути к
// сертификатам) здесь отсутствуют намеренно: ими владеет install-оркестратор
// через /etc/hy2xs/hy2xs.env и systemd-юнит. Раньше они лежали в SQLite и
// показывались тут в disabled-виде — второй источник истины, из которого
// ничего нельзя было изменить.
//
// Generic import/export конфигурации удалён: он выгружал таблицу `config`
// целиком, вместе с JWT- и peer-ключами.
//
// Поля «Период учёта трафика Hysteria2» здесь тоже больше нет. Ключ
// HYSTERIA2_TRAFFIC_TIME не имел в рантайме ни одного потребителя: интервал
// сбора метрик задан в коде админки, а traffic accounting его не читал.
// Настройка меняла строку в базе и ничего больше — то есть панель обещала
// оператору управление, которого не существовало.
//
// Осталась ровно одна настройка, которой панель действительно владеет.
import { Select } from "@element-plus/icons-vue";
import { listConfigApi, updateConfigsApi } from "@/api/config";
import { ConfigsUpdateDto } from "@/api/config/types";
import { useI18n } from "vue-i18n";

const { t } = useI18n();

const dataFormRef = ref(ElForm);

const resetTrafficCronKey = "RESET_TRAFFIC_CRON";

const cronResetTraffic = [
  { key: t("config.resetTrafficMonth"), value: "@monthly" },
  { key: t("config.resetTrafficWeek"), value: "@weekly" },
];

// Правил формы здесь нет намеренно.
//
// Поле — el-select с allow-create, то есть значение произвольное, и
// единственная осмысленная проверка cron-выражения — разбор его тем же
// парсером, которым пользуется планировщик. Такой парсер живёт на сервере;
// вторая, приблизительная реализация на фронтенде расходилась бы с ним и
// давала бы либо ложные отказы, либо ложные разрешения. Пустое значение
// легально и означает «автоматический сброс выключен».
const dataFormRules = {};

const state = reactive({
  dataForm: {
    resetTrafficCron: "",
  },
});

const { dataForm } = toRefs(state);

const submitForm = () => {
  dataFormRef.value.validate((valid: boolean) => {
    if (valid) {
      let configs: ConfigsUpdateDto[] = [
        {
          key: resetTrafficCronKey,
          value: state.dataForm.resetTrafficCron,
        },
      ];

      updateConfigsApi({ configUpdateDtos: configs }).then(() => {
        ElMessage.success(t("common.success"));
      });
    }
  });
};

const setConfig = async () => {
  const { data } = await listConfigApi({
    keys: [resetTrafficCronKey],
  });

  data.forEach((configVo) => {
    if (configVo.key === resetTrafficCronKey) {
      state.dataForm.resetTrafficCron = configVo.value;
    }
  });
};

onMounted(() => {
  setConfig();
});
</script>

<style lang="scss" scoped>
.el-card .el-form {
  max-width: 800px;
  margin: 0 auto;
}
</style>
