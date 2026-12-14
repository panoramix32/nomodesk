// next-intl request configuration: one locale (Greek), no locale prefix in URLs.
import { getRequestConfig } from "next-intl/server";
import { LOCALE, messages } from "./messages";

export default getRequestConfig(async () => ({
  locale: LOCALE,
  messages,
  timeZone: "Europe/Athens",
}));
