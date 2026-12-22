import { useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { readNotificationApi, requestNotificationPermission } from "../notifications/permission";
import { readNotificationsEnabled, writeNotificationsEnabled } from "../notifications/preference";
import { useMediaQuery } from "../shared/useMediaQuery";
import MobileSelectSheet from "../shared/MobileSelectSheet";
import { WebmailAccountChip } from "@pretorianx/mailduck-design-system";

import ProfileMenu from "../shared/ProfileMenu";
import { useSignedInEmail } from "../shared/useSignedInEmail";
import { useLanguage } from "../i18n/LanguageContext";
import type { SupportedLanguage } from "../i18n/i18n";
import { useTimezone } from "../time/TimezoneContext";
import { AUTO_TIMEZONE } from "../time/timezones";
import { THEME_SCHEMES, type ThemeSchemeId } from "../theme/schemes";
import { useTheme } from "../theme/ThemeContext";
import { readActiveProfileId, readProfiles, saveProfilePersonName } from "../shared/profileStorage";
import SignatureSettings from "./SignatureSettings";
import styles from "./settings.module.css";

function readActivePersonName(): { givenName: string; familyName: string } {
  const profiles = readProfiles();
  const activeId = readActiveProfileId(profiles);
  const active = profiles.find((profile) => profile.id === activeId) ?? profiles[0];
  return { givenName: active.givenName, familyName: active.familyName };
}

const LANGUAGE_LABELS: Record<SupportedLanguage, string> = {
  en: "English",
  es: "Español",
  uk: "Українська",
  ru: "Русский"
};

export default function SettingsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { email, copyEmail } = useSignedInEmail();
  const isMobile = useMediaQuery("(max-width: 880px)");

  const { themePreference, setThemePreference, scheme, setScheme } = useTheme();
  const { language, setLanguage, supportedLanguages } = useLanguage();
  const {
    timeZone,
    timeZonePreference,
    browserTimeZone,
    setTimeZone,
    additionalTimeZones,
    addAdditionalTimeZone,
    removeAdditionalTimeZone,
    supportedTimeZones,
    workingHours,
    setWorkingHours
  } = useTimezone();
  const [extraTimeZoneDraft, setExtraTimeZoneDraft] = useState("");
  const notificationApi = readNotificationApi(window);
  const notificationsSupported = notificationApi !== null;
  const [notificationsOn, setNotificationsOn] = useState(
    () => notificationsSupported && readNotificationsEnabled(localStorage)
  );
  const notificationRequestSeq = useRef(0);
  const [givenName, setGivenName] = useState(() => readActivePersonName().givenName);
  const [familyName, setFamilyName] = useState(() => readActivePersonName().familyName);

  function onGivenNameChange(value: string) {
    setGivenName(value);
    const profiles = readProfiles();
    saveProfilePersonName(readActiveProfileId(profiles), value, familyName);
  }

  function onFamilyNameChange(value: string) {
    setFamilyName(value);
    const profiles = readProfiles();
    saveProfilePersonName(readActiveProfileId(profiles), givenName, value);
  }

  async function onNotificationsToggle(next: boolean) {
    const seq = notificationRequestSeq.current + 1;
    notificationRequestSeq.current = seq;
    if (!next) {
      writeNotificationsEnabled(localStorage, false);
      setNotificationsOn(false);
      return;
    }
    const api = readNotificationApi(window);
    if (!api) {
      setNotificationsOn(false);
      return;
    }
    const permission = await requestNotificationPermission(api);
    if (notificationRequestSeq.current !== seq) return;
    const granted = permission === "granted";
    writeNotificationsEnabled(localStorage, granted);
    setNotificationsOn(granted);
  }

  const supportedTimeZoneOptions = useMemo(
    () => [
      { id: AUTO_TIMEZONE, label: t("settings.timezoneAuto", { tz: browserTimeZone }) },
      ...supportedTimeZones.map((id) => ({ id, label: id }))
    ],
    [browserTimeZone, supportedTimeZones, t]
  );
  const extraTimeZoneChoices = useMemo(
    () =>
      supportedTimeZones.filter(
        (id) => id !== timeZone && !additionalTimeZones.includes(id)
      ),
    [additionalTimeZones, supportedTimeZones, timeZone]
  );
  const startHourOptions = useMemo(() => Array.from({ length: 24 }, (_, hour) => hour), []);
  const endHourOptions = useMemo(() => Array.from({ length: 24 }, (_, hour) => hour + 1), []);
  const weekdayOptions = useMemo(
    () =>
      [
        { day: 1, key: "settings.weekdayMon" },
        { day: 2, key: "settings.weekdayTue" },
        { day: 3, key: "settings.weekdayWed" },
        { day: 4, key: "settings.weekdayThu" },
        { day: 5, key: "settings.weekdayFri" },
        { day: 6, key: "settings.weekdaySat" },
        { day: 0, key: "settings.weekdaySun" }
      ] as const,
    []
  );

  function formatHourLabel(hour: number): string {
    return `${String(hour).padStart(2, "0")}:00`;
  }
  const supportedSchemeOptions = useMemo(
    () =>
      (Object.values(THEME_SCHEMES) as Array<{ id: ThemeSchemeId; label: string }>).map((s) => ({ id: s.id, label: s.label })),
    []
  );

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div className={styles.headerActions}>
          <button
            type="button"
            className={styles.backButton}
            title={t("settings.back")}
            onClick={() => navigate("/mail")}
          >
            {t("settings.back")}
          </button>
          {email ? <WebmailAccountChip email={email} onClick={copyEmail} /> : null}
          <ProfileMenu />
        </div>
      </header>

      <section className={styles.center}>
        <div className={styles.stack}>
          <div className={styles.card}>
            <h1 className={styles.title}>{t("settings.title")}</h1>

            <div className={styles.grid}>
              <div className={styles.field}>
                <label className={styles.label} htmlFor="settings-given-name">
                  {t("settings.givenName")}
                </label>
                <input
                  id="settings-given-name"
                  className={styles.textInput}
                  type="text"
                  autoComplete="given-name"
                  value={givenName}
                  onChange={(e) => onGivenNameChange(e.target.value)}
                />
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor="settings-family-name">
                  {t("settings.familyName")}
                </label>
                <input
                  id="settings-family-name"
                  className={styles.textInput}
                  type="text"
                  autoComplete="family-name"
                  value={familyName}
                  onChange={(e) => onFamilyNameChange(e.target.value)}
                />
                <div className={styles.hint}>{t("settings.fromNameHint")}</div>
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor="settings-theme">
                  {t("settings.themeMode")}
                </label>
                {isMobile ? (
                  <MobileSelectSheet
                    id="settings-theme"
                    title={t("settings.themeMode")}
                    value={themePreference}
                    options={[
                      { value: "system", label: t("settings.themeModeSystem") },
                      { value: "light", label: t("settings.themeModeLight") },
                      { value: "dark", label: t("settings.themeModeDark") }
                    ]}
                    onChange={(v) => setThemePreference(v as "system" | "light" | "dark")}
                  />
                ) : (
                  <select
                    id="settings-theme"
                    className={styles.select}
                    value={themePreference}
                    onChange={(e) => setThemePreference(e.target.value as "system" | "light" | "dark")}
                  >
                    <option value="system">{t("settings.themeModeSystem")}</option>
                    <option value="light">{t("settings.themeModeLight")}</option>
                    <option value="dark">{t("settings.themeModeDark")}</option>
                  </select>
                )}
                <div className={styles.hint}>{t("settings.themeModeHint")}</div>
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor="settings-scheme">
                  {t("settings.themeScheme")}
                </label>
                {isMobile ? (
                  <MobileSelectSheet
                    id="settings-scheme"
                    title={t("settings.themeScheme")}
                    value={scheme}
                    options={supportedSchemeOptions.map((s) => ({ value: s.id, label: s.label }))}
                    onChange={(v) => setScheme(v as ThemeSchemeId)}
                  />
                ) : (
                  <select
                    id="settings-scheme"
                    className={styles.select}
                    value={scheme}
                    onChange={(e) => setScheme(e.target.value as ThemeSchemeId)}
                  >
                    {supportedSchemeOptions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor="settings-language">
                  {t("settings.language")}
                </label>
                {isMobile ? (
                  <MobileSelectSheet
                    id="settings-language"
                    title={t("settings.language")}
                    value={language}
                    options={supportedLanguages.map((lng) => ({ value: lng, label: LANGUAGE_LABELS[lng] }))}
                    onChange={(v) => setLanguage(v as SupportedLanguage)}
                  />
                ) : (
                  <select
                    id="settings-language"
                    className={styles.select}
                    value={language}
                    onChange={(e) => setLanguage(e.target.value as SupportedLanguage)}
                  >
                    {supportedLanguages.map((lng) => (
                      <option key={lng} value={lng}>
                        {LANGUAGE_LABELS[lng]}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor="settings-timezone">
                  {t("settings.timezone")}
                </label>
                {isMobile ? (
                  <MobileSelectSheet
                    id="settings-timezone"
                    title={t("settings.timezone")}
                    value={timeZonePreference}
                    options={supportedTimeZoneOptions.map((tz) => ({ value: tz.id, label: tz.label }))}
                    onChange={(v) => setTimeZone(v)}
                  />
                ) : (
                  <select
                    id="settings-timezone"
                    className={styles.select}
                    value={timeZonePreference}
                    onChange={(e) => setTimeZone(e.target.value)}
                  >
                    {supportedTimeZoneOptions.map((tz) => (
                      <option key={tz.id} value={tz.id}>
                        {tz.label}
                      </option>
                    ))}
                  </select>
                )}
                <div className={styles.hint}>{t("settings.timezoneHint")}</div>
              </div>

              <div className={styles.field}>
                <div className={styles.label}>{t("settings.extraTimezones")}</div>
                <div className={styles.chipRow}>
                  {additionalTimeZones.map((tz) => (
                    <span key={tz} className={styles.chip}>
                      {tz}
                      <button
                        type="button"
                        className={styles.chipRemove}
                        aria-label={t("settings.removeTimezone", { tz })}
                        onClick={() => removeAdditionalTimeZone(tz)}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
                <div className={styles.inlineRow}>
                  <select
                    id="settings-extra-timezone"
                    className={styles.select}
                    aria-label={t("settings.extraTimezones")}
                    value={extraTimeZoneDraft}
                    onChange={(e) => setExtraTimeZoneDraft(e.target.value)}
                    disabled={additionalTimeZones.length >= 4 || extraTimeZoneChoices.length === 0}
                  >
                    <option value="">{t("settings.extraTimezonePlaceholder")}</option>
                    {extraTimeZoneChoices.map((tz) => (
                      <option key={tz} value={tz}>
                        {tz}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className={styles.addButton}
                    onClick={() => {
                      if (!extraTimeZoneDraft) return;
                      addAdditionalTimeZone(extraTimeZoneDraft);
                      setExtraTimeZoneDraft("");
                    }}
                    disabled={!extraTimeZoneDraft || additionalTimeZones.length >= 4}
                  >
                    {t("settings.addTimezone")}
                  </button>
                </div>
              </div>

              <div className={styles.field}>
                <label className={styles.toggleRow} htmlFor="settings-working-hours">
                  <input
                    id="settings-working-hours"
                    className={styles.toggle}
                    type="checkbox"
                    checked={workingHours.enabled}
                    onChange={(e) =>
                      setWorkingHours({ ...workingHours, enabled: e.target.checked })
                    }
                  />
                  <span className={styles.label}>{t("settings.workingHours")}</span>
                </label>
                <div className={styles.inlineRow}>
                  <label className={styles.label} htmlFor="settings-work-start">
                    {t("settings.workingHoursStart")}
                  </label>
                  <select
                    id="settings-work-start"
                    className={styles.select}
                    value={workingHours.startHour}
                    onChange={(e) => {
                      const startHour = Number(e.target.value);
                      const endHour =
                        workingHours.endHour > startHour ? workingHours.endHour : startHour + 1;
                      setWorkingHours({ ...workingHours, startHour, endHour });
                    }}
                  >
                    {startHourOptions.map((hour) => (
                      <option key={hour} value={hour}>
                        {formatHourLabel(hour)}
                      </option>
                    ))}
                  </select>
                  <label className={styles.label} htmlFor="settings-work-end">
                    {t("settings.workingHoursEnd")}
                  </label>
                  <select
                    id="settings-work-end"
                    className={styles.select}
                    value={workingHours.endHour}
                    onChange={(e) => {
                      const endHour = Number(e.target.value);
                      if (endHour <= workingHours.startHour) return;
                      setWorkingHours({ ...workingHours, endHour });
                    }}
                  >
                    {endHourOptions.map((hour) => (
                      <option key={hour} value={hour} disabled={hour <= workingHours.startHour}>
                        {hour === 24 ? "24:00" : formatHourLabel(hour)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className={styles.chipRow} role="group" aria-label={t("settings.workingHoursDays")}>
                  {weekdayOptions.map(({ day, key }) => {
                    const pressed = workingHours.days.includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        className={styles.dayToggle}
                        aria-pressed={pressed}
                        onClick={() => {
                          const days = pressed
                            ? workingHours.days.filter((item) => item !== day)
                            : [...workingHours.days, day].sort((a, b) => a - b);
                          setWorkingHours({ ...workingHours, days });
                        }}
                      >
                        {t(key)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className={styles.field}>
                <label className={styles.toggleRow} htmlFor="settings-notifications">
                  <input
                    id="settings-notifications"
                    className={styles.toggle}
                    type="checkbox"
                    role="switch"
                    checked={notificationsOn}
                    disabled={!notificationsSupported}
                    onChange={(e) => {
                      void onNotificationsToggle(e.target.checked);
                    }}
                  />
                  <span className={styles.label}>{t("settings.notifications")}</span>
                </label>
                {notificationsSupported ? null : (
                  <div className={styles.hint}>{t("settings.notificationsUnavailable")}</div>
                )}
              </div>
            </div>

            <div style={{ marginTop: 20, paddingTop: 16, borderTop: "1px solid var(--border-color)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
              <div>
                <div className={styles.label}>{t("settings.mailFilters")}</div>
                <div className={styles.hint}>{t("settings.openFilters")}</div>
              </div>
              <button
                type="button"
                className={styles.backButton}
                onClick={() => navigate("/filters")}
              >
                {t("nav.filters")} →
              </button>
            </div>
          </div>
          <div className={styles.card}>
            <SignatureSettings />
          </div>
        </div>
      </section>
    </main>
  );
}


