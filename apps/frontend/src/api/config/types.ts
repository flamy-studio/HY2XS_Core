// ConfigDto удалён вместе с маршрутом getConfig: чтение произвольного ключа
// таблицы `config` было входом к JWT- и peer-ключам.

export interface ConfigsDto {
  keys: Array<string>;
}

export interface ConfigVo {
  key: string;
  value: string;
}

export interface ConfigsUpdateDto {
  key: string;
  value: string;
}

export interface ConfigUpdateDto {
  configUpdateDtos: Array<ConfigsUpdateDto>;
}

/**
 * Конфигурация Hysteria в терминах production-профиля HY2XS.
 *
 * Что было. Здесь жил `Hysteria2ServerConfig` — полная модель серверного
 * конфига со всеми секциями upstream (resolver, sniff, acl, outbounds,
 * masquerade, mimic, realm, ech), а рядом, в `hysteriaViewModel.ts`, — её
 * копия с обязательными полями и полный объект значений по умолчанию, поверх
 * которого накладывался ответ сервера.
 *
 * Из-за этой конструкции экран отвечал не на тот вопрос. Отсутствующая секция
 * `trafficStats` показывалась как `:9999`, отсутствующий блок ACME — как набор
 * дефолтов UI, `speedTest: false` и `disableUDP: false` считались
 * ненастроенными и прятали свои вкладки. Диагностический экран скрывал ровно
 * тот дрейф, ради которого его открывают.
 *
 * Продуктом является ОДИН профиль: конфиг генерирует оркестратор и сам же
 * проверяет соответствие файла профилю. Поэтому панель показывает значения
 * профиля так, как они записаны, и отдельно перечисляет секции вне профиля.
 * Полный документ по-прежнему доступен санитизированной выгрузкой.
 *
 * `null` означает «в файле этого нет». Это единственный способ отличить
 * отсутствие от значения: `false`, `0` и пустая строка — законные значения.
 */
export interface Hysteria2ProfileVo {
  listen: string | null;
  auth: Hysteria2ProfileAuth | null;
  tls: Hysteria2ProfileTls | null;
  acme: Hysteria2ProfileAcme | null;
  obfs: Hysteria2ProfileObfs | null;
  bandwidth: Hysteria2ProfileBandwidth | null;
  ignoreClientBandwidth: boolean | null;
  congestion: Hysteria2ProfileCongestion | null;
  quic: Hysteria2ProfileQuic | null;
  trafficStats: Hysteria2ProfileTrafficStats | null;
  /** Секции файла, которых production-профиль не описывает. */
  drift: string[];
}

export interface Hysteria2ProfileAuth {
  type: string | null;
  /** Адрес backend-auth без machine token: он вырезан на сервере. */
  url: string | null;
  insecure: boolean | null;
}

export interface Hysteria2ProfileTls {
  cert: string | null;
  key: string | null;
  sniGuard: string | null;
  clientCA: string | null;
}

export interface Hysteria2ProfileAcme {
  domains: string[];
  email: string | null;
  ca: string | null;
  dir: string | null;
  listenHost: string | null;
  type: string | null;
  dnsProvider: string | null;
  /** Имена параметров DNS-провайдера; значения на сервер не отдаются. */
  dnsConfigKeys: string[];
}

export interface Hysteria2ProfileObfs {
  type: string | null;
  /**
   * Пароль обфускации в панель не приходит: он входит в клиентскую ссылку и
   * выдаётся там, где нужен. Диагностичен только факт, что он задан.
   */
  passwordSet: boolean;
  minPacketSize: number | null;
  maxPacketSize: number | null;
}

export interface Hysteria2ProfileBandwidth {
  up: string | null;
  down: string | null;
  disableLossCompensation: boolean | null;
}

export interface Hysteria2ProfileCongestion {
  type: string | null;
  bbrProfile: string | null;
}

export interface Hysteria2ProfileQuic {
  initStreamReceiveWindow: number | null;
  maxStreamReceiveWindow: number | null;
  initConnReceiveWindow: number | null;
  maxConnReceiveWindow: number | null;
  maxIdleTimeout: string | null;
  maxIncomingStreams: number | null;
  disablePathMTUDiscovery: boolean | null;
  disableStatelessReset: boolean | null;
}

export interface Hysteria2ProfileTrafficStats {
  listen: string | null;
  secretSet: boolean;
}
