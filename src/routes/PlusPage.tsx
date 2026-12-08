import { useEffect, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Alert, Button, Card, Input } from "@pretorianx/mailduck-design-system";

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
import {
  ChoiceBlock,
  ChoiceLabel,
  ChoiceRow,
  FormStack,
  Frame,
  Lead,
  MailboxLine,
  Page,
  SubmitSlot,
  TextLink,
  Title
} from "./plusChrome";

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
      <Page>
        <Frame>
          <Card padding="lg">
            <Lead>{t("plus.notAelo")}</Lead>
          </Card>
        </Frame>
      </Page>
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
    <Page>
      <Frame>
        <Title>{t("plus.title")}</Title>
        <Lead>{t("plus.lead")}</Lead>
        <Card padding="lg">
          <FormStack onSubmit={handleSubmit} aria-busy={loading}>
            {error ? <Alert variant="error">{error}</Alert> : null}
            {locked ? (
              <MailboxLine>{locked}</MailboxLine>
            ) : (
              <MailboxFields localPart={localPart} domain={domain} onLocalPart={setLocalPart} onDomain={setDomain} />
            )}
            <Input id="plus-given" label={t("plus.givenName")} value={givenName} autoComplete="given-name" onChange={(event) => setGivenName(event.target.value)} required />
            <Input id="plus-surname" label={t("plus.surname")} value={surname} autoComplete="family-name" onChange={(event) => setSurname(event.target.value)} required />
            <Input id="plus-phone" label={t("plus.phone")} value={phone} autoComplete="tel" onChange={(event) => setPhone(event.target.value)} required />
            <Input
              id="plus-restoration"
              label={t("plus.restoration")}
              helperText={t("plus.restorationHelp")}
              value={restoration}
              autoComplete="email"
              onChange={(event) => setRestoration(event.target.value)}
              required
            />
            <ChoiceBlock>
              <ChoiceLabel id="plus-billing-label">{t("plus.billing")}</ChoiceLabel>
              <ChoiceRow role="group" aria-labelledby="plus-billing-label">
                <Button type="button" size="sm" variant={billing === "annual" ? "primary" : "secondary"} aria-pressed={billing === "annual"} onClick={() => setBilling("annual")}>
                  {t("plus.annual")}
                </Button>
                <Button type="button" size="sm" variant={billing === "monthly" ? "primary" : "secondary"} aria-pressed={billing === "monthly"} onClick={() => setBilling("monthly")}>
                  {t("plus.monthly")}
                </Button>
              </ChoiceRow>
            </ChoiceBlock>
            {locked ? null : (
              <>
                <Input id="plus-password" label={t("plus.password")} type="password" value={password} autoComplete="new-password" onChange={(event) => setPassword(event.target.value)} required />
                <Input id="plus-confirm" label={t("plus.confirmPassword")} type="password" value={confirm} autoComplete="new-password" onChange={(event) => setConfirm(event.target.value)} required />
              </>
            )}
            <SubmitSlot>
              <Button type="submit" size="lg" disabled={loading}>
                {loading ? t("plus.paying") : t("plus.pay")}
              </Button>
            </SubmitSlot>
          </FormStack>
        </Card>
        <TextLink to="/login">{t("plus.signIn")}</TextLink>
      </Frame>
    </Page>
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

  const paid = status === "paid";
  return (
    <Page>
      <Frame>
        <Title>{t("plus.title")}</Title>
        <Card padding="lg">
          <Alert variant={paid ? "success" : "info"}>{paid ? t("plus.paid", { mailbox }) : t("plus.pending")}</Alert>
        </Card>
        <TextLink to="/mail">{t("plus.openMail")}</TextLink>
      </Frame>
    </Page>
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
      <Input id="plus-local" label={t("plus.mailbox")} value={localPart} autoComplete="username" onChange={(event) => onLocalPart(event.target.value)} required />
      <ChoiceBlock>
        <ChoiceLabel id="plus-domain-label">{t("signup.domain")}</ChoiceLabel>
        <ChoiceRow role="group" aria-labelledby="plus-domain-label">
          {PUBLIC_MAILBOX_DOMAINS.map((option) => (
            <Button
              key={option}
              type="button"
              size="sm"
              variant={domain === option ? "primary" : "secondary"}
              aria-pressed={domain === option}
              onClick={() => onDomain(option)}
            >
              @{option}
            </Button>
          ))}
        </ChoiceRow>
      </ChoiceBlock>
    </>
  );
}
