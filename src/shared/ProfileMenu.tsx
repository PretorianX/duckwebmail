import { useEffect, useId, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import styled from "styled-components";

import { Check, Info, LogIn, LogOut, Settings, ShieldCheck, User, Users } from "lucide-react";
import { useTranslation } from "react-i18next";

import { useAuth } from "../auth/AuthContext";
import { getDeployEnv } from "../config/deployEnv";
import { BrandMark } from "./BrandMark";

const Wrapper = styled.div`
  position: relative;
  display: inline-flex;
  align-items: center;
`;

const MenuButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border-radius: 999px;
  background-color: var(--round-button-background, transparent);
  color: var(--round-button-color, var(--duck-orange));
  border: var(--round-button-border, 2px solid var(--duck-orange));
  padding: 0;
  transition: all 0.2s ease;

  &:hover {
    background-color: var(--round-button-hover, rgba(var(--duck-orange-rgb), 0.12));
  }
`;

const Popover = styled.div`
  position: absolute;
  right: 0;
  top: calc(100% + 10px);
  min-width: 240px;
  background: var(--card-background);
  color: var(--text-color);
  border: 1px solid var(--border-color);
  border-radius: 14px;
  box-shadow: var(--elevated-shadow, 0 18px 40px rgba(0, 0, 0, 0.28));
  overflow: hidden;
  z-index: 50;
`;

const PopoverHeader = styled.div`
  padding: 10px 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  border-bottom: 1px solid var(--border-color);
`;

const ActiveProfile = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
`;

const ActiveLabel = styled.div`
  font-size: 0.75rem;
  color: var(--light-text);
  font-weight: var(--menu-item-weight, 900);
  letter-spacing: var(--menu-label-spacing, 0.2px);
  text-transform: uppercase;
`;

const ActiveName = styled.div`
  font-weight: var(--menu-title-weight, 950);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const Section = styled.div`
  padding: 8px;
  display: grid;
  gap: 6px;
`;

const MenuItem = styled.button`
  width: 100%;
  text-align: left;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  border: 1px solid transparent;
  background: transparent;
  color: inherit;
  padding: 10px 10px;
  border-radius: 12px;
  font-weight: var(--menu-item-weight, 900);

  &:hover {
    background: var(--active-color, rgba(var(--accent-rgb), 0.08));
    border-color: var(--menu-item-hover-border, rgba(var(--accent-rgb), 0.25));
  }
`;

const ItemLeft = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
`;

const ItemText = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const Divider = styled.div`
  height: 1px;
  background: var(--border-color);
`;

const Icon = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--light-text);

  svg {
    width: 18px;
    height: 18px;
    display: block;
  }
`;

const RightIcon = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--duck-orange);

  svg {
    width: 18px;
    height: 18px;
    display: block;
  }
`;

export default function ProfileMenu() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const menuId = useId();
  const buttonId = `${menuId}-button`;
  const popoverId = `${menuId}-popover`;

  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  const { profiles, activeProfileId, activeProfile, setActiveProfileId, authByProfile, signOut } = useAuth();

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      const root = wrapperRef.current;
      if (!root) return;
      if (e.target instanceof Node && root.contains(e.target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <Wrapper ref={wrapperRef}>
      <MenuButton
        id={buttonId}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        aria-label={t("profile.menuLabel", { name: activeProfile.name })}
        title={t("profile.profileTitle", { name: activeProfile.name })}
        onClick={() => setOpen((v) => !v)}
      >
        <User size={20} aria-hidden="true" />
      </MenuButton>

      {open && (
        <Popover id={popoverId} role="menu" aria-labelledby={buttonId}>
          <PopoverHeader>
            <ActiveProfile>
              <ActiveLabel>{t("profile.profile")}</ActiveLabel>
              <ActiveName>
                {activeProfile.name} <BrandMark size="sm" markOnly />
              </ActiveName>
            </ActiveProfile>
          </PopoverHeader>

          <Section aria-label={t("profile.actions")}>
            <MenuItem
              type="button"
              role="menuitem"
              title={t("profile.settings")}
              onClick={() => {
                setOpen(false);
                if (location.pathname !== "/settings") navigate("/settings");
              }}
            >
              <ItemLeft>
                <Icon>
                  <Settings aria-hidden="true" />
                </Icon>
                <ItemText>{t("profile.settings")}</ItemText>
              </ItemLeft>
            </MenuItem>

            <MenuItem
              type="button"
              role="menuitem"
              title={t("profile.aboutDuckwebmail", {
                name: getDeployEnv("VITE_LOGIN_BRANDING")?.trim() || t("login.brandingDefault")
              })}
              onClick={() => {
                setOpen(false);
                if (location.pathname !== "/about") navigate("/about");
              }}
            >
              <ItemLeft>
                <Icon>
                  <Info aria-hidden="true" />
                </Icon>
                <ItemText>{t("profile.about")}</ItemText>
              </ItemLeft>
            </MenuItem>
          </Section>

          {profiles.length > 1 && (
            <>
              <Divider />

              <Section aria-label={t("profile.profiles")}>
                {profiles.map((p) => {
                  const active = p.id === activeProfileId;
                  const authed = !!authByProfile[p.id];
                  return (
                    <MenuItem
                      key={p.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      title={
                        active
                          ? authed
                            ? t("profile.activeSignedIn")
                            : t("profile.activeNotSignedIn")
                          : authed
                            ? t("profile.switchToProfile")
                            : t("profile.switchAndSignIn")
                      }
                      onClick={() => {
                        setActiveProfileId(p.id);
                        setOpen(false);
                        if (authed) {
                          if (location.pathname !== "/mail") navigate("/mail");
                        } else {
                          if (location.pathname !== "/login") navigate("/login");
                        }
                      }}
                    >
                      <ItemLeft>
                        <Icon>
                          <Users aria-hidden="true" />
                        </Icon>
                        <ItemText>{p.name}</ItemText>
                      </ItemLeft>
                      {active && (
                        <RightIcon>
                          <Check aria-hidden="true" />
                        </RightIcon>
                      )}
                    </MenuItem>
                  );
                })}
              </Section>
            </>
          )}

          <Divider />

          <Section aria-label={t("profile.signInOut")}>
            {profiles.map((p) => {
              const authed = !!authByProfile[p.id];
              const isActive = p.id === activeProfileId;
              const single = profiles.length === 1;
              const label = authed
                ? single
                  ? t("profile.signOut")
                  : t("profile.signOutName", { name: p.name })
                : single
                  ? t("login.signIn")
                  : t("profile.signInName", { name: p.name });
              return (
                <MenuItem
                  key={`${p.id}-auth`}
                  type="button"
                  role="menuitem"
                  title={label}
                  onClick={() => {
                    setOpen(false);
                    if (!isActive) setActiveProfileId(p.id);
                    if (authed) {
                      signOut({ profileId: p.id });
                      if (location.pathname !== "/login") navigate("/login");
                    } else {
                      if (location.pathname !== "/login") navigate("/login");
                    }
                  }}
                >
                  <ItemLeft>
                    <Icon>{authed ? <LogOut aria-hidden="true" /> : <LogIn aria-hidden="true" />}</Icon>
                    <ItemText>
                      {label}{" "}
                      {authed && <span style={{ fontWeight: 800, color: "var(--duck-orange)" }}>•</span>}
                    </ItemText>
                  </ItemLeft>
                  {authed && (
                    <RightIcon title={t("profile.signedIn")}>
                      <ShieldCheck aria-hidden="true" />
                    </RightIcon>
                  )}
                </MenuItem>
              );
            })}
          </Section>
        </Popover>
      )}
    </Wrapper>
  );
}

