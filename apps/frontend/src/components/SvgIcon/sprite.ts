/**
 * Спрайт локальных SVG-иконок.
 *
 * Заменяет `vite-plugin-svg-icons` и его `virtual:svg-icons-register`.
 *
 * Почему плагин убран. Он не обновлялся с 2022 года и тянул за собой цепочку,
 * которую починить нельзя: `svgo@2.8.0`, `postcss@5.2.18`, `braces@2.3.2` и
 * `image-size@0.5.5` — у последней в advisory прямо указано `Patched versions:
 * <0.0.0`, то есть исправленной версии не существует. Один build-плагин
 * оставался единственным источником половины оставшихся предупреждений
 * `pnpm audit` во всём проекте.
 *
 * Задача, которую он решал, здесь занимает сорок строк: собрать семнадцать
 * файлов в один скрытый `<svg>` со `<symbol>` внутри, чтобы `<use href="#...">`
 * находил их по имени. Имя часто вычисляется в рантайме
 * (`onlyOneChild.meta.icon`, `isFullscreen ? 'exit-fullscreen' : 'fullscreen'`),
 * поэтому подход «компонент на иконку», как у unplugin-icons, здесь не
 * подходит — спрайт с поиском по id нужен именно для этого.
 *
 * Оптимизация через SVGO при этом потеряна. Для семнадцати вручную отобранных
 * иконок это несколько килобайт, и они не стоят неисправимой зависимости в
 * сборке.
 *
 * Преобразование файла в `<symbol>` и контракт ассета живут в `./symbol.ts`:
 * там нет ни Vite, ни DOM, поэтому те же правила проверяются тестом и
 * релизным гейтом, а не только глазами на живой странице.
 */

import { iconName, toSymbol } from "./symbol";

const SPRITE_ELEMENT_ID = "__hy2xs_svg_sprite__";

// eager: файлы читаются на этапе сборки и попадают в бандл строками, сетевых
// запросов за иконками не возникает.
const sources = import.meta.glob<string>("@/assets/icons/*.svg", {
  query: "?raw",
  import: "default",
  eager: true,
});

/**
 * Вставляет спрайт в документ. Идемпотентна: повторный вызов заменяет
 * содержимое, а не добавляет второй элемент с теми же id.
 */
export function registerSvgIcons(): void {
  if (typeof document === "undefined") {
    return;
  }

  const symbols = Object.entries(sources)
    .map(([filePath, raw]) => toSymbol(raw, iconName(filePath)))
    .filter(Boolean)
    .join("");

  // Тип уточняется явно: getElementById возвращает HTMLElement | null, а
  // спрайт — SVGSVGElement, и без этого он не примет ни собственный
  // createElementNS, ни последующие обращения.
  let sprite = document.getElementById(
    SPRITE_ELEMENT_ID
  ) as SVGSVGElement | null;

  if (!sprite) {
    sprite = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    sprite.id = SPRITE_ELEMENT_ID;
    sprite.setAttribute("aria-hidden", "true");
    // Скрываем так же, как это делал плагин: элемент обязан остаться в
    // документе, иначе `<use>` не найдёт symbol, поэтому display:none не
    // подходит — нужен нулевой размер.
    sprite.setAttribute(
      "style",
      "position:absolute;width:0;height:0;overflow:hidden"
    );
    document.body.insertBefore(sprite, document.body.firstChild);
  }

  sprite.innerHTML = symbols;
}
