<template>
  <div class="app-container">
    <div class="page-toolbar">
      <el-form :inline="true">
        <el-form-item>
          <el-button @click="handleExport">
            <template #icon>
              <i-ep-download />
            </template>
            {{ $t("common.export") }}
          </el-button>
        </el-form-item>
      </el-form>
    </div>

    <el-alert
      :title="$t('hysteria.ownedByOrchestrator')"
      :description="$t('hysteria.ownedByOrchestratorHint')"
      type="info"
      :closable="false"
      show-icon
      style="margin-bottom: 12px"
    />

    <el-card shadow="never">
      <el-form inline>
        <el-form-item>
          <el-tag style="height: 32px" class="hysteria-version-tag">
            {{ $t("hysteria.hysteria2Version") }}:
            {{ monitor.version || "-" }}
          </el-tag>
        </el-form-item>
        <el-form-item>
          <el-tag :type="serviceStateTagType" style="height: 32px">
            {{ $t("dashboard.serviceStateLabel") }}:
            {{ $t(`dashboard.serviceState.${monitor.serviceState}`) }}
          </el-tag>
        </el-form-item>
      </el-form>

      <!--
        Расхождение показывается ПЕРВЫМ и отдельно от значений профиля.
        Секция вне профиля означает, что файл правил не оркестратор, и это
        единственный факт, ради которого этот экран вообще открывают в аварии.
      -->
      <el-alert
        v-if="profile.drift.length"
        :title="$t('hysteria.driftTitle')"
        type="warning"
        :closable="false"
        show-icon
        class="drift-alert"
      >
        <div>{{ $t("hysteria.driftHint") }}</div>
        <div class="drift-sections">
          <el-tag
            v-for="section in profile.drift"
            :key="section"
            size="small"
            type="warning"
            class="drift-tag"
            >{{ section }}</el-tag
          >
        </div>
      </el-alert>

      <el-skeleton v-if="loading" :rows="8" animated />
      <template v-else>
        <section class="profile-section">
          <h3>{{ $t("hysteria.listen") }}</h3>
          <el-descriptions :column="1" border size="small">
            <el-descriptions-item label="listen">
              <span :class="valueClass(profile.listen)">{{
                text(profile.listen)
              }}</span>
            </el-descriptions-item>
          </el-descriptions>
        </section>

        <section class="profile-section">
          <h3>{{ $t("hysteria.auth") }}</h3>
          <el-empty
            v-if="!profile.auth"
            :description="$t('hysteria.sectionMissing')"
            :image-size="60"
          />
          <el-descriptions v-else :column="1" border size="small">
            <el-descriptions-item label="auth.type">
              {{ text(profile.auth.type) }}
            </el-descriptions-item>
            <el-descriptions-item label="auth.http.url">
              {{ text(profile.auth.url) }}
            </el-descriptions-item>
            <el-descriptions-item label="auth.http.insecure">
              {{ text(profile.auth.insecure) }}
            </el-descriptions-item>
          </el-descriptions>
        </section>

        <section class="profile-section">
          <h3>{{ $t("hysteria.tls") }}</h3>
          <el-empty
            v-if="!profile.tls && !profile.acme"
            :description="$t('hysteria.tlsMissing')"
            :image-size="60"
          />
          <template v-else>
            <el-descriptions
              v-if="profile.acme"
              :column="1"
              border
              size="small"
              class="mb-2"
            >
              <el-descriptions-item label="acme.domains">
                {{ list(profile.acme.domains) }}
              </el-descriptions-item>
              <el-descriptions-item label="acme.email">
                {{ text(profile.acme.email) }}
              </el-descriptions-item>
              <el-descriptions-item label="acme.ca">
                {{ text(profile.acme.ca) }}
              </el-descriptions-item>
              <el-descriptions-item label="acme.type">
                {{ text(profile.acme.type) }}
              </el-descriptions-item>
              <el-descriptions-item label="acme.listenHost">
                {{ text(profile.acme.listenHost) }}
              </el-descriptions-item>
              <el-descriptions-item label="acme.dir">
                {{ text(profile.acme.dir) }}
              </el-descriptions-item>
              <el-descriptions-item
                v-if="profile.acme.dnsProvider"
                label="acme.dns.name"
              >
                {{ text(profile.acme.dnsProvider) }}
              </el-descriptions-item>
              <!--
                Имена параметров DNS-провайдера диагностичны, значения — нет:
                это ключ от DNS-зоны, и read-only экрану он не нужен.
              -->
              <el-descriptions-item
                v-if="profile.acme.dnsConfigKeys.length"
                label="acme.dns.config"
              >
                {{ list(profile.acme.dnsConfigKeys) }}
                <span class="value-hint">{{
                  $t("hysteria.valuesHidden")
                }}</span>
              </el-descriptions-item>
            </el-descriptions>
            <el-descriptions v-if="profile.tls" :column="1" border size="small">
              <el-descriptions-item label="tls.cert">
                {{ text(profile.tls.cert) }}
              </el-descriptions-item>
              <el-descriptions-item label="tls.key">
                {{ text(profile.tls.key) }}
              </el-descriptions-item>
              <el-descriptions-item label="tls.sniGuard">
                {{ text(profile.tls.sniGuard) }}
              </el-descriptions-item>
              <el-descriptions-item label="tls.clientCA">
                {{ text(profile.tls.clientCA) }}
              </el-descriptions-item>
            </el-descriptions>
          </template>
        </section>

        <section class="profile-section">
          <h3>{{ $t("hysteria.obfs") }}</h3>
          <el-empty
            v-if="!profile.obfs"
            :description="$t('hysteria.sectionMissing')"
            :image-size="60"
          />
          <el-descriptions v-else :column="1" border size="small">
            <el-descriptions-item label="obfs.type">
              {{ text(profile.obfs.type) }}
            </el-descriptions-item>
            <el-descriptions-item label="obfs.password">
              <el-tag
                size="small"
                :type="profile.obfs.passwordSet ? 'success' : 'danger'"
              >
                {{
                  profile.obfs.passwordSet
                    ? $t("hysteria.secretSet")
                    : $t("hysteria.secretMissing")
                }}
              </el-tag>
              <span class="value-hint">{{ $t("hysteria.obfsPasswordHint") }}</span>
            </el-descriptions-item>
            <el-descriptions-item
              v-if="profile.obfs.minPacketSize !== null"
              label="obfs.gecko.minPacketSize"
            >
              {{ text(profile.obfs.minPacketSize) }}
            </el-descriptions-item>
            <el-descriptions-item
              v-if="profile.obfs.maxPacketSize !== null"
              label="obfs.gecko.maxPacketSize"
            >
              {{ text(profile.obfs.maxPacketSize) }}
            </el-descriptions-item>
          </el-descriptions>
        </section>

        <section class="profile-section">
          <h3>{{ $t("hysteria.bandwidth") }}</h3>
          <el-descriptions :column="1" border size="small">
            <template v-if="profile.bandwidth">
              <el-descriptions-item label="bandwidth.up">
                {{ text(profile.bandwidth.up) }}
              </el-descriptions-item>
              <el-descriptions-item label="bandwidth.down">
                {{ text(profile.bandwidth.down) }}
              </el-descriptions-item>
              <el-descriptions-item label="bandwidth.disableLossCompensation">
                {{ text(profile.bandwidth.disableLossCompensation) }}
              </el-descriptions-item>
            </template>
            <!--
              ignoreClientBandwidth — самостоятельная опция верхнего уровня, а
              не поле bandwidth. Пока она рисовалась внутри секции, конфиг с
              `ignoreClientBandwidth: true` и без блока `bandwidth` влиял на
              сервер, оставаясь невидимым в панели.
            -->
            <el-descriptions-item label="ignoreClientBandwidth">
              <span :class="valueClass(profile.ignoreClientBandwidth)">{{
                text(profile.ignoreClientBandwidth)
              }}</span>
            </el-descriptions-item>
          </el-descriptions>
        </section>

        <section class="profile-section">
          <h3>{{ $t("hysteria.congestion") }}</h3>
          <el-empty
            v-if="!profile.congestion"
            :description="$t('hysteria.sectionMissing')"
            :image-size="60"
          />
          <el-descriptions v-else :column="1" border size="small">
            <el-descriptions-item label="congestion.type">
              {{ text(profile.congestion.type) }}
            </el-descriptions-item>
            <el-descriptions-item label="congestion.bbrProfile">
              {{ text(profile.congestion.bbrProfile) }}
            </el-descriptions-item>
          </el-descriptions>
        </section>

        <section class="profile-section">
          <h3>{{ $t("hysteria.quic") }}</h3>
          <el-empty
            v-if="!profile.quic"
            :description="$t('hysteria.sectionMissing')"
            :image-size="60"
          />
          <el-descriptions v-else :column="2" border size="small">
            <el-descriptions-item label="initStreamReceiveWindow">
              {{ text(profile.quic.initStreamReceiveWindow) }}
            </el-descriptions-item>
            <el-descriptions-item label="maxStreamReceiveWindow">
              {{ text(profile.quic.maxStreamReceiveWindow) }}
            </el-descriptions-item>
            <el-descriptions-item label="initConnReceiveWindow">
              {{ text(profile.quic.initConnReceiveWindow) }}
            </el-descriptions-item>
            <el-descriptions-item label="maxConnReceiveWindow">
              {{ text(profile.quic.maxConnReceiveWindow) }}
            </el-descriptions-item>
            <el-descriptions-item label="maxIdleTimeout">
              {{ text(profile.quic.maxIdleTimeout) }}
            </el-descriptions-item>
            <el-descriptions-item label="maxIncomingStreams">
              {{ text(profile.quic.maxIncomingStreams) }}
            </el-descriptions-item>
            <el-descriptions-item label="disablePathMTUDiscovery">
              {{ text(profile.quic.disablePathMTUDiscovery) }}
            </el-descriptions-item>
            <el-descriptions-item label="disableStatelessReset">
              {{ text(profile.quic.disableStatelessReset) }}
            </el-descriptions-item>
          </el-descriptions>
        </section>

        <section class="profile-section">
          <h3>{{ $t("hysteria.trafficStats") }}</h3>
          <!--
            Отсутствие секции — рабочее состояние upstream (Traffic Stats API
            просто не запускается), но для HY2XS это отказ всего контура:
            лимит устройств, учёт трафика и принудительное отключение работают
            только через неё. Раньше на этом месте показывался выдуманный
            `:9999`, то есть экран скрывал ровно ту причину, которую искали.
          -->
          <el-alert
            v-if="!profile.trafficStats"
            :title="$t('hysteria.trafficStatsMissing')"
            :description="$t('hysteria.trafficStatsMissingHint')"
            type="error"
            :closable="false"
            show-icon
          />
          <el-descriptions v-else :column="1" border size="small">
            <el-descriptions-item label="trafficStats.listen">
              <span :class="valueClass(profile.trafficStats.listen)">{{
                text(profile.trafficStats.listen)
              }}</span>
              <!--
                Недостижимость и «шире, чем нужно» — разные новости: первая
                означает, что доступ пиров уже не работает, вторая — что
                внутренний API опубликован лишний раз.
              -->
              <span
                v-if="trafficStatsListenState === 'unreachable'"
                class="value-error"
                >{{ $t("hysteria.trafficStatsUnreachable") }}</span
              >
              <span
                v-else-if="trafficStatsListenState === 'wildcard'"
                class="value-warning"
                >{{ $t("hysteria.trafficStatsWildcard") }}</span
              >
            </el-descriptions-item>
            <el-descriptions-item label="trafficStats.secret">
              <el-tag
                size="small"
                :type="profile.trafficStats.secretSet ? 'success' : 'danger'"
              >
                {{
                  profile.trafficStats.secretSet
                    ? $t("hysteria.secretSet")
                    : $t("hysteria.secretMissing")
                }}
              </el-tag>
            </el-descriptions-item>
          </el-descriptions>
        </section>
      </template>
    </el-card>
  </div>
</template>

<script lang="ts">
export default {
  name: "index",
};
</script>

<script setup lang="ts">
/**
 * Просмотр конфигурации Hysteria в терминах production-профиля HY2XS.
 *
 * Что было. Страница строилась как форма со всеми секциями upstream
 * (resolver, sniff, acl, outbounds, masquerade) и была навсегда `:disabled`.
 * Значения складывались merge'ем ответа сервера поверх полного объекта
 * дефолтов, поэтому экран показывал не файл, а файл, дополненный выдумкой:
 *
 *   реальный конфиг:  секции trafficStats нет
 *   backend админки:  Traffic API не работает
 *   этот экран:       trafficStats.listen = :9999
 *
 * Конфигом владеет оркестратор, панель его не пишет, и достраивать здесь
 * универсальный редактор Hysteria незачем. Полезен ровно один ответ: что
 * записано в профиле и что записано СВЕРХ него. Полный документ по-прежнему
 * выгружается санитизированным экспортом кнопкой выше.
 */
import { exportHysteria2ConfigApi, getHysteria2ConfigApi } from "@/api/config";
import type { Hysteria2ProfileVo } from "@/api/config/types";
import { useI18n } from "vue-i18n";
import { saveResponseAsFile } from "@/utils/download";
import { dashboardSummaryApi } from "@/api/dashboard";

const { t } = useI18n();

/** Пустой профиль до первого ответа: ничего не известно и ничего не выдумано. */
const emptyProfile = (): Hysteria2ProfileVo => ({
  listen: null,
  auth: null,
  tls: null,
  acme: null,
  obfs: null,
  bandwidth: null,
  ignoreClientBandwidth: null,
  congestion: null,
  quic: null,
  trafficStats: null,
  drift: [],
});

const profile = ref<Hysteria2ProfileVo>(emptyProfile());
const loading = ref(true);
const monitor = reactive({
  version: "",
  serviceState: "unknown" as "active" | "inactive" | "unknown",
});

const serviceStateTagType = computed(() => {
  switch (monitor.serviceState) {
    case "active":
      return "success";
    case "inactive":
      return "danger";
    default:
      return "warning";
  }
});

/**
 * Отображение значения.
 *
 * `null` — это «в файле не задано», и подменять его дефолтом нельзя: ровно
 * этой подменой прежний экран и скрывал расхождения. `false` и `0` при этом
 * остаются значениями.
 */
function text(value: string | number | boolean | null): string {
  if (value === null || value === undefined || value === "") {
    return t("hysteria.notSet");
  }
  if (typeof value === "boolean") {
    return value ? t("common.yes") : t("common.no");
  }
  return String(value);
}

function valueClass(value: string | number | boolean | null): string {
  return value === null || value === undefined ? "value-missing" : "";
}

function list(values: string[]): string {
  return values.length ? values.join(", ") : t("hysteria.notSet");
}

/**
 * Состояние адреса Traffic Stats API.
 *
 * Вопросов здесь ДВА, и смешивать их нельзя.
 *
 * Первый — технический: достанет ли админка до этого адреса. Она обращается к
 * API только по loopback, поэтому LAN- или публичный адрес означает, что
 * Hysteria и панель говорят мимо друг друга, и лимит устройств, учёт трафика и
 * принудительное отключение перестают работать разом.
 *
 * Второй — профильный: тот ли это адрес, который создаёт оркестратор. У
 * production-профиля он ровно один — `127.0.0.1`.
 *
 * Прежняя версия отвечала на первый вопрос и молчала по второму: `0.0.0.0`
 * считался нормой, потому что через него админка достучится. Но wildcard — не
 * loopback: внутренний control plane при нём опубликован на всех интерфейсах, и
 * при `HY2XS_FIREWALL_MODE=external|off` его не прикрывает ничто. Оркестратор
 * такой конфиг не создаёт, значит он появился правкой руками — и диагностический
 * экран обязан это назвать.
 *
 * Пустой хост (`:36712`) относится сюда же: в Go это тот же wildcard, а не
 * loopback.
 *
 * Прочие адреса loopback — `127.0.0.5` и подобные — это НЕ «слегка не тот
 * адрес», а недостижимость: слушатель на конкретном адресе принимает
 * соединения только на него, поэтому `bind 127.0.0.5` + `dial 127.0.0.1` даёт
 * connection refused. Панель обязана называть это ошибкой, а не
 * предупреждением: control plane при таком адресе уже не работает.
 */
type TrafficStatsListenState = "canonical" | "wildcard" | "unreachable";

const trafficStatsListenState = computed<TrafficStatsListenState>(() => {
  const listen = profile.value.trafficStats?.listen;
  if (!listen) {
    // Секции нет вовсе — об этом сказано отдельной плашкой выше, и второе
    // сообщение о том же было бы шумом.
    return "canonical";
  }

  const separator = listen.lastIndexOf(":");
  const host = separator < 0 ? listen : listen.slice(0, separator);

  if (host === "127.0.0.1") {
    return "canonical";
  }
  if (host === "" || host === "0.0.0.0") {
    return "wildcard";
  }
  return "unreachable";
});

const handleExport = async () => {
  try {
    const response = await exportHysteria2ConfigApi();
    saveResponseAsFile(response, "hysteria-config.yaml");
    ElMessage.success(t("common.downloadSuccess"));
  } catch {
    // Выгрузка приходит бинарным потоком и не проходит через общий разбор
    // конверта: у Blob нет полей code и errors.
    ElMessage.error(t("common.systemError"));
  }
};

const loadProfile = async () => {
  loading.value = true;
  try {
    const { data } = await getHysteria2ConfigApi();
    profile.value = data ?? emptyProfile();
  } finally {
    loading.value = false;
  }
};

const loadMonitor = async () => {
  const { data } = await dashboardSummaryApi();
  monitor.version = data.hysteria.version;
  monitor.serviceState = data.hysteria.serviceState;
};

onMounted(() => {
  loadProfile();
  loadMonitor();
});
</script>

<style lang="scss" scoped>
.el-card .el-form {
  max-width: 1000px;
  margin: 0 auto;
}

.hysteria-version-tag {
  max-width: 320px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.drift-alert {
  margin-bottom: 16px;
}

.drift-sections {
  margin-top: 6px;
}

.drift-tag {
  margin-right: 6px;
}

.profile-section {
  margin-bottom: 20px;

  h3 {
    margin: 0 0 8px;
    font-size: 15px;
    font-weight: 600;
  }
}

.value-missing {
  color: var(--el-text-color-placeholder);
}

.value-hint {
  margin-left: 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.value-error {
  margin-left: 8px;
  font-size: 12px;
  color: var(--el-color-danger);
}

.value-warning {
  margin-left: 8px;
  font-size: 12px;
  color: var(--el-color-warning);
}
</style>
