import { useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { useAuth } from "../auth/AuthContext";
import { isAeloMailHost } from "../brand/aeloHost";
import { readPlusOrder, startPlusCheckout, type PlusBilling } from "../plus/startCheckout";
import { decodeBasicUsername } from "./mail/utils";
import {
  PUBLIC_MAILBOX_DOMAINS,
  isPublicMailboxDomain,
  localPartProblem,
  passwordProblem,
  type PublicMailboxDomain
} from "../signup/localPart";
import styles from "./login.module.css";

function signedInMailbox(authHeader: string | undefined): string {
  if (!authHeader) return "";
  const name = decodeBasicUsername(authHeader);
  return name && name.includes("@") ? name.trim().toLowerCase() : "";
}

export default function PlusPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const { activeAuth } = useAuth();
  const locked = signedInMailbox(activeAuth?.authHeader);
  const initialDomain = params.get("domain");
  const [localPart, setLocalPart] = useState(params.get("handle") ?? "");
  const [domain, setDomain] = useState<PublicMailboxDomain>(
    initialDomain && isPublicMailboxDomain(initialDomain) ? initialDomain : "aelo.email"
  );
  const [givenName, setGivenName] = useState("");
  const [surname, setSurname] = useState("");
  const [phone, setPhone] = useState("");
  const [restoration, setRestoration] = useState("");
  const [billing, setBilling] = useState<PlusBilling>(params.get("billing") === "monthly" ? "monthly" : "annual");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isAeloMailHost(window.location.hostname)) {
    return (
      <main className={styles.page}>
        <p className={styles.switchLink}>{t("plus.notAelo")}</p>
      </main>
    );
  }

  const mailbox = locked || `${localPart.trim().toLowerCase()}@${domain}`;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    if (!locked && localPartProblem(localPart.trim().toLowerCase())) {
      setError(t("plus.errors.invalid_mailbox"));
      return;
    }
    if (!givenName.trim() || !surname.trim()) {
      setError(t("plus.errors.invalid_name"));
      return;
    }
    if (!locked) {
      if (password !== confirm) {
        setError(t("plus.errors.mismatch"));
        return;
      }
      const [local, mailDomain] = mailbox.split("@");
      if (passwordProblem(password, local ?? "", mailDomain ?? "")) {
        setError(t("plus.errors.invalid_password"));
        return;
      }
    }
    setLoading(true);
    const result = await startPlusCheckout({
      mailbox,
      givenName: givenName.trim(),
      surname: surname.trim(),
      phone: phone.trim(),
      restorationMailbox: restoration.trim(),
      billing,
      ...(locked ? {} : { password })
    });
    if ("error" in result) {
      setLoading(false);
      setError(t(`plus.errors.${result.error}`, { defaultValue: t("plus.errors.stripe_unavailable") }));
      return;
    }
    window.location.assign(result.url);
  };

  return (
    <main className={styles.page}>
      <section className={styles.center}>
        <div className={styles.card}>
          <h1 className={styles.title}>{t("plus.title")}</h1>
          <p className={styles.switchLink}>{t("plus.lead")}</p>
          <form className={styles.form} onSubmit={handleSubmit} aria-busy={loading}>
            {error ? (
              <div className={styles.error} role="alert">
                {error}
              </div>
            ) : null}
            {locked ? (
              <p className={styles.switchLink}>{locked}</p>
            ) : (
              <MailboxFields
                localPart={localPart}
                domain={domain}
                onLocalPart={setLocalPart}
                onDomain={setDomain}
              />
            )}
            <TextField id="plus-given" label={t("plus.givenName")} value={givenName} autoComplete="given-name" onChange={setGivenName} />
            <TextField id="plus-surname" label={t("plus.surname")} value={surname} autoComplete="family-name" onChange={setSurname} />
            <TextField id="plus-phone" label={t("plus.phone")} value={phone} autoComplete="tel" onChange={setPhone} />
            <TextField
              id="plus-restoration"
              label={t("plus.restoration")}
              value={restoration}
              autoComplete="email"
              onChange={setRestoration}
            />
            <p className={styles.switchLink}>{t("plus.restorationHelp")}</p>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="plus-billing">
                {t("plus.billing")}
              </label>
              <select
                id="plus-billing"
                className={styles.input}
                value={billing}
                onChange={(event) => setBilling(event.target.value as PlusBilling)}
              >
                <option value="annual">{t("plus.annual")}</option>
                <option value="monthly">{t("plus.monthly")}</option>
              </select>
            </div>
            {locked ? null : (
              <>
                <TextField id="plus-password" label={t("plus.password")} value={password} autoComplete="new-password" onChange={setPassword} secret />
                <TextField id="plus-confirm" label={t("plus.confirmPassword")} value={confirm} autoComplete="new-password" onChange={setConfirm} secret />
              </>
            )}
            <button className={styles.primaryButton} type="submit" disabled={loading}>
              {loading ? t("plus.paying") : t("plus.pay")}
            </button>
          </form>
          <p className={styles.switchLink}>
            <Link to="/login">{t("plus.signIn")}</Link>
          </p>
        </div>
      </section>
    </main>
  );
}

export function PlusReturnPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const orderId = params.get("order") ?? "";
  const [status, setStatus] = useState<string>("");
  const [mailbox, setMailbox] = useState("");

  useEffect(() => {
    if (!orderId) return;
    let active = true;
    readPlusOrder(orderId).then((result) => {
      if (!active || "error" in result) return;
      setStatus(result.status);
      setMailbox(result.mailbox);
    });
    return () => {
      active = false;
    };
  }, [orderId]);

  const text = status === "paid" ? t("plus.paid", { mailbox }) : t("plus.pending");
  return (
    <main className={styles.page}>
      <section className={styles.center}>
        <div className={styles.card}>
          <h1 className={styles.title}>{t("plus.title")}</h1>
          <p className={styles.switchLink} role="status">
            {text}
          </p>
          <p className={styles.switchLink}>
            <Link to="/mail">{t("plus.openMail")}</Link>
          </p>
        </div>
      </section>
    </main>
  );
}

function MailboxFields({
  localPart,
  domain,
  onLocalPart,
  onDomain
}: {
  localPart: string;
  domain: PublicMailboxDomain;
  onLocalPart: (value: string) => void;
  onDomain: (value: PublicMailboxDomain) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <TextField id="plus-local" label={t("plus.mailbox")} value={localPart} autoComplete="username" onChange={onLocalPart} />
      <div className={styles.field}>
        <label className={styles.label} htmlFor="plus-domain">
          {t("signup.domain")}
        </label>
        <select
          id="plus-domain"
          className={styles.input}
          value={domain}
          onChange={(event) => onDomain(event.target.value as PublicMailboxDomain)}
        >
          {PUBLIC_MAILBOX_DOMAINS.map((option) => (
            <option key={option} value={option}>
              @{option}
            </option>
          ))}
        </select>
      </div>
    </>
  );
}

function TextField({
  id,
  label,
  value,
  autoComplete,
  onChange,
  secret = false
}: {
  id: string;
  label: string;
  value: string;
  autoComplete: string;
  onChange: (value: string) => void;
  secret?: boolean;
}) {
  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className={styles.input}
        type={secret ? "password" : "text"}
        autoComplete={autoComplete}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        required
      />
    </div>
  );
}
