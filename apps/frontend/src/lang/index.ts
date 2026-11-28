import { createI18n } from "vue-i18n";
import defaultSettings from "@/settings";
import enLocale from "./package/en";
import ruLocale from "./package/ru";

function initialLocale(): string {
  if (typeof window === "undefined") {
    return defaultSettings.language || "ru";
  }
  return (
    window.localStorage.getItem("language") || defaultSettings.language || "ru"
  );
}

const messages = {
  ru: {
    ...ruLocale,
  },
  en: {
    ...enLocale,
  },
};

const i18n = createI18n({
  legacy: false,
  locale: initialLocale(),
  fallbackLocale: "ru",
  messages: messages,
  globalInjection: true,
});

export default i18n;
