<template>
  <svg
    aria-hidden="true"
    focusable="false"
    class="svg-icon"
    :style="'width:' + size + ';height:' + size"
  >
    <use :xlink:href="symbolId" />
  </svg>
</template>

<script setup lang="ts">
import { SYMBOL_PREFIX } from "./symbol";

/**
 * Цвет иконке не передаётся — и это контракт, а не упущение.
 *
 * Раньше здесь были проп `color` и `:fill="color"` на `<use>`. Ими никто не
 * пользовался ни разу, а существование такого пропа приглашает чинить
 * сломанный цвет точечно: «вот этой иконке передадим белый». Монохромная
 * иконка обязана получать цвет ровно одним способом — наследованием
 * `currentColor` от компонента и темы; ассет, который так не умеет, чинится в
 * самом ассете и не доезжает до релиза (см. `symbol.ts`).
 *
 * Префикс id тоже больше не проп: он принадлежит спрайту, а не месту вызова, и
 * объявлен рядом с кодом, который этот id создаёт.
 */
const props = defineProps({
  iconClass: {
    type: String,
    required: false,
  },
  size: {
    type: String,
    default: "1em",
  },
});

const symbolId = computed(() => `#${SYMBOL_PREFIX}-${props.iconClass}`);
</script>

<style scoped>
.svg-icon {
  display: inline-block;
  width: 1em;
  height: 1em;
  overflow: hidden;
  vertical-align: -0.15em; /* Так как размер icon равен размеру шрифта, добавляем смещение для визуального выравнивания */
  outline: none;
  fill: currentcolor; /* currentColor наследует текущий цвет элемента или родителя */
}
</style>
