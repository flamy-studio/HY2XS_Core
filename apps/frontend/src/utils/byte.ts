/**
 * Форматирование размера в байтах
 * @param bytes Количество байт
 * @param decimals Количество знаков после запятой, по умолчанию 2
 * @returns Отформатированная строка размера
 */
export const formatBytes = (bytes: number, decimals = 2): string => {
  // Проверка специального значения
  if (bytes === -1) {
    return "Unlimited";
  }
  if (bytes === 0) {
    return "0 Bytes";
  }

  // Расчёт единицы и размера
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ["Bytes", "KB", "MB", "GB", "TB", "PB", "EB", "ZB", "YB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));

  // Возврат отформатированной строки
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + " " + sizes[i];
};

// calculateBytes, formatStorageCapacity и formatStorageUnit удалены вместе с
// компонентом UnitSelect, который был их единственным потребителем.
//
// Сам UnitSelect не использовался ни одной страницей панели: квота
// вводится обычным полем в байтах, а показывается через formatBytes. Компонент
// остался от поколения, в котором форма пира предлагала выбор единиц.
