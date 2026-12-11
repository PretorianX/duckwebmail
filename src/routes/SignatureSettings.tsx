import { useState } from "react";
import { useTranslation } from "react-i18next";

import {
  SignatureTooLargeError,
  addSignature,
  readSignatureSettings,
  setDefaultSignature,
  type SignatureSettings as SignatureState
} from "../shared/signatures";
import styles from "./settings.module.css";

export default function SignatureSettings() {
  const { t } = useTranslation();
  const [settings, setSettings] = useState<SignatureState>(() => readSignatureSettings());
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [html, setHtml] = useState("");
  const [error, setError] = useState<string | null>(null);

  function refresh() {
    setSettings(readSignatureSettings());
  }

  function onSave() {
    setError(null);
    try {
      addSignature({ name, text, html });
      setName("");
      setText("");
      setHtml("");
      refresh();
    } catch (err) {
      if (err instanceof SignatureTooLargeError) {
        setError(
          t(err.format === "text" ? "settings.signatureTextTooLarge" : "settings.signatureHtmlTooLarge")
        );
        return;
      }
      if (err instanceof Error && err.message === "Signature name is required.") {
        setError(t("settings.signatureNameRequired"));
        return;
      }
      throw err;
    }
  }

  function onDefault(id: string) {
    setDefaultSignature(id);
    refresh();
  }

  return (
    <div>
      <h2 className={styles.title}>{t("settings.signatures")}</h2>
      <div className={styles.grid}>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="signature-name">
            {t("settings.signatureName")}
          </label>
          <input
            id="signature-name"
            className={styles.textInput}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="signature-text">
            {t("settings.signatureText")}
          </label>
          <textarea
            id="signature-text"
            className={styles.textarea}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <div className={styles.hint}>{t("settings.signatureTextHint")}</div>
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="signature-html">
            {t("settings.signatureHtml")}
          </label>
          <textarea
            id="signature-html"
            className={styles.textarea}
            value={html}
            onChange={(event) => setHtml(event.target.value)}
          />
        </div>
        {error ? (
          <div className={styles.error} role="alert">
            {error}
          </div>
        ) : null}
        <button type="button" className={styles.backButton} onClick={onSave}>
          {t("settings.signatureSave")}
        </button>
      </div>
      {settings.items.length > 0 ? (
        <ul className={styles.signatureList}>
          {settings.items.map((item) => (
            <li key={item.id} className={styles.signatureRow}>
              <span>{item.name}</span>
              <label className={styles.label}>
                <input
                  type="radio"
                  name="signature-default"
                  checked={item.id === settings.defaultId}
                  onChange={() => onDefault(item.id)}
                />
                {t("settings.signatureDefault")}
              </label>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
