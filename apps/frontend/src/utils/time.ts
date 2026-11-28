/**
 * Преобразует timestamp в строку даты и времени формата YYYY-MM-DD HH:mm:ss.
 * @param timestamp Timestamp.
 * @returns Отформатированная строка даты и времени.
 */
export const timestampToDateTime = (timestamp: number): string => {
  const date = new Date(timestamp);
  const year = date.getFullYear();
  const month = (date.getMonth() + 1).toString().padStart(2, "0");
  const day = date.getDate().toString().padStart(2, "0");
  const hours = date.getHours().toString().padStart(2, "0");
  const minutes = date.getMinutes().toString().padStart(2, "0");
  const seconds = date.getSeconds().toString().padStart(2, "0");

  return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
};

export const calculateTimeDifference = (timestamp: number): string => {
  const now = Date.now();
  const diff = timestamp - now;

  if (diff <= 0) {
    return "-";
  }

  const seconds = Math.floor(diff / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  const remainingHours = hours % 24;
  const remainingMinutes = minutes % 60;
  const remainingSeconds = seconds % 60;

  const parts: string[] = [];

  if (days > 0) {
    parts.push(`${days} дн.`);
  }
  if (remainingHours > 0) {
    parts.push(`${remainingHours} ч.`);
  }
  if (remainingMinutes > 0) {
    parts.push(`${remainingMinutes} мин.`);
  }
  if (remainingSeconds > 0) {
    parts.push(`${remainingSeconds} с.`);
  }

  return parts.join(" ");
};

/**
 * Возвращает timestamp через один час.
 * @returns Timestamp через один час.
 */
export const getHourLater = (): number => {
  const date = new Date();
  date.setHours(date.getHours() + 1);
  return date.getTime();
};

/**
 * Возвращает timestamp через один день.
 * @returns Timestamp через один день.
 */
export const getDayLater = (): number => {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  return date.getTime();
};

/**
 * Возвращает timestamp через одну неделю.
 * @returns Timestamp через одну неделю.
 */
export const getWeekLater = (): number => {
  const date = new Date();
  date.setDate(date.getDate() + 7);
  return date.getTime();
};

/**
 * Возвращает timestamp через один месяц.
 * @returns Timestamp через один месяц.
 */
export const getMonthLater = (): number => {
  const date = new Date();
  date.setMonth(date.getMonth() + 1);
  return date.getTime();
};

/**
 * Возвращает timestamp через один год.
 * @returns Timestamp через один год.
 */
export const getYearLater = (): number => {
  const date = new Date();
  date.setFullYear(date.getFullYear() + 1);
  return date.getTime();
};
