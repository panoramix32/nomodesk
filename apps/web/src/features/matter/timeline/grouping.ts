// Year groups of the timeline: entries stay in the order the API gave them (newest first); a new group starts where the
// calendar year changes.
import type { TimelineEvent } from "@nomodesk/shared";

export interface YearGroup {
  year: string;
  events: TimelineEvent[];
}

export function groupByYear(events: readonly TimelineEvent[]): YearGroup[] {
  const groups: YearGroup[] = [];
  for (const event of events) {
    const year = event.occurredOn.slice(0, 4);
    const last = groups[groups.length - 1];
    if (last && last.year === year) last.events.push(event);
    else groups.push({ year, events: [event] });
  }
  return groups;
}
