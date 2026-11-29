import { useTranslation } from "react-i18next";

import ModuleShell from "../shared/ModuleShell";
import styles from "./moduleStub.module.css";

export default function ContactsPage() {
  const { t } = useTranslation();

  return (
    <ModuleShell active="contacts">
      <main className={styles.page}>
        <h1 className={styles.title}>{t("contacts.stubTitle")}</h1>
        <p className={styles.text}>{t("contacts.stubDescription")}</p>
      </main>
    </ModuleShell>
  );
}
