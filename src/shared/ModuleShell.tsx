import type { ReactNode } from "react";
import { useContext, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import styled, { ThemeContext as StyledThemeContext } from "styled-components";
import {
  MailDuckThemeProvider,
  ModuleBottomNav,
  NavRail,
  type NavRailItem
} from "@pretorianx/mailduck-design-system";
import { Calendar, Filter, Mail, Moon, Sun, Users } from "lucide-react";

import { useOptionalTheme } from "../theme/ThemeContext";
import { BrandMark } from "./BrandMark";

export type ModuleId = "mail" | "calendar" | "contacts" | "filters";

const MODULE_PATHS: Record<ModuleId, string> = {
  mail: "/mail",
  calendar: "/calendar",
  contacts: "/contacts",
  filters: "/filters"
};

const COMPACT_QUERY = "(max-width: 879px)";

function isModuleId(id: string): id is ModuleId {
  return id in MODULE_PATHS;
}

const Shell = styled.div`
  display: flex;
  flex-direction: row;
  height: 100vh;
  height: 100dvh;
  max-height: 100dvh;
  overflow: hidden;

  @media (max-width: 879px) {
    flex-direction: column;
  }
`;

const RailSlot = styled.div`
  flex: 0 0 auto;
  height: 100%;

  @media (max-width: 879px) {
    display: none;
  }
`;

const Main = styled.div`
  flex: 1 1 0;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
`;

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
    { id: "contacts", icon: <Users size={20} aria-hidden />, label: t("nav.contacts") },
    { id: "filters", icon: <Filter size={20} aria-hidden />, label: t("nav.filters") }
  ];

  const onSelect = (id: string) => {
    if (isModuleId(id)) navigate(MODULE_PATHS[id]);
  };

  const dsTheme = useContext(StyledThemeContext) as
    | { spacing?: unknown; layout?: { navRail?: "compact" | "labeled" } }
    | undefined;

  // Schemes with the labeled rail keep the theme switch next to the modules.
  const appTheme = useOptionalTheme();
  const actions =
    appTheme && dsTheme?.layout?.navRail === "labeled"
      ? [
          {
            id: "theme",
            icon:
              appTheme.theme === "dark" ? <Sun size={20} aria-hidden /> : <Moon size={20} aria-hidden />,
            label: t("settings.themeMode"),
            pressed: appTheme.theme === "dark",
            onSelect: appTheme.toggleTheme
          }
        ]
      : undefined;

  const content = (
    <Shell>
      {!isCompact ? (
        <RailSlot>
          <NavRail
            items={items}
            activeId={active}
            onSelect={onSelect}
            logo={<BrandMark size="md" />}
            actions={actions}
          />
        </RailSlot>
      ) : null}
      <Main>{children}</Main>
      {isCompact ? <ModuleBottomNav items={items} activeId={active} onSelect={onSelect} actions={actions} /> : null}
    </Shell>
  );

  if (!dsTheme?.spacing) {
    return <MailDuckThemeProvider mode="light">{content}</MailDuckThemeProvider>;
  }

  return content;
}
