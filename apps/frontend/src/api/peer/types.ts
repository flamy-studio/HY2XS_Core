export interface PeerPageDto extends BaseDto {
  name?: string;
  disabled?: number;
  remark?: string;
}

export interface PeerUpdateDto extends IdDto {
  name?: string;
  secret?: string;
  quotaBytes?: number;
  expiresAt?: number;
  maxDevices?: number;
  disabled?: number;
  remark?: string;
}

export interface PeerSaveDto {
  name: string;
  secret?: string;
  quotaBytes: number;
  expiresAt: number;
  maxDevices: number;
  disabled: number;
  remark: string;
}

/**
 * Строка списка пиров.
 *
 * Объявлена через `type`, а не `interface`, и это не стилистика.
 *
 * `el-table-column` типизирует scope своего default-слота как
 * `{ row: DefaultRow, ... }`, где `DefaultRow = Record<PropertyKey, any>`:
 * колонка — отдельный компонент, и тип строки из `:data` родительской таблицы
 * в неё не попадает. Значит, где-то на пути от слота к обработчику нужен ровно
 * один переход `DefaultRow -> PeerVo` (см. `peerRow` в списке пиров).
 *
 * TypeScript даёт неявную индексную сигнатуру псевдонимам типов, но НЕ
 * интерфейсам и не пересечениям с ними. Пока `PeerVo` был `interface`, он не
 * был совместим с `DefaultRow` ни в одну сторону, и этот переход требовал
 * двойного приведения через `unknown` — то есть утверждения, которое компилятор
 * вообще не проверяет. С псевдонимом типа переход остаётся одним обычным
 * приведением между связанными типами.
 */
export type PeerVo = {
  // `id` объявлен здесь, а не унаследован от `IdDto`: пересечение с интерфейсом
  // неявную индексную сигнатуру не получает.
  id: number;
  name: string;
  remark: string;
  authId: string;
  quotaBytes: number;
  downloadBytes: number;
  uploadBytes: number;
  expiresAt: number;
  maxDevices: number;
  disabled: number;
  bannedUntil: number;
  lastConnectionAt: number;
  createTime: string;
  online: boolean;
  onlineDevices: number;
};

/**
 * Известна ли панели картина подключений прямо сейчас.
 *
 * Признак относится к ответу целиком, а не к строке: при `unavailable` поле
 * `online` в строках не означает ничего. Раньше отказ Traffic Stats API молча
 * превращался в «все офлайн» — ответ, уводящий оператора искать проблему у
 * пользователей.
 */
export type PeerOnlineState = "ok" | "unavailable";

export interface PeerPageVo {
  records: PeerVo[];
  total: number;
  onlineState: PeerOnlineState;
}

/**
 * Клиентская ссылка пира.
 *
 * Поля `qrCode` здесь больше нет: QR рисуется в панели из самой ссылки
 * (qrcode.vue), и второй его экземпляр в ответе был лишним трафиком и вторым
 * способом получить то же самое.
 */
export interface PeerClientConfigVo {
  url: string;
}

export interface KickPeerDto {
  bannedUntil: number;
}
