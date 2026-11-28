export interface SecurityRiskVo {
  key: string;
  severity: "info" | "warning" | "critical";
  actionRoute?: string;
  dismissible: boolean;
}

export interface DashboardSummaryVo {
  collectedAt: number;
  system: {
    cpuPercent: number;
    memUsedBytes: number;
    memTotalBytes: number;
    memPercent: number;
    diskUsedBytes: number;
    diskTotalBytes: number;
    diskPercent: number;
  };
  hysteria: {
    version: string;
    /**
     * Состояние службы по systemd.
     *
     * `unknown` — это НЕ «остановлена»: `systemctl is-active` может не
     * ответить вовсе, и тогда о службе не известно ничего. Пока состояние было
     * булевым, второе выдавалось за первое, и оператор шёл перезапускать
     * работающий туннель.
     */
    serviceState: "active" | "inactive" | "unknown";
    /** Ровно `serviceState === "active"`. */
    running: boolean;
    /**
     * Ответил ли Traffic Stats API на фактическое обращение.
     *
     * Независим от `serviceState`: раньше выводился из него и мог утверждать
     * «API доступен» при «служба остановлена», ни разу не сходив в API.
     */
    apiReachable: boolean;
    lastApiError?: string;
  };
  peers: {
    total: number;
    enabled: number;
    disabled: number;
    expired: number;
    onlinePeers: number;
    onlineDevices: number;
  };
  traffic: {
    downloadBytes: number;
    uploadBytes: number;
    totalBytes: number;
    todayDownloadBytes: number;
    todayUploadBytes: number;
    sinceResetDownloadBytes: number;
    sinceResetUploadBytes: number;
  };
  health: {
    collector: {
      status: "ok" | "stale" | "error";
      messageKey?: string;
      lastSuccessAt?: number;
    };
    hysteria: {
      status: "ok" | "stale" | "error";
      messageKey?: string;
      lastSuccessAt?: number;
    };
  };
  securityRisks: SecurityRiskVo[];
}

export interface DashboardTimeseriesVo {
  range: string;
  traffic: Array<{ ts: number; download?: number; upload?: number }>;
  system: Array<{ ts: number; cpu?: number; mem?: number }>;
  collectedAt: number;
}

export interface DashboardTopPeerVo {
  peerId: number;
  name: string;
  remark: string;
  download: number;
  upload: number;
  total: number;
}
