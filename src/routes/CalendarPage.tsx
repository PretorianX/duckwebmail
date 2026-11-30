import { WebmailCalendar } from "@pretorianx/mailduck-design-system";

import ModuleShell from "../shared/ModuleShell";

export default function CalendarPage() {
  return (
    <ModuleShell active="calendar">
      <WebmailCalendar showNavRail={false} initialView="week" />
    </ModuleShell>
  );
}
