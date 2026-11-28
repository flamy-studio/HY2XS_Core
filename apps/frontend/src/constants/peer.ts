/**
 * Контракт имени пира на стороне панели.
 *
 * Сервер остаётся конечным авторитетом: эти значения зеркалят константы из
 * apps/service/peer_import.go и сверяются с ними release-тестом. Общий модуль
 * не даёт форме, сообщению об ошибке и подсказке завести разные копии правила.
 */

export const PEER_NAME_MIN_LENGTH = 6;
export const PEER_NAME_MAX_LENGTH = 32;

/** Набор знаков без букв и цифр — передаётся в i18n как значение. */
export const PEER_NAME_PUNCTUATION = "!@#$%^&*()_+-=";

/** Полный набор в том виде, в каком его показывают оператору. */
export const PEER_NAME_CHARSET = `a-z A-Z 0-9 ${PEER_NAME_PUNCTUATION}`;

/**
 * Набор символов в записи регулярного выражения.
 *
 * Дефис экранирован намеренно: неэкранированное `+-=` становится диапазоном и
 * принимает лишние знаки. Числовые границы берутся из тех же констант, что и
 * тексты формы.
 */
const PEER_NAME_CHARACTER_CLASS = "a-zA-Z0-9!@#$%^&*()_+\\-=";

export const PEER_NAME_PATTERN = new RegExp(
  `^[${PEER_NAME_CHARACTER_CLASS}]{${PEER_NAME_MIN_LENGTH},${PEER_NAME_MAX_LENGTH}}$`
);
