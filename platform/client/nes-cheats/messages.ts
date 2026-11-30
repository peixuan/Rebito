import { registerFeatureMessages } from "../feature-messages.ts";

registerFeatureMessages(
  import.meta.glob<Record<string, string>>("../locales/*/nes/*.json", {
    eager: true,
    import: "default",
  }),
);
