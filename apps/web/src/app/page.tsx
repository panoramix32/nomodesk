import { redirect } from "next/navigation";

/** The start of the app is the Today screen; the signed-in layout there sends a visitor without a session to the sign-in page. */
export default function HomePage(): never {
  redirect("/today");
}
