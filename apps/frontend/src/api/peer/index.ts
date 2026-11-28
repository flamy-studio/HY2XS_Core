import request from "@/utils/request";
import { AxiosPromise } from "axios";
import {
  KickPeerDto,
  PeerClientConfigVo,
  PeerPageDto,
  PeerPageVo,
  PeerSaveDto,
  PeerUpdateDto,
  PeerVo,
} from "./types";

export function getPeerApi(data: IdDto): AxiosPromise<PeerVo> {
  return request({
    url: `/peers/${data.id}`,
    method: "get",
  });
}

// Форма пира показывает причины отказа под своими полями, поэтому общий тост
// ей не нужен: он повторял бы то же самое вторым сигналом.
export function savePeerApi(data: PeerSaveDto): AxiosPromise {
  return request({
    url: "/peers",
    method: "post",
    data,
    skipErrorToast: true,
  });
}

// Ответ страницы описан собственным типом, а не общим PageVo<PeerVo>: кроме
// записей он несёт признак того, известна ли вообще картина подключений.
export function pagePeerApi(data: PeerPageDto): AxiosPromise<PeerPageVo> {
  return request({
    url: "/peers",
    method: "get",
    params: data,
  });
}

// Действия над строкой пира сообщают свой исход сами (см. reportPeerActionError
// в списке пиров), поэтому общий тост им не нужен: он был бы вторым сигналом о
// том же событии.
//
// Для отзыва доступа это не косметика. Операция умеет завершиться ЧАСТИЧНО —
// запрет новых подключений записан, активную сессию завершить не удалось, — и
// страница показывает такой исход предупреждением. Общий перехватчик показал бы
// рядом ошибку, то есть два противоречащих друг другу сообщения об одном
// результате.
export function deletePeerApi(data: IdDto): AxiosPromise {
  return request({
    url: `/peers/${data.id}`,
    method: "delete",
    skipErrorToast: true,
  });
}

export function updatePeerApi(data: PeerUpdateDto): AxiosPromise {
  return request({
    url: `/peers/${data.id}`,
    method: "patch",
    data,
    skipErrorToast: true,
  });
}

export function resetPeerTrafficApi(data: IdDto): AxiosPromise {
  return request({
    url: `/peers/${data.id}/reset-traffic`,
    method: "patch",
    skipErrorToast: true,
  });
}

export function releaseKickPeerApi(data: IdDto): AxiosPromise {
  return request({
    url: `/peers/${data.id}/release-kick`,
    method: "patch",
    skipErrorToast: true,
  });
}

export function kickPeerApi(id: number, data: KickPeerDto): AxiosPromise {
  return request({
    url: `/peers/${id}/kick`,
    method: "patch",
    data,
    skipErrorToast: true,
  });
}

export function getPeerClientConfigApi(
  id: number
): AxiosPromise<PeerClientConfigVo> {
  return request({
    url: `/peers/${id}/client-config`,
    method: "get",
  });
}

// Импорт сообщает свой исход сам — по той же причине, что и действия строки
// пира.
//
// Партия применяется одной транзакцией, а после её фиксации завершаются старые
// сессии обновлённых пиров. Второй шаг умеет не удаться отдельно от первого, и
// тогда ответ несёт peer_disconnect_failed: файл применён целиком, но часть
// клиентов остаётся на связи до переподключения. Общий перехватчик показал бы
// такой исход красной ошибкой, то есть сообщил бы оператору ровно обратное
// тому, что произошло.
export function importPeerApi(data: FormData): AxiosPromise {
  return request({
    url: "/peer-import",
    method: "post",
    headers: {
      "Content-Type": "multipart/form-data",
    },
    data,
    skipErrorToast: true,
  });
}

/**
 * Экспорт пиров в двух режимах, и это продуктовое различие, а не флаг.
 *
 * Без секретов — список настроек пиров. Файл безопасно хранить, но при импорте
 * на другой сервер записям с пустым секретом выдаются НОВЫЕ секреты, то есть
 * прежние клиентские ссылки перестают работать.
 *
 * С секретами — резервная копия, сохраняющая работоспособность существующих
 * ссылок. Файл содержит действующие учётные данные доступа, поэтому запускается
 * только через явное подтверждение оператора.
 *
 * Раньше кнопка была одна и всегда звала маршрут без includeSecrets, а
 * документация называла эту пару механизмом переноса пиров. Оператор
 * переносил пиров и обнаруживал, что все клиенты отвалились.
 */
export function exportPeerApi(includeSecrets = false): AxiosPromise {
  return request({
    url: "/peer-export",
    method: "post",
    params: includeSecrets ? { includeSecrets: "true" } : undefined,
    responseType: "blob",
  });
}
