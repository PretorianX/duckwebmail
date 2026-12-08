import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";
import { useTranslation } from "react-i18next";

import { useAuth } from "../auth/AuthContext";
import ThemeToggle from "../theme/ThemeToggle";
import { getCopyrightHolder, getDeployEnv } from "../config/deployEnv";
import { BrandMark } from "../shared/BrandMark";
import { createMailbox } from "../signup/createMailbox";
import {
  PUBLIC_MAILBOX_DOMAINS,
  isPublicMailboxDomain,
  localPartProblem,
  passwordProblem,
  type PublicMailboxDomain
} from "../signup/localPart";
import styles from "./login.module.css";

function initialDomain(value: string | null): PublicMailboxDomain {
  const normalized = (value ?? "").trim().toLowerCase();
  return isPublicMailboxDomain(normalized) ? normalized : "aelo.email";
}

export default function SignupPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { signIn, activeAuth, rehydrating } = useAuth();
  const branding = getDeployEnv("VITE_LOGIN_BRANDING")?.trim() || t("login.brandingDefault");
  const copyrightHolder = getCopyrightHolder();

  const [localPart, setLocalPart] = useState(params.get("handle") ?? "");
  const [domain, setDomain] = useState<PublicMailboxDomain>(initialDomain(params.get("domain")));
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (rehydrating) {
    return (
      <div style={{ padding: 16, color: "var(--text-color)" }} aria-live="polite">
        {t("app.restoringSession")}
      </div>
    );
  }
  if (activeAuth) return <Navigate to="/mail" replace />;

  const normalized = localPart.trim().toLowerCase();
  const nameProblem = localPartProblem(normalized);
  const address = nameProblem ? "" : `${normalized}@${domain}`;
  const visibleError = error ?? (nameProblem === "reserved" ? t("signup.errors.reserved") : null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    if (nameProblem === "reserved") {
      setError(t("signup.errors.reserved"));
      return;
    }
    if (nameProblem === "format") {
      setError(t("signup.errors.format"));
      return;
    }
    if (password !== confirm) {
      setError(t("signup.errors.mismatch"));
      return;
    }
    if (passwordProblem(password, normalized, domain)) {
      setError(t("signup.errors.password"));
      return;
    }
    setLoading(true);
    const created = await createMailbox({ localPart: normalized, domain, password });
    if ("error" in created) {
      setLoading(false);
      setError(t(`signup.errors.${created.error}`));
      return;
    }
    try {
      await signIn(created.email, password);
      navigate("/mail", { replace: true });
    } catch {
      setLoading(false);
      setError(t("signup.errors.signInAfterCreate"));
    }
  };

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div className={styles.headerActions}>
          <ThemeToggle />
        </div>
      </header>
      <section className={styles.center}>
        <div className={styles.stack}>
          <div className={styles.branding}>
            <BrandMark size="lg" className={styles.brandingMark} />
            <div className={styles.brandingText}>{branding}</div>
          </div>
          <div className={styles.card}>
            <h1 className={styles.title}>{t("signup.title")}</h1>
            <p className={styles.switchLink}>{t("signup.lead")}</p>
            <form className={styles.form} onSubmit={handleSubmit} aria-busy={loading}>
              {visibleError ? (
                <div className={styles.error} role="alert">
                  {visibleError}
                </div>
              ) : null}
              <div className={styles.field}>
                <label className={styles.label} htmlFor="signup-local">
                  {t("signup.address")}
                </label>
                <input
                  id="signup-local"
                  className={styles.input}
                  name="localPart"
                  autoComplete="username"
                  value={localPart}
                  aria-invalid={nameProblem === "reserved"}
                  onChange={(event) => {
                    setLocalPart(event.target.value);
                    setError(null);
                  }}
                  required
                />
              </div>
              <div className={styles.field}>
                <label className={styles.label} htmlFor="signup-domain">
                  {t("signup.domain")}
                </label>
                <select
                  id="signup-domain"
                  className={styles.input}
                  name="domain"
                  value={domain}
                  onChange={(event) => setDomain(event.target.value as PublicMailboxDomain)}
                >
                  {PUBLIC_MAILBOX_DOMAINS.map((option) => (
                    <option key={option} value={option}>
                      @{option}
                    </option>
                  ))}
                </select>
              </div>
              {address ? <p className={styles.switchLink}>{address}</p> : null}
              <PasswordField
                id="signup-password"
                label={t("login.password")}
                value={password}
                autoComplete="new-password"
                revealed={showPassword}
                showLabel={t("login.showPassword")}
                hideLabel={t("login.hidePassword")}
                onToggle={() => setShowPassword((current) => !current)}
                onChange={setPassword}
              />
              <PasswordField
                id="signup-confirm"
                label={t("signup.confirmPassword")}
                value={confirm}
                autoComplete="new-password"
                revealed={showPassword}
                showLabel={t("login.showPassword")}
                hideLabel={t("login.hidePassword")}
                onToggle={() => setShowPassword((current) => !current)}
                onChange={setConfirm}
              />
              <button className={styles.primaryButton} type="submit" disabled={loading}>
                {loading ? t("signup.creating") : t("signup.create")}
              </button>
            </form>
            <p className={styles.switchLink}>
              <Link to="/login">{t("signup.signIn")}</Link>
            </p>
          </div>
        </div>
      </section>
      <footer className={styles.footer}>
        © {new Date().getFullYear()} {copyrightHolder}
      </footer>
    </main>
  );
}

function PasswordField({
  id,
  label,
  value,
  autoComplete,
  revealed,
  showLabel,
  hideLabel,
  onToggle,
  onChange
}: {
  id: string;
  label: string;
  value: string;
  autoComplete: string;
  revealed: boolean;
  showLabel: string;
  hideLabel: string;
  onToggle: () => void;
  onChange: (value: string) => void;
}) {
  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      <div className={styles.passwordRow}>
        <input
          id={id}
          className={`${styles.input} ${styles.passwordInput}`}
          type={revealed ? "text" : "password"}
          name={id}
          autoComplete={autoComplete}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          required
        />
        <button
          type="button"
          className={styles.passwordToggle}
          onClick={onToggle}
          aria-controls={id}
          aria-label={revealed ? hideLabel : showLabel}
        >
          {revealed ? <EyeOff aria-hidden="true" className={styles.passwordIcon} /> : <Eye aria-hidden="true" className={styles.passwordIcon} />}
        </button>
      </div>
    </div>
  );
}
