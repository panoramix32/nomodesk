import type { Metadata } from "next";
import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { CalendarScreen } from "@/features/calendar/CalendarScreen";
import { IcalPanel } from "@/features/ical/IcalPanel";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("calendar");
  return { title: t("documentTitle") };
}

/** The calendar: month and week views, with the iCal subscription panel (its own component, no props) below them. */
export default function CalendarPage() {
  return (
    <>
      {/* The screen reads `?view=` with useSearchParams, which Next wants under a Suspense boundary. */}
      <Suspense>
        <CalendarScreen />
      </Suspense>
      <IcalPanel />
    </>
  );
}
