import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import {
  ModuleBottomNav,
  NavRail,
  type NavRailItem
} from "@pretorianx/mailduck-design-system";
import { Calendar, Mail, Users } from "lucide-react";

export type ModuleId = "mail" | "calendar" | "contacts";

const MODULE_PATHS: Record<ModuleId, string> = {
  mail: "/mail",
  calendar: "/calendar",
  contacts: "/contacts"
};

const COMPACT_QUERY = "(max-width: 879px)";

function isModuleId(id: string): id is ModuleId {
  return id in MODULE_PATHS;
}

const Shell = styled.div`
  display: flex;
  flex-direction: row;
  min-height: 100vh;
  min-height: 100dvh;

  @media (max-width: 879px) {
    flex-direction: column;
  }
`;

const RailSlot = styled.div`
  flex: 0 0 auto;

  @media (max-width: 879px) {
    display: none;
  }
`;

const Main = styled.div`
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
`;

// TODO: wrap MailPage in ModuleShell once its full-viewport grid accommodates the rail / bottom nav.
export default function ModuleShell({ active, children }: { active: ModuleId; children: ReactNode }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [isCompact, setIsCompact] = useState(false);

  useEffect(() => {
    const media = window.matchMedia(COMPACT_QUERY);
    const update = () => setIsCompact(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  const items: NavRailItem[] = [
    { id: "mail", icon: <Mail size={20} aria-hidden />, label: t("nav.mail") },
    { id: "calendar", icon: <Calendar size={20} aria-hidden />, label: t("nav.calendar") },
    { id: "contacts", icon: <Users size={20} aria-hidden />, label: t("nav.contacts") }
  ];

  const onSelect = (id: string) => {
    if (isModuleId(id)) navigate(MODULE_PATHS[id]);
  };

  return (
    <Shell>
      {!isCompact ? (
        <RailSlot>
          <NavRail items={items} activeId={active} onSelect={onSelect} />
        </RailSlot>
      ) : null}
      <Main>{children}</Main>
      {isCompact ? <ModuleBottomNav items={items} activeId={active} onSelect={onSelect} /> : null}
    </Shell>
  );
}
