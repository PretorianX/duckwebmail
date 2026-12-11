import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { useAuth } from "../auth/AuthContext";
import styles from "./AccountChip.module.css";
import { decodeBasicUsername } from "./decodeBasicUsername";

export default function AccountChip() {
  const { t } = useTranslation();
  const { activeAuth } = useAuth();
  const [copied, setCopied] = useState(false);
  const resetTimer = useRef(0);
  const email = activeAuth ? decodeBasicUsername(activeAuth.authHeader) : null;

  useEffect(() => () => window.clearTimeout(resetTimer.current), []);

  if (!email) return null;

  return (
    <button
      type="button"
      className={styles.chip}
      title={t("mail.clickToCopyEmail")}
      onClick={() => {
        void globalThis.navigator?.clipboard?.writeText(email);
        setCopied(true);
        window.clearTimeout(resetTimer.current);
        resetTimer.current = window.setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? t("mail.copiedToClipboard") : email}
    </button>
  );
}
