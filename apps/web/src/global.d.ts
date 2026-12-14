// Types the next-intl hooks from the Greek catalogue: a wrong namespace or key is a compile error.
import type { Messages } from "./i18n/messages";

declare module "next-intl" {
  interface AppConfig {
    Messages: Messages;
    Locale: "el";
  }
}
