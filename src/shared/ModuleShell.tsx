import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { NavRail, type NavRailItem } from "@pretorianx/mailduck-design-system";
import { Calendar, Mail, Users } from "lucide-react";

export type ModuleId = "mail" | "calendar" | "contacts";

const MODULE_PATHS: Record<ModuleId, string> = {
  mail: "/mail",
  calendar: "/calendar",
  contacts: "/contacts"
};

function isModuleId(id: string): id is ModuleId {
  return id in MODULE_PATHS;
}

// TODO: wrap MailPage in ModuleShell (task 5 stretch) once its full-viewport grid layout accommodates the 56px rail.
export default function ModuleShell({ active, children }: { active: ModuleId; children: ReactNode }) {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const items: NavRailItem[] = [
    { id: "mail", icon: <Mail size={20} aria-hidden />, label: t("nav.mail") },
    { id: "calendar", icon: <Calendar size={20} aria-hidden />, label: t("nav.calendar") },
    { id: "contacts", icon: <Users size={20} aria-hidden />, label: t("nav.contacts") }
  ];

  return (
    <div style={{ display: "flex", flexDirection: "row", minHeight: "100vh" }}>
      <NavRail
        items={items}
        activeId={active}
        onSelect={(id) => {
          if (isModuleId(id)) navigate(MODULE_PATHS[id]);
        }}
      />
      <div style={{ flex: 1, minWidth: 0 }}>{children}</div>
    </div>
  );
}
