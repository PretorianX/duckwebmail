import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";
import { useTranslation } from "react-i18next";

import { isAuthError, useAuth } from "../auth/AuthContext";
import ThemeToggle from "../theme/ThemeToggle";
import ProfileMenu from "../shared/ProfileMenu";
import { useMediaQuery } from "../shared/useMediaQuery";
import { getCopyrightHolder, getDeployEnv } from "../config/deployEnv";
import { BrandMark } from "../shared/BrandMark";
import styles from "./login.module.css";

function hasInitialHandoff(): boolean {
  if (typeof window === "undefined") return false;
  const handoff = new URLSearchParams(window.location.hash.replace(/^#/, "")).get("handoff")?.trim() ?? "";
  const handoffUrl = getDeployEnv("VITE_AUTH_HANDOFF_URL")?.trim() ?? "";
  return handoff.length > 0 && (handoffUrl.startsWith("/") || handoffUrl.startsWith("https://"));
}

function toUserFacingLoginError(err: unknown, t: (key: string, options?: Record<string, unknown>) => string): { message: string; focusPassword: boolean } {
  if (isAuthError(err)) {
    switch (err.kind) {
      case "invalid_credentials":
        return { message: t("login.errors.invalidCredentials"), focusPassword: true };
      case "network":
        return { message: t("login.errors.network"), focusPassword: false };
      case "server":
        return { message: t("login.errors.server"), focusPassword: false };
      case "unexpected":
      default:
        return { message: t("login.errors.unexpected"), focusPassword: false };
    }
  }
  return { message: t("login.errors.unexpected"), focusPassword: false };
}

export default function LoginPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { signIn, activeProfile, activeAuth, profiles, authByProfile, setActiveProfileId, rehydrating } = useAuth();
  const isMobile = useMediaQuery("(max-width: 880px)");
  const branding = getDeployEnv("VITE_LOGIN_BRANDING")?.trim();
  const brandingText = branding ? branding : t("login.brandingDefault");
  const tagline = getDeployEnv("VITE_LOGIN_TAGLINE")?.trim();
  const taglineText = tagline ? tagline : t("login.taglineDefault");
  const emailPlaceholder = getDeployEnv("VITE_LOGIN_EMAIL_PLACEHOLDER")?.trim();
  const emailPlaceholderText = emailPlaceholder ? emailPlaceholder : t("login.emailPlaceholder");
  const copyrightHolder = getCopyrightHolder();
  const singleProfile = profiles.length === 1;

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [handoffPending, setHandoffPending] = useState(() => hasInitialHandoff());

  const errorRef = useRef<HTMLDivElement | null>(null);
  const emailRef = useRef<HTMLInputElement | null>(null);
  const passwordRef = useRef<HTMLInputElement | null>(null);
  const handoffStartedRef = useRef(false);

  const anyAuthedProfile = useMemo(() => profiles.find((p) => !!authByProfile[p.id]) ?? null, [profiles, authByProfile]);

  useEffect(() => {
    if (!error) return;
    errorRef.current?.focus();
  }, [error]);

  useEffect(() => {
    if (rehydrating || activeAuth || handoffStartedRef.current) return;
    const rawHash = window.location.hash.replace(/^#/, "");
    const handoff = new URLSearchParams(rawHash).get("handoff")?.trim() ?? "";
    const handoffUrl = getDeployEnv("VITE_AUTH_HANDOFF_URL")?.trim() ?? "";
    if (!handoff || (!handoffUrl.startsWith("/") && !handoffUrl.startsWith("https://"))) {
      setHandoffPending(false);
      return;
    }

    handoffStartedRef.current = true;
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    setLoading(true);
    setError(null);

    let cancelled = false;
    let navigated = false;
    void (async () => {
      try {
        const res = await fetch(handoffUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ token: handoff })
        });
        if (cancelled) return;
        if (!res.ok) {
          setError(t("login.errors.unexpected"));
          setHandoffPending(false);
          return;
        }
        const data = (await res.json().catch(() => null)) as { email?: unknown; password?: unknown } | null;
        const email = typeof data?.email === "string" ? data.email.trim() : "";
        const password = typeof data?.password === "string" ? data.password : "";
        if (!email || !password) {
          if (!cancelled) {
            setError(t("login.errors.unexpected"));
            setHandoffPending(false);
          }
          return;
        }
        await signIn(email, password);
        if (!cancelled) {
          navigated = true;
          navigate("/mail", { replace: true });
        }
      } catch (err) {
        if (!cancelled) {
          const mapped = toUserFacingLoginError(err, t);
          setError(mapped.message);
          setHandoffPending(false);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
          if (!navigated) setHandoffPending(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [rehydrating, activeAuth, signIn, navigate, t]);

  if (rehydrating) {
    return (
      <div style={{ padding: 16, color: "var(--text-color)" }} aria-live="polite">
        {t("app.restoringSession")}
      </div>
    );
  }

  if (activeAuth) {
    return <Navigate to="/mail" replace />;
  }

  if (handoffPending) {
    return (
      <main className={styles.page}>
        <header className={styles.header}>
          <div className={styles.headerActions}>{isMobile ? null : <ThemeToggle />}</div>
        </header>

        <section className={styles.center}>
          <div className={styles.stack}>
            <div className={styles.card}>
              <div className={styles.branding}>
                <BrandMark size="lg" className={styles.brandingMark} />
                <div className={styles.brandingText}>{brandingText}</div>
              </div>
              <p className={styles.title} aria-live="polite">
                {t("login.signingIn")}
              </p>
            </div>
          </div>
        </section>

        <footer className={styles.footer}>© {new Date().getFullYear()} {copyrightHolder}</footer>
      </main>
    );
  }

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    const form = e.currentTarget;
    const email = (form.elements.namedItem("email") as HTMLInputElement).value;
    const password = (form.elements.namedItem("password") as HTMLInputElement).value;

    try {
      await signIn(email.trim(), password);
      navigate("/mail");
    } catch (err) {
      const mapped = toUserFacingLoginError(err, t);
      setError(mapped.message);
      if (mapped.focusPassword) {
        void Promise.resolve().then(() => {
          passwordRef.current?.focus();
          passwordRef.current?.select();
        });
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div className={styles.headerActions}>
          {anyAuthedProfile ? (
            <button
              type="button"
              className={styles.backToInbox}
              title={t("login.backToInbox")}
              onClick={() => {
                if (!activeAuth && anyAuthedProfile) setActiveProfileId(anyAuthedProfile.id);
                navigate("/mail");
              }}
            >
              {t("common.inbox")}
            </button>
          ) : null}
          {anyAuthedProfile ? <ProfileMenu /> : null}
          {isMobile ? null : <ThemeToggle />}
        </div>
      </header>

      <section className={styles.center}>
        <div className={styles.stack}>
          <div className={styles.branding}>
            <BrandMark size="lg" className={styles.brandingMark} />
            <div className={styles.brandingText}>{brandingText}</div>
          </div>

          <div className={styles.card}>
            <h1 className={styles.title}>
              {!singleProfile && activeAuth
                ? t("login.signInWithProfile", { name: activeProfile.name })
                : t("login.signIn")}
            </h1>

            <form className={styles.form} onSubmit={handleSubmit} aria-busy={loading}>
              {error && (
                <div ref={errorRef} className={styles.error} role="alert" aria-live="assertive" tabIndex={-1}>
                  {error}
                </div>
              )}

              <div className={styles.field}>
                <label className={styles.label} htmlFor="login-email">
                  {t("login.emailUsername")}
                </label>
                <input
                  ref={emailRef}
                  id="login-email"
                  className={styles.input}
                  type="text"
                  name="email"
                  autoComplete="username"
                  inputMode="email"
                  placeholder={emailPlaceholderText}
                  required
                />
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor="login-password">
                  {t("login.password")}
                </label>
                <div className={styles.passwordRow}>
                  <input
                    ref={passwordRef}
                    id="login-password"
                    className={`${styles.input} ${styles.passwordInput}`}
                    type={showPassword ? "text" : "password"}
                    name="password"
                    autoComplete="current-password"
                    required
                  />
                  <button
                    type="button"
                    className={styles.passwordToggle}
                    onClick={() => setShowPassword((p) => !p)}
                    aria-controls="login-password"
                    aria-label={t(showPassword ? "login.hidePassword" : "login.showPassword")}
                    disabled={loading}
                  >
                    {showPassword ? <EyeOff aria-hidden="true" className={styles.passwordIcon} /> : <Eye aria-hidden="true" className={styles.passwordIcon} />}
                  </button>
                </div>
              </div>

              <button className={styles.primaryButton} type="submit" disabled={loading}>
                {loading ? t("login.signingIn") : t("common.continue")}
              </button>
            </form>

            <p className={styles.subtitle}>
              <q>{taglineText}</q>
            </p>
          </div>
        </div>
      </section>

      <footer className={styles.footer}>© {new Date().getFullYear()} {copyrightHolder}</footer>
    </main>
  );
}


