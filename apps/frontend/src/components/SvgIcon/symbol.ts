/**
 * Превращение исходного SVG-файла в `<symbol>` и контракт, которому исходник
 * обязан соответствовать.
 *
 * Модуль намеренно ЧИСТЫЙ: ни `import.meta.glob`, ни `document`, ни любого
 * другого Vite/DOM API здесь нет. Сборка спрайта из файлов живёт в `sprite.ts`,
 * а сюда вынесено ровно то, что можно выполнить вне браузера и вне Vite —
 * то есть проверить тестом (`tools/test/frontend-sprite.test.ts`) и релизным
 * гейтом.
 *
 * Разделение появилось не ради красоты. Цвет иконок был сломан молча: контракт
 * `fill: currentcolor` существовал в двух местах (`SvgIcon/index.vue` и
 * `styles/sidebar.scss`), но восемь из семнадцати ассетов несли литеральный
 * атрибут `fill="#000000"` прямо на `<path>`, а атрибут представления
 * перебивает унаследованное CSS-свойство. Все семь иконок бокового меню
 * рисовались чёрным по `--menuBg: #181818`. Ни одна существующая проверка
 * этого не видела, потому что проверять было нечего: сам файл иконки под
 * гейтом не был.
 */

/** Префикс id у `<symbol>`; `SvgIcon` строит по нему `<use href="#icon-…">`. */
export const SYMBOL_PREFIX = "icon";

/**
 * Иконки, которые многоцветны НАМЕРЕННО.
 *
 * Для них собственная палитра — часть ассета, а не дефект, поэтому проверка
 * цвета к ним не применяется. Список закрытый и явный: «многоцветность»
 * обязана быть решением, а не следствием того, что иконку скачали с готовыми
 * значениями fill.
 *
 * Всё остальное — монохромный UI: цвет наследуется от компонента и темы через
 * `currentColor`, и это единственный способ, которым иконка может получить
 * цвет. Ни CSS-фильтров, ни правил на конкретное имя иконки.
 */
export const MULTICOLOR_ICONS: ReadonlySet<string> = new Set([
  "download",
  "upload",
]);

/**
 * Значения `fill`/`stroke`, которые цветом не являются и потому разрешены
 * монохромной иконке.
 *
 * `none` — это «не закрашивать», а не цвет: у `refresh` контур рисуется
 * штрихом, и `fill="none"` там обязателен.
 */
const NON_COLOR_PAINT = new Set(["currentcolor", "none", "inherit", "transparent"]);

/** Атрибуты, любое литеральное значение которых задаёт цвет. */
const PAINT_ATTRIBUTES = [
  "fill",
  "stroke",
  "stop-color",
  "flood-color",
  "lighting-color",
];

/** `icons/log-system.svg` → `log-system`. */
export function iconName(filePath: string): string {
  return filePath.replace(/^.*[\\/]/, "").replace(/\.svg$/i, "");
}

/**
 * Убирает то, что внутри уже существующего документа не только бесполезно, но
 * и делает разметку невалидной: XML-пролог, DOCTYPE и комментарии.
 */
function stripProlog(raw: string): string {
  return raw
    .replace(/<\?xml[\s\S]*?\?>/gi, "")
    .replace(/<!DOCTYPE[\s\S]*?>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .trim();
}

/**
 * Превращает содержимое файла в `<symbol>`.
 *
 * `width` и `height` отбрасываются вместе с корневым тегом — размер задаёт
 * компонент. Цвета НЕ переписываются: источник истины — сам файл, а
 * молчаливая нормализация в рантайме скрывала бы ровно тот дефект, который
 * этот модуль обязан делать видимым. За соответствие отвечает
 * `findIconContractViolations`, вызываемая тестом и релизным гейтом.
 *
 * `viewBox` обязателен: без него `<use>` не знает систему координат иконки и
 * рисует её в натуральную величину, обрезая по размеру родительского `<svg>`.
 * Три иконки из семнадцати (eye, fullscreen, exit-fullscreen) его не имеют и
 * задают только width/height, поэтому viewBox для них синтезируется — ровно
 * так же, как это делал заменённый `vite-plugin-svg-icons`.
 */
export function toSymbol(raw: string, name: string): string {
  const withoutProlog = stripProlog(raw);

  const openTag = withoutProlog.match(/<svg\b[^>]*>/i);
  if (!openTag) {
    return "";
  }

  const body = withoutProlog
    .replace(/^<svg\b[^>]*>/i, "")
    .replace(/<\/svg>\s*$/i, "");

  const viewBoxAttr = resolveViewBox(openTag[0]);
  return `<symbol id="${SYMBOL_PREFIX}-${name}"${viewBoxAttr}>${body}</symbol>`;
}

export function resolveViewBox(openTag: string): string {
  const declared = openTag.match(/viewBox="([^"]+)"/i);
  if (declared) {
    return ` viewBox="${declared[1]}"`;
  }

  const width = numericAttribute(openTag, "width");
  const height = numericAttribute(openTag, "height");
  if (width !== null && height !== null) {
    return ` viewBox="0 0 ${width} ${height}"`;
  }

  return "";
}

/** Читает размер, игнорируя единицы измерения: `128`, `128px`, `128pt`. */
function numericAttribute(openTag: string, name: string): number | null {
  const match = openTag.match(new RegExp(`${name}="([\\d.]+)[a-z%]*"`, "i"));
  if (!match) {
    return null;
  }
  const value = Number.parseFloat(match[1]);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * Проверяет ассет на соответствие контракту спрайта.
 *
 * Возвращает список нарушений; пустой список означает, что иконка пригодна.
 * Проверка одна на всех потребителей — тест и релизный гейт зовут её, а не
 * повторяют правила у себя. Второй экземпляр этих правил неизбежно разошёлся
 * бы с первым, и разошёлся бы молча.
 */
export function findIconContractViolations(raw: string, name: string): string[] {
  const violations: string[] = [];
  const source = stripProlog(raw);

  const openTag = source.match(/<svg\b[^>]*>/i);
  if (!openTag) {
    return [`${name}: нет корневого <svg>`];
  }

  // Система координат: либо объявленный viewBox, либо пара width/height, из
  // которой он синтезируется. Иконка без обоих способов сломала бы отрисовку
  // молча.
  if (!resolveViewBox(openTag[0])) {
    violations.push(`${name}: нет ни viewBox, ни пары width/height`);
  }

  if (MULTICOLOR_ICONS.has(name)) {
    return violations;
  }

  for (const attribute of PAINT_ATTRIBUTES) {
    const pattern = new RegExp(`\\b${attribute}\\s*=\\s*"([^"]*)"`, "gi");
    for (const match of source.matchAll(pattern)) {
      const value = match[1].trim();
      if (value === "") {
        continue;
      }
      if (!NON_COLOR_PAINT.has(value.toLowerCase())) {
        violations.push(
          `${name}: атрибут ${attribute}="${value}" задаёт цвет мимо currentColor`
        );
      }
    }
  }

  // Инлайновый style бьёт и атрибут, и наследование, поэтому цвет в нём —
  // такое же нарушение контракта, как литеральный атрибут.
  for (const match of source.matchAll(/\bstyle\s*=\s*"([^"]*)"/gi)) {
    const declarations = match[1].toLowerCase();
    for (const attribute of PAINT_ATTRIBUTES) {
      const property = declarations.match(
        new RegExp(`(?:^|;)\\s*${attribute}\\s*:\\s*([^;]+)`)
      );
      if (property && !NON_COLOR_PAINT.has(property[1].trim())) {
        violations.push(
          `${name}: инлайновый style задаёт ${attribute}: ${property[1].trim()}`
        );
      }
    }
  }

  // Непустой <style> внутри ассета уезжает в документ вместе со спрайтом и
  // способен покрасить что угодно, включая чужие иконки: селекторы там
  // глобальные. Пустой блок остаётся от редакторов и безвреден.
  for (const match of source.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    if (match[1].trim() !== "") {
      violations.push(`${name}: непустой <style> внутри ассета`);
    }
  }

  // Растр внутри иконки не наследует цвет ничем и никогда.
  if (/<image\b/i.test(source)) {
    violations.push(`${name}: растровое <image> не подчиняется currentColor`);
  }

  return violations;
}
