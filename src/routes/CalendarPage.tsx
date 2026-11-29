import { useTranslation } from "react-i18next";

import ModuleShell from "../shared/ModuleShell";
import styles from "./moduleStub.module.css";

export default function CalendarPage() {
  const { t } = useTranslation();

  return (
    <ModuleShell active="calendar">
      <main className={styles.page}>
        <h1 className={styles.title}>{t("calendar.stubTitle")}</h1>
        <p className={styles.text}>{t("calendar.stubDescription")}</p>
      </main>
    </ModuleShell>
  );
}
