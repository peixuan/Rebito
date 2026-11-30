import { i18n } from "./i18n.ts";

/** Feature catalogs live under locales/<language>/<feature> and load with their view. */
export function registerFeatureMessages(catalogs: Record<string, Record<string, string>>) {
  for (const [path, catalog] of Object.entries(catalogs)) {
    const locale = path.split("/").at(-3);
    if (locale === "en" || locale === "shared") i18n.global.mergeLocaleMessage("en", catalog);
    if (locale === "zh-CN" || locale === "shared") i18n.global.mergeLocaleMessage("zh-CN", catalog);
  }
}
