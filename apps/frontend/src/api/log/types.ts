export interface LogDto {
  numLine: number;
}

export interface LogExportDto {
  option: number;
}

export interface LogSystemVo {
  clientIp: string;
  // Числа объявлены числами: сервер шлёт их из vo.LogSystemVo как int64
  // (latencyTime, statusCode), а не строками. Пока обе колонки не
  // отображались, расхождение было безвредным; после того как строка журнала
  // стала читаемой, оно стало бы обычной ошибкой сравнения или форматирования.
  latencyTime: number;
  level: string;
  msg: string;
  reqMethod: string;
  // Путь без query string: в query по машинному endpoint'у приезжает
  // действующий machine token, и в журнале его быть не должно.
  reqPath: string;
  // Только имена переданных query-параметров, без значений.
  reqQueryKeys: string;
  statusCode: number;
  time: string;
}

export interface LogHysteria2Vo {
  level: string;
  msg: string;
  time: string;
}
