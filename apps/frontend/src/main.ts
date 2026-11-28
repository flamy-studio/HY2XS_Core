import { createApp } from "vue";
import App from "./App.vue";
import router from "@/router";
import { setupStore } from "@/store";
import { setupDirective } from "@/directive";

import "@/permission";

// Локальные SVG-иконки
import { registerSvgIcons } from "@/components/SvgIcon/sprite";

// Локализация
import i18n from "@/lang/index";

// Стили
import "@/styles/index.scss";
import "uno.css";

registerSvgIcons();

const app = createApp(App);
// Глобальная регистрация пользовательских директив
setupDirective(app);
// Глобальная регистрация store
setupStore(app);

app.use(router).use(i18n).mount("#app");
