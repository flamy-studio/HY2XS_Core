export type CommonOptions = {
  packageDir: string;
  sourceConfigPath: string;
  runtimeConfigPath: string;
  nonInteractive: boolean;
  skipFirewall: boolean;
  skipServiceStart: boolean;
  skipSmoke: boolean;
};

export type InstallOptions = CommonOptions;

export type ReconfigureOptions = CommonOptions & {
  dryRun: boolean;
  apply: boolean;
  allowPartialState?: boolean;
};

export type FirewallMode = "managed" | "takeover" | "external" | "off";

export type RunMode = "install" | "reconfigure";

export type TlsMode = "acme" | "file" | "self_signed_dev";

export type DnsAaaaPolicy = "strict" | "warn" | "off";

/**
 * Насколько строго проверяется, что публичный endpoint ведёт на этот сервер.
 *
 * strict — расхождение DNS и локальных публичных IPv4 останавливает операцию;
 * warn   — печатается предупреждение (сервер за NAT, floating IP, anycast);
 * off    — проверка соответствия не выполняется вовсе.
 *
 * Существование A-записи проверяется при любом значении: домен без A-записи
 * не работает ни в какой топологии.
 */
export type PublicEndpointPolicy = "strict" | "warn" | "off";

export type HysteriaObfsType = "gecko" | "salamander";

export type RuntimeConfig = {
  configSchemaVersion: number;
  domain: string;
  dnsAaaaPolicy: DnsAaaaPolicy;
  publicEndpointPolicy: PublicEndpointPolicy;
  publicHost: string;
  publicPort: number;
  ipv6Enabled: boolean;
  sshPort: number;
  firewallMode: FirewallMode;
  firewallStagedApply: boolean;
  uiBindHost: string;
  uiPublicAccess: boolean;
  uiPort: number;
  adminUser: string;
  adminInitialPassword: string;
  adminConPass: string;
  forcePasswordChange: boolean;
  allowSelfSignedDev: boolean;
  tlsMode: TlsMode;
  acmeType: "http" | "tls" | "dns";
  acmeEmail: string;
  tlsCertPath: string;
  tlsKeyPath: string;
  hysteriaBindHost: string;
  hysteriaPort: number;
  hysteriaAuthMode: "http";
  hysteriaTrafficStatsHost: string;
  hysteriaTrafficStatsPort: number;
  hysteriaTrafficStatsSecret: string;
  hysteriaObfsType: HysteriaObfsType;
  hysteriaObfsPassword: string;
  hysteriaGeckoMinPacketSize: number;
  hysteriaGeckoMaxPacketSize: number;
  hysteriaBandwidthUp: string;
  hysteriaBandwidthDown: string;
  hysteriaIgnoreClientBandwidth: boolean;
  hysteriaConfigPath: string;
  installDir: string;
  dataDir: string;
  logDir: string;
  bootstrapAdminSecretPath: string;
};

export type RuntimeContext = {
  mode: RunMode;
  options: CommonOptions;
  config: RuntimeConfig;
  packageVersion: string;
  packageBuildId: string;
  installDate: string;
  hysteriaVersion: string;
  /** Как версия Hysteria была выбрана на этапе сборки пакета: latest-stable | pinned | override. */
  hysteriaResolution: string;
};

export type InstallContext = RuntimeContext & {
  mode: "install";
  options: InstallOptions;
  hysteriaTargetVersion: string;
  hysteriaArtifactUrl: string;
  hysteriaArtifactSha256: string;
};

export type ReconfigureContext = RuntimeContext & {
  mode: "reconfigure";
  options: ReconfigureOptions;
};
