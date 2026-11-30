import { WebmailAddressBook } from "@pretorianx/mailduck-design-system";

import ModuleShell from "../shared/ModuleShell";

export default function ContactsPage() {
  return (
    <ModuleShell active="contacts">
      <WebmailAddressBook showNavRail={false} />
    </ModuleShell>
  );
}
