import { registerFeatureMessages } from "./feature-messages.ts";

registerFeatureMessages(
  import.meta.glob<Record<string, string>>("./locales/*/editors/*.json", {
    eager: true,
    import: "default",
  }),
);
