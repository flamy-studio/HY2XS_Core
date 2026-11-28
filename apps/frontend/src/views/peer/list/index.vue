<template>
  <div class="app-container">
    <el-form :model="queryParams" :inline="true" class="mb-3">
      <el-form-item :label="$t('peer.name')">
        <el-input v-model="queryParams.name" clearable style="width: 220px" />
      </el-form-item>
      <el-form-item :label="$t('peer.remark')">
        <el-input v-model="queryParams.remark" clearable style="width: 220px" />
      </el-form-item>
      <el-form-item>
        <el-button type="primary" @click="handleQuery">{{
          $t("common.search")
        }}</el-button>
      </el-form-item>
    </el-form>

    <el-card shadow="never">
      <div class="mb-3">
        <el-button type="primary" @click="handleAdd">{{
          $t("common.add")
        }}</el-button>
        <el-upload
          v-model:file-list="importFileList"
          :http-request="handleImport"
          :show-file-list="false"
          accept=".json"
          :limit="1"
          :before-upload="beforeImport"
          class="inline-block ml-2"
        >
          <el-button>{{ $t("common.import") }}</el-button>
        </el-upload>
        <!--
          Ширина всплывающей подсказки ограничена штатным popper-style, а не
          глобальным CSS. Без ограничения popper берёт естественную ширину
          содержимого, и длинная подсказка растягивалась почти на весь экран
          одной строкой.
        -->
        <el-tooltip
          :content="$t('peer.exportSettingsHint')"
          placement="bottom"
          :popper-style="TOOLTIP_POPPER_STYLE"
        >
          <el-button class="ml-2" @click="handleExport">{{
            $t("peer.exportSettings")
          }}</el-button>
        </el-tooltip>
        <el-button
          class="ml-2"
          type="warning"
          plain
          @click="handleExportBackup"
        >
          {{ $t("peer.exportBackup") }}
        </el-button>
      </div>
      <!--
        Недоступность Traffic Stats API называется прямо, а не изображается
        строками «офлайн». Это разные ответы: первый указывает на control
        plane, второй отправляет оператора искать проблему у пользователей.
      -->
      <el-alert
        v-if="onlineUnknown"
        :title="$t('peer.onlineUnavailable')"
        :description="$t('peer.onlineUnavailableHint')"
        type="warning"
        :closable="false"
        show-icon
        class="mb-3"
      />
      <el-table v-loading="loading" :data="records">
        <el-table-column :label="$t('peer.name')" min-width="220">
          <template #default="scope">
            <div class="peer-title">{{ scope.row.name }}</div>
            <div class="peer-sub">{{ scope.row.remark || "-" }}</div>
          </template>
        </el-table-column>
        <el-table-column :label="$t('peer.status')" min-width="180">
          <template #default="scope">
            <el-tag
              size="small"
              :type="scope.row.disabled === 1 ? 'danger' : 'success'"
              >{{
                scope.row.disabled === 1
                  ? $t("common.disable")
                  : $t("common.enable")
              }}</el-tag
            >
            <el-tag
              v-if="onlineUnknown"
              size="small"
              class="ml-1"
              type="warning"
              >{{ $t("peer.onlineUnknown") }}</el-tag
            >
            <el-tag
              v-else
              size="small"
              class="ml-1"
              :type="scope.row.online ? 'success' : 'info'"
              >{{
                scope.row.online ? $t("peer.online") : $t("peer.offline")
              }}</el-tag
            >
          </template>
        </el-table-column>
        <el-table-column :label="$t('peer.traffic')" min-width="260">
          <template #default="scope">
            <div>
              {{ formatBytes(scope.row.downloadBytes + scope.row.uploadBytes) }}
              / {{ quotaText(scope.row.quotaBytes) }}
            </div>
            <el-progress
              :percentage="trafficPercent(peerRow(scope.row))"
              :status="
                scope.row.quotaBytes < 0
                  ? undefined
                  : trafficPercent(peerRow(scope.row)) >= 90
                    ? 'exception'
                    : undefined
              "
              :show-text="false"
            />
          </template>
        </el-table-column>
        <el-table-column :label="$t('peer.devices')" min-width="120">
          <!--
            Число подключённых устройств известно только из Traffic Stats API.
            Пока он молчит, «0» было бы утверждением, а не данными.
          -->
          <template #default="scope"
            >{{ onlineUnknown ? "?" : scope.row.onlineDevices }} /
            {{ scope.row.maxDevices }}</template
          >
        </el-table-column>
        <el-table-column :label="$t('peer.expireTime')" min-width="170">
          <template #default="scope">{{
            scope.row.expiresAt === 0
              ? $t("peer.unlimited")
              : timestampToDateTime(scope.row.expiresAt)
          }}</template>
        </el-table-column>
        <el-table-column :label="$t('peer.lastConnectionAt')" min-width="170">
          <template #default="scope">{{
            scope.row.lastConnectionAt
              ? timestampToDateTime(scope.row.lastConnectionAt)
              : "-"
          }}</template>
        </el-table-column>
        <el-table-column
          :label="$t('common.operate')"
          width="230"
          fixed="right"
          align="right"
          header-align="right"
        >
          <template #default="scope">
            <div class="peer-actions">
              <el-button
                link
                type="primary"
                @click="openOverview(peerRow(scope.row))"
                >{{ $t("peer.overview") }}</el-button
              >
              <el-button
                link
                type="primary"
                @click="copyUri(peerRow(scope.row))"
                >{{ $t("peer.copyUri") }}</el-button
              >
              <!--
                Действия объявлены через command, а не обработчиками click на
                каждом пункте. Это штатный API el-dropdown для меню действий:
                команда приходит в одно место, и добавить пункт, забыв его
                подключить, здесь уже нельзя.
              -->
              <el-dropdown
                trigger="click"
                placement="bottom-end"
                @command="
                  (command: PeerCommand) =>
                    runCommand(command, peerRow(scope.row))
                "
              >
                <el-button text circle class="peer-more-btn" @click.stop>
                  <i-ep-more-filled />
                </el-button>
                <template #dropdown>
                  <el-dropdown-menu>
                    <el-dropdown-item command="qr">{{
                      $t("peer.clientQr")
                    }}</el-dropdown-item>
                    <el-dropdown-item command="edit">{{
                      $t("common.edit")
                    }}</el-dropdown-item>
                    <!--
                      Быстрое включение/отключение. Пункта здесь не было вовсе:
                      сменить состояние можно было только через форму
                      изменения, хотя это самое частое действие оператора.
                    -->
                    <el-dropdown-item command="toggle-disabled">{{
                      scope.row.disabled === 1
                        ? $t("peer.enablePeer")
                        : $t("peer.disablePeer")
                    }}</el-dropdown-item>
                    <el-dropdown-item command="reset-traffic">{{
                      $t("common.resetTraffic")
                    }}</el-dropdown-item>
                    <el-dropdown-item divided command="kick">{{
                      $t("peer.kick")
                    }}</el-dropdown-item>
                    <el-dropdown-item command="release-kick">{{
                      $t("peer.releaseKick")
                    }}</el-dropdown-item>
                    <el-dropdown-item divided command="delete">{{
                      $t("common.delete")
                    }}</el-dropdown-item>
                  </el-dropdown-menu>
                </template>
              </el-dropdown>
            </div>
          </template>
        </el-table-column>
      </el-table>
      <pagination
        v-if="total > 0"
        :total="total"
        v-model:page="queryParams.pageNum"
        v-model:limit="queryParams.pageSize"
        @pagination="handleQuery"
      />
    </el-card>

    <el-dialog v-model="dialog.visible" :title="dialog.title" width="620px">
      <el-form
        ref="formRef"
        :model="dataForm"
        :rules="rules"
        label-width="140px"
      >
        <el-form-item
          :label="$t('peer.name')"
          prop="name"
          :error="serverErrors.name"
        >
          <el-input
            v-model="dataForm.name"
            :placeholder="$t('peer.form.namePlaceholder')"
          />
          <div class="form-hint">
            {{
              $t("peer.form.nameHint", {
                min: PEER_NAME_MIN_LENGTH,
                max: PEER_NAME_MAX_LENGTH,
                punctuation: PEER_NAME_PUNCTUATION,
              })
            }}
          </div>
        </el-form-item>
        <el-form-item :label="$t('peer.remark')" :error="serverErrors.remark">
          <el-input
            v-model="dataForm.remark"
            :placeholder="$t('peer.form.remarkPlaceholder')"
          />
          <div class="form-hint">{{ $t("peer.form.remarkHint") }}</div>
        </el-form-item>
        <el-form-item
          :label="$t('peer.secret')"
          prop="secret"
          :error="serverErrors.secret"
        >
          <el-input
            v-model="dataForm.secret"
            show-password
            :placeholder="$t('peer.form.secretPlaceholder')"
          />
          <div class="form-hint">{{ $t("peer.form.secretHint") }}</div>
        </el-form-item>
        <el-form-item
          :label="$t('peer.quota')"
          :error="serverErrors.quotaBytes"
        >
          <el-input-number v-model="dataForm.quotaBytes" :min="-1" />
          <div class="form-hint">{{ $t("peer.form.quotaHint") }}</div>
        </el-form-item>
        <el-form-item
          :label="$t('peer.expireTime')"
          :error="serverErrors.expiresAt"
          ><el-date-picker
            v-model="dataForm.expiresAt"
            type="datetime"
            value-format="x"
        /></el-form-item>
        <el-form-item
          :label="$t('peer.maxDevices')"
          :error="serverErrors.maxDevices"
          ><el-input-number v-model="dataForm.maxDevices" :min="1"
        /></el-form-item>
        <el-form-item
          :label="$t('peer.disabled')"
          :error="serverErrors.disabled"
          ><el-switch v-model="disabledBool"
        /></el-form-item>
      </el-form>
      <template #footer>
        <el-button type="primary" @click="submitForm">{{
          $t("common.confirm")
        }}</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="qrDialog" :title="$t('peer.clientQr')" width="420px">
      <div class="qr-dialog-body">
        <qrcode-vue :value="qrUrl" :size="260" level="M" render-as="svg" />
      </div>
    </el-dialog>

    <el-drawer
      v-model="overview.visible"
      :title="$t('peer.overview')"
      size="45%"
    >
      <div v-if="overview.data">
        <p>
          <b>{{ $t("peer.authId") }}:</b> {{ overview.data.authId }}
        </p>
        <p>
          <b>{{ $t("peer.name") }}:</b> {{ overview.data.name }}
        </p>
        <p>
          <b>{{ $t("peer.remark") }}:</b> {{ overview.data.remark || "-" }}
        </p>
        <p>
          <b>{{ $t("peer.createdAt") }}:</b>
          {{ overview.data.createTime || "-" }}
        </p>
        <p>
          <b>{{ $t("peer.status") }}:</b>
          {{
            overview.data.disabled === 1
              ? $t("common.disable")
              : $t("common.enable")
          }}
        </p>
        <p>
          <b>{{ $t("peer.bannedUntil") }}:</b>
          {{
            overview.data.bannedUntil > Date.now()
              ? timestampToDateTime(overview.data.bannedUntil)
              : "-"
          }}
        </p>
        <p>
          <b>{{ $t("peer.totalTraffic") }}:</b>
          {{
            formatBytes(
              (overview.data.downloadBytes || 0) +
                (overview.data.uploadBytes || 0)
            )
          }}
        </p>
        <p>
          <b>{{ $t("peer.quota") }}:</b>
          {{ quotaText(overview.data.quotaBytes) }}
        </p>
        <p>
          <b>{{ $t("peer.download") }}:</b>
          {{ formatBytes(overview.data.downloadBytes) }}
        </p>
        <p>
          <b>{{ $t("peer.upload") }}:</b>
          {{ formatBytes(overview.data.uploadBytes) }}
        </p>
        <p>
          <b>{{ $t("peer.devices") }}:</b>
          {{ onlineUnknown ? "?" : overview.data.onlineDevices }} /
          {{ overview.data.maxDevices }}
        </p>
        <p>
          <b>{{ $t("peer.expireTime") }}:</b>
          {{
            overview.data.expiresAt === 0
              ? $t("peer.unlimited")
              : timestampToDateTime(overview.data.expiresAt)
          }}
        </p>
        <p>
          <b>{{ $t("peer.lastConnectionAt") }}:</b>
          {{
            overview.data.lastConnectionAt
              ? timestampToDateTime(overview.data.lastConnectionAt)
              : "-"
          }}
        </p>
        <div class="mt-2">
          <p>
            <b>{{ $t("peer.clientUri") }}:</b>
          </p>
          <el-input :model-value="overviewClientUrl" readonly />
        </div>
        <div class="mt-2">
          <el-button type="primary" @click="copyUri(overview.data)">{{
            $t("peer.copyUri")
          }}</el-button>
          <el-button @click="loadOverviewQr(overview.data)">{{
            $t("peer.clientQr")
          }}</el-button>
        </div>
        <div class="mt-2" v-if="overviewQrUrl">
          <div class="qr-dialog-body">
            <qrcode-vue
              :value="overviewQrUrl"
              :size="220"
              level="M"
              render-as="svg"
            />
          </div>
        </div>
      </div>
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from "vue";
import QrcodeVue from "qrcode.vue";
import { useI18n } from "vue-i18n";
import copy from "copy-to-clipboard";
import { ElMessage, ElMessageBox } from "element-plus";
import { formatBytes } from "@/utils/byte";
import { getMonthLater, timestampToDateTime } from "@/utils/time";
import {
  deletePeerApi,
  getPeerApi,
  getPeerClientConfigApi,
  importPeerApi,
  kickPeerApi,
  pagePeerApi,
  releaseKickPeerApi,
  resetPeerTrafficApi,
  savePeerApi,
  updatePeerApi,
  exportPeerApi,
} from "@/api/peer";
import {
  PeerOnlineState,
  PeerPageDto,
  PeerSaveDto,
  PeerUpdateDto,
  PeerVo,
} from "@/api/peer/types";
import { UploadFile, UploadRawFile, UploadRequestOptions } from "element-plus";
import { ERR_CODE, isApiError } from "@/utils/api-error";
import { describeApiError, fieldErrorMap } from "@/utils/api-message";
import { saveResponseAsFile } from "@/utils/download";
import {
  PEER_NAME_CHARSET,
  PEER_NAME_MAX_LENGTH,
  PEER_NAME_MIN_LENGTH,
  PEER_NAME_PATTERN,
  PEER_NAME_PUNCTUATION,
} from "@/constants/peer";

/**
 * Ограничение ширины всплывающих подсказок.
 *
 * Объявлено значением, а не литералом в шаблоне: подсказок в панели больше
 * одной, и «широкая» подсказка — это свойство панели, а не отдельной кнопки.
 */
const TOOLTIP_POPPER_STYLE = {
  maxWidth: "360px",
  whiteSpace: "normal",
  lineHeight: "1.5",
} as const;

/** Срок временной блокировки по умолчанию — один час. */
const KICK_DURATION_MS = 60 * 60 * 1000;

/** Действия меню строки пира. */
type PeerCommand =
  | "qr"
  | "edit"
  | "toggle-disabled"
  | "reset-traffic"
  | "kick"
  | "release-kick"
  | "delete";

/**
 * Единственный переход от строки слота таблицы к модели пира.
 *
 * `el-table-column` — отдельный компонент, и тип строки из `:data` родительской
 * таблицы в его слот не попадает: scope всегда типизирован как
 * `{ row: DefaultRow, ... }`, где `DefaultRow = Record<PropertyKey, any>`.
 * Обобщённость `el-table` здесь не помогает, а аннотировать слот нельзя —
 * `DefaultRow` не сужается до `PeerVo` контравариантно.
 *
 * Поэтому переход нужен, и вопрос только в том, где он стоит. Здесь он ровно
 * один, назван и объяснён; альтернативой были семь `as any` прямо в шаблоне,
 * каждый из которых отключал бы проверку и всего остального выражения.
 *
 * Утверждение опирается на соседнюю строку шаблона: `:data="records"`, где
 * `records` объявлен как `Ref<PeerVo[]>`. Таблица не получает никаких других
 * данных, поэтому в `row` не может оказаться ничего другого. Смена типа
 * `records` сломает компиляцию здесь же: `PeerVo` объявлен псевдонимом типа и
 * потому совместим с `DefaultRow`, так что это обычное приведение между
 * связанными типами, а не `as unknown as`.
 */
const peerRow = (row: Record<PropertyKey, any>): PeerVo => row as PeerVo;

const { t } = useI18n();
const loading = ref(false);
const total = ref(0);
const records = ref<PeerVo[]>([]);
/**
 * Известна ли картина подключений.
 *
 * До первого ответа считается известной: пустая таблица и без того ничего не
 * утверждает, а предупреждение на пустом экране только сбивало бы.
 */
const onlineState = ref<PeerOnlineState>("ok");
const onlineUnknown = computed(() => onlineState.value === "unavailable");
const qrDialog = ref(false);
const qrUrl = ref("");
const importFileList = ref<UploadFile[]>([]);
const overviewQrUrl = ref("");
const overviewClientUrl = ref("");
const formRef = ref();
const overview = reactive<{ visible: boolean; data: PeerVo | null }>({
  visible: false,
  data: null,
});

const queryParams = reactive<PeerPageDto>({
  pageNum: 1,
  pageSize: 10,
  name: undefined,
  remark: undefined,
  disabled: undefined,
});
const dialog = reactive({ visible: false, title: "", editId: 0 });
const dataForm = reactive<PeerSaveDto & { id?: number }>({
  name: "",
  secret: "",
  quotaBytes: -1,
  expiresAt: getMonthLater(),
  maxDevices: 3,
  disabled: 0,
  remark: "",
});

const disabledBool = computed({
  get: () => dataForm.disabled === 1,
  set: (v: boolean) => (dataForm.disabled = v ? 1 : 0),
});

/**
 * Причины отказа, присланные сервером, — по именам полей формы.
 *
 * Сервер остаётся ЕДИНСТВЕННЫМ авторитетом: правила ниже лишь избавляют
 * оператора от лишнего похода на сервер за очевидной ошибкой, а окончательный
 * ответ всегда даёт он. Поэтому его причины подставляются прямо под поля, а не
 * показываются тостом «Invalid», как было раньше.
 */
const serverErrors = reactive<Record<string, string>>({});

function clearServerErrors() {
  for (const key of Object.keys(serverErrors)) {
    delete serverErrors[key];
  }
}

/**
 * Правка поля снимает серверную причину с НЕГО.
 *
 * Проп `error` у `el-form-item` перекрывает внутреннее состояние проверки:
 * оставленная под полем серверная причина висела бы там, пока оператор
 * исправляет значение, и не исчезала бы даже когда локальные правила уже
 * довольны. Снимается причина только с изменённого поля — остальные отказы
 * той же отправки всё ещё в силе, и убирать их означало бы скрыть работу,
 * которую оператору ещё предстоит сделать.
 */
watch(
  () => ({ ...dataForm }),
  (next, previous) => {
    if (!previous) {
      return;
    }
    for (const key of Object.keys(serverErrors)) {
      if (
        next[key as keyof typeof next] !==
        previous[key as keyof typeof previous]
      ) {
        delete serverErrors[key];
      }
    }
  }
);

const SECRET_MIN_LENGTH = 6;
const SECRET_MAX_LENGTH = 128;

const rules = {
  name: [
    {
      required: true,
      message: t("common.required"),
      trigger: ["change", "blur"],
    },
    {
      pattern: PEER_NAME_PATTERN,
      message: t("error.code.peer_name", {
        field: t("error.field.name"),
        min: PEER_NAME_MIN_LENGTH,
        max: PEER_NAME_MAX_LENGTH,
        charset: PEER_NAME_CHARSET,
      }),
      trigger: ["change", "blur"],
    },
  ],
  secret: [
    {
      // Пустое поле — законный ввод: секрет сгенерирует сервер. Проверяется
      // только НЕПУСТОЕ значение.
      validator: (
        _rule: unknown,
        value: string,
        callback: (error?: Error) => void
      ) => {
        const manual = (value ?? "").trim();
        if (manual === "") {
          callback();
          return;
        }
        if (manual.length < SECRET_MIN_LENGTH) {
          callback(
            new Error(
              t("error.code.min_length", {
                field: t("error.field.secret"),
                min: SECRET_MIN_LENGTH,
              })
            )
          );
          return;
        }
        if (manual.length > SECRET_MAX_LENGTH) {
          callback(
            new Error(
              t("error.code.max_length", {
                field: t("error.field.secret"),
                max: SECRET_MAX_LENGTH,
              })
            )
          );
          return;
        }
        callback();
      },
      trigger: ["change", "blur"],
    },
  ],
};

function quotaText(v: number) {
  return v < 0 ? t("peer.unlimited") : formatBytes(v);
}

function trafficPercent(row: PeerVo) {
  if (row.quotaBytes < 0 || row.quotaBytes === 0) return 0;
  const used = row.downloadBytes + row.uploadBytes;
  return Math.max(0, Math.min(100, Math.round((used / row.quotaBytes) * 100)));
}

function openOverview(row: PeerVo) {
  overview.data = row;
  overview.visible = true;
  overviewQrUrl.value = "";
  overviewClientUrl.value = "";
  void loadOverviewClientConfig(row);
}

async function loadOverviewClientConfig(row: PeerVo) {
  const { data } = await getPeerClientConfigApi(row.id);
  overviewClientUrl.value = data.url;
}

async function loadOverviewQr(row: PeerVo) {
  const { data } = await getPeerClientConfigApi(row.id);
  overviewClientUrl.value = data.url;
  overviewQrUrl.value = data.url;
}

async function handleQuery() {
  loading.value = true;
  try {
    const { data } = await pagePeerApi(queryParams);
    records.value = data.records;
    total.value = data.total;
    // Признак приходит один на страницу: недоступность Traffic Stats API —
    // свойство ответа целиком. При `unavailable` поле `online` в строках не
    // означает ничего, и показывать его как «офлайн» нельзя.
    onlineState.value = data.onlineState;
  } finally {
    loading.value = false;
  }
}

function handleAdd() {
  clearServerErrors();
  Object.assign(dataForm, {
    id: undefined,
    name: "",
    secret: "",
    quotaBytes: -1,
    expiresAt: getMonthLater(),
    maxDevices: 3,
    disabled: 0,
    remark: "",
  });
  dialog.title = t("common.add");
  dialog.editId = 0;
  dialog.visible = true;
}

async function handleUpdate(row: PeerVo) {
  clearServerErrors();
  const { data } = await getPeerApi({ id: row.id });
  Object.assign(dataForm, data, { secret: "" });
  dialog.title = t("common.update");
  dialog.editId = row.id;
  dialog.visible = true;
}

async function submitForm() {
  clearServerErrors();

  if (formRef.value) {
    const ok = await formRef.value.validate().catch(() => false);
    if (!ok) return;
  }
  // Отмена подтверждения — ответ оператора, а не ошибка: форма остаётся
  // открытой с введённым, и в консоль ничего не улетает.
  if (
    dialog.editId > 0 &&
    dataForm.secret &&
    !(await confirmAction(t("peer.secretRotateConfirm")))
  ) {
    return;
  }

  try {
    if (dialog.editId > 0) {
      const payload: PeerUpdateDto = {
        id: dialog.editId,
        name: dataForm.name,
        // Пустой секрет при изменении означает «не менять», и сервер читает
        // его именно так. Отправлять undefined больше не требуется, но и вреда
        // в этом нет: оба состояния для него теперь одинаковы.
        secret: dataForm.secret || undefined,
        quotaBytes: dataForm.quotaBytes,
        expiresAt: dataForm.expiresAt,
        maxDevices: dataForm.maxDevices,
        disabled: dataForm.disabled,
        remark: dataForm.remark,
      };
      await updatePeerApi(payload);
    } else {
      // Секрет отправляется как есть, включая пустую строку: автогенерация —
      // обязанность сервера, а не подстановка значения здесь.
      await savePeerApi(dataForm);
    }
  } catch (error) {
    applyServerErrors(error);
    return;
  }

  dialog.visible = false;
  await handleQuery();
}

/**
 * Раскладывает отказ сервера по полям формы.
 *
 * Если причина не относится ни к одному полю — это отказ уровня операции
 * (например, имя уже занято другим пиром при переименовании), и он
 * показывается тостом. Диалог при этом остаётся открытым: закрывать форму,
 * потерявшую введённое, из-за исправимой ошибки нельзя.
 */
function applyServerErrors(error: unknown) {
  if (!isApiError(error)) {
    // Транспортный отказ уже показан общим перехватчиком.
    return;
  }

  const byField = fieldErrorMap(error);
  Object.assign(serverErrors, byField);

  if (Object.keys(byField).length === 0) {
    ElMessage.error(describeApiError(error));
  }
}

/**
 * Единственная точка входа для действий меню строки.
 *
 * Раньше каждый пункт нёс собственный `@click`. Разница не только
 * стилистическая: el-dropdown объявляет `command` штатным способом описывать
 * меню действий, и при нём невозможно добавить пункт, забыв его подключить.
 */
function runCommand(command: PeerCommand, row: PeerVo) {
  switch (command) {
    case "qr":
      return showQr(row);
    case "edit":
      return handleUpdate(row);
    case "toggle-disabled":
      return handleToggleDisabled(row);
    case "reset-traffic":
      return handleResetTraffic(row);
    case "kick":
      return handleKick(row);
    case "release-kick":
      return handleReleaseKick(row);
    case "delete":
      return handleDelete(row);
  }
}

/**
 * Подтверждение, отмена которого является ОТВЕТОМ, а не ошибкой.
 *
 * ElMessageBox отклоняет промис при нажатии «Отмена». Прежний код писал
 * `await ElMessageBox.confirm(...)` без разбора отказа, поэтому каждая отмена
 * оставляла в консоли необработанное отклонение промиса — в четырёх местах
 * страницы сразу.
 */
async function confirmAction(
  message: string,
  title = t("common.warning"),
  options: Record<string, unknown> = { type: "warning" }
): Promise<boolean> {
  try {
    await ElMessageBox.confirm(message, title, options);
    return true;
  } catch {
    return false;
  }
}

/**
 * Отказ операции над пиром, показанный оператору один раз.
 *
 * Отдельно разбирается ЧАСТИЧНЫЙ результат отзыва доступа: запрет новых
 * подключений в базу записан, а активную сессию завершить не удалось. Это не
 * отказ операции, и показывать его как ошибку означало бы подтолкнуть
 * оператора к неверному выводу «не сработало, состояние прежнее». Список при
 * этом обновляется: строка обязана показать уже применённое состояние.
 */
function reportPeerActionError(error: unknown): void {
  if (!isApiError(error)) {
    // Транспортный отказ уже показан общим перехватчиком.
    return;
  }
  if (error.hasCode(ERR_CODE.peerDisconnectFailed)) {
    ElMessage.warning(describeApiError(error));
    return;
  }
  ElMessage.error(describeApiError(error));
}

async function handleDelete(row: PeerVo) {
  if (
    !(await confirmAction(t("common.deleteConfirm", { username: row.name })))
  ) {
    return;
  }
  try {
    await deletePeerApi({ id: row.id });
    ElMessage.success(t("common.success"));
  } catch (error) {
    reportPeerActionError(error);
  }
  await handleQuery();
}

async function handleResetTraffic(row: PeerVo) {
  if (!(await confirmAction(t("common.resetTrafficConfirm")))) {
    return;
  }
  try {
    await resetPeerTrafficApi({ id: row.id });
    ElMessage.success(t("common.success"));
  } catch (error) {
    reportPeerActionError(error);
  }
  await handleQuery();
}

/**
 * Быстрое включение/отключение пира.
 *
 * Отключение — это ОБЕ половины официального контракта Hysteria: запрет новых
 * подключений в базе и разрыв уже установленной сессии через Traffic Stats
 * `/kick`. Обе выполняет сервер; панели остаётся сообщить о результате, в том
 * числе о частичном, и показать применённое состояние.
 *
 * Подтверждение спрашивается только на отключении: включение доступа обратимо
 * одним движением, отключение обрывает работающее соединение.
 */
async function handleToggleDisabled(row: PeerVo) {
  const disable = row.disabled !== 1;

  if (
    disable &&
    !(await confirmAction(t("peer.disableConfirm", { name: row.name })))
  ) {
    return;
  }

  try {
    await updatePeerApi({ id: row.id, disabled: disable ? 1 : 0 });
    ElMessage.success(
      disable ? t("peer.disableSuccess") : t("peer.enableSuccess")
    );
  } catch (error) {
    reportPeerActionError(error);
  }
  // Список обновляется в любом случае: при частичном результате состояние в
  // базе уже изменилось, и строка обязана это показать.
  await handleQuery();
}

/**
 * Временная блокировка.
 *
 * Срок называется оператору явно. Раньше значение `Date.now() + час` было
 * зашито в обработчик, нигде не показывалось и не подтверждалось: пункт меню
 * «Отключить» молча блокировал пира на час, а сколько именно продлится
 * блокировка, не сообщалось ни до, ни после.
 *
 * Механизм независим от «Отключить пир»: у временной блокировки свой срок,
 * который истекает сам, и снимается она отдельным пунктом.
 */
async function handleKick(row: PeerVo) {
  const bannedUntil = Date.now() + KICK_DURATION_MS;

  if (
    !(await confirmAction(
      t("peer.kickConfirm", {
        name: row.name,
        until: timestampToDateTime(bannedUntil),
      })
    ))
  ) {
    return;
  }

  try {
    await kickPeerApi(row.id, { bannedUntil });
    ElMessage.success(t("peer.kickSuccess"));
  } catch (error) {
    reportPeerActionError(error);
  }
  await handleQuery();
}

async function handleReleaseKick(row: PeerVo) {
  try {
    await releaseKickPeerApi({ id: row.id });
    ElMessage.success(t("peer.releaseSuccess"));
  } catch (error) {
    reportPeerActionError(error);
  }
  await handleQuery();
}

async function copyUri(row: PeerVo) {
  // Копирование без подтверждения выглядит как ничего не сделавшая кнопка:
  // буфер обмена оператору не виден.
  const { data } = await getPeerClientConfigApi(row.id);
  copy(data.url);
  ElMessage.success(t("common.copySuccess"));
}

async function showQr(row: PeerVo) {
  const { data } = await getPeerClientConfigApi(row.id);
  qrUrl.value = data.url;
  qrDialog.value = true;
}

/**
 * Импорт выгрузки пиров.
 *
 * Исход разбирается тем же обработчиком, что и действия строки: импорт умеет
 * завершиться ЧАСТИЧНО — партия применена целиком, но завершить старые сессии
 * обновлённых пиров не удалось.
 *
 * Раньше здесь не было ни try, ни catch: отказ уходил необработанным
 * отклонением промиса, а `handleQuery()` до выполнения не доходил — список
 * оставался с прежними данными, хотя база уже изменилась. Убирается файл из
 * очереди и обновляется список ПРИ ЛЮБОМ исходе по той же причине.
 */
async function handleImport(params: UploadRequestOptions) {
  if (importFileList.value.length <= 0) {
    return;
  }
  const formData = new FormData();
  formData.append("file", params.file);
  try {
    await importPeerApi(formData);
    ElMessage.success(t("common.success"));
  } catch (error) {
    reportPeerActionError(error);
  }
  importFileList.value = [];
  await handleQuery();
}

function beforeImport(file: UploadRawFile) {
  if (!file.name.endsWith(".json")) {
    ElMessage.error(t("common.fileFormatUnsupported"));
    return false;
  }
  if (file.size / 1024 / 1024 > 2) {
    ElMessage.error(t("common.fileTooLarge"));
    return false;
  }
  return true;
}

async function downloadExport(includeSecrets: boolean) {
  try {
    const response = await exportPeerApi(includeSecrets);
    saveResponseAsFile(response, "peers-export.json");
    ElMessage.success(t("common.downloadSuccess"));
  } catch {
    // Выгрузка приходит бинарным потоком, поэтому её отказ не проходит через
    // общий разбор конверта: у Blob нет полей code и errors.
    ElMessage.error(t("common.systemError"));
  }
}

// Обычный экспорт: настройки пиров без секретов.
async function handleExport() {
  await downloadExport(false);
}

// Резервная копия: файл содержит действующие секреты подключения всех пиров.
// Подтверждение здесь обязательно — это единственное место в панели, где
// оператор осознанно выгружает наружу работающие учётные данные доступа.
async function handleExportBackup() {
  const confirmed = await confirmAction(
    t("peer.exportBackupConfirm"),
    t("common.securityRisk"),
    {
      type: "warning",
      confirmButtonText: t("peer.exportBackupConfirmButton"),
      cancelButtonText: t("common.cancel"),
      confirmButtonClass: "el-button--danger",
    }
  );
  if (!confirmed) {
    return;
  }
  await downloadExport(true);
}

onMounted(handleQuery);
</script>

<style scoped>
.peer-title {
  font-weight: 600;
}

.peer-sub {
  font-size: 12px;
  color: #909399;
}

.peer-actions {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: flex-end;
}

.peer-more-btn {
  font-size: 16px;
}

.qr-dialog-body {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px 0 20px;
}

.form-hint {
  width: 100%;
  margin-top: 2px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-text-color-secondary);
}
</style>
