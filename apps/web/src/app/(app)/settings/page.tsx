import { redirect } from "next/navigation";

/** `/settings` is the header entry of the index; it opens the first section. */
export default function SettingsPage(): never {
  redirect("/settings/categories");
}
