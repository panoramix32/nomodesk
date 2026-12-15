// Namespace index of the Greek catalogue: one JSON file per namespace in apps/web/messages/el/. Every namespace of the
// repository is listed here once, so a feature card fills its own JSON file and never edits this one.
import account from "../../messages/el/account.json";
import auth from "../../messages/el/auth.json";
import calendar from "../../messages/el/calendar.json";
import client from "../../messages/el/client.json";
import common from "../../messages/el/common.json";
import composer from "../../messages/el/composer.json";
import errors from "../../messages/el/errors.json";
import finance from "../../messages/el/finance.json";
import ical from "../../messages/el/ical.json";
import legal from "../../messages/el/legal.json";
import lookup from "../../messages/el/lookup.json";
import matter from "../../messages/el/matter.json";
import newClient from "../../messages/el/newClient.json";
import newMatter from "../../messages/el/newMatter.json";
import privacy from "../../messages/el/privacy.json";
import register from "../../messages/el/register.json";
import settings from "../../messages/el/settings.json";
import settingsTemplates from "../../messages/el/settingsTemplates.json";
import settingsUsers from "../../messages/el/settingsUsers.json";
import steps from "../../messages/el/steps.json";
import timeline from "../../messages/el/timeline.json";
import today from "../../messages/el/today.json";

export const LOCALE = "el";

export const messages = {
  common,
  errors,
  auth,
  account,
  today,
  register,
  client,
  matter,
  timeline,
  steps,
  composer,
  lookup,
  newClient,
  newMatter,
  calendar,
  finance,
  settings,
  privacy,
  legal,
  ical,
  settingsTemplates,
  settingsUsers,
};

export type Messages = typeof messages;
export default messages;
