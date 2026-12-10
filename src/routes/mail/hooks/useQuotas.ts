import { useCallback, useEffect, useRef, useState } from "react";
import { getQuotas, type JmapQuota } from "../../../jmap/quota";

const SILENT_QUOTA_INTERVAL_MS = 10_000;

type Auth = {
  session: { apiUrl: string };
  authHeader: string;
  accountId: string;
} | null;

export function useQuotas(auth: Auth) {
  const [quotaLoading, setQuotaLoading] = useState(false);
  const [quotaError, setQuotaError] = useState<string | null>(null);
  const [quotas, setQuotas] = useState<JmapQuota[]>([]);

  const silentAtRef = useRef(0);

  const loadQuotas = useCallback(async (opts?: { force?: boolean; silent?: boolean }) => {
    if (!auth) return;
    const silent = opts?.silent === true;
    if (!silent) {
      setQuotaError(null);
      setQuotaLoading(true);
    }
    try {
      const res = await getQuotas({
        apiUrl: auth.session.apiUrl,
        authHeader: auth.authHeader,
        accountId: auth.accountId,
        force: opts?.force
      });
      setQuotas(res.quotas);
      if (silent) setQuotaError(null);
    } catch (err) {
      if (silent) return;
      console.log("[Quota] Failed to load quotas:", err instanceof Error ? err.message : err);
      setQuotaError(err instanceof Error ? err.message : "Failed to load quotas");
      setQuotas([]);
    } finally {
      if (!silent) setQuotaLoading(false);
    }
  }, [auth]);

  const refreshQuotasSilent = useCallback(() => {
    if (!auth) return;
    const now = Date.now();
    if (now - silentAtRef.current < SILENT_QUOTA_INTERVAL_MS) return;
    silentAtRef.current = now;
    void loadQuotas({ force: true, silent: true });
  }, [auth, loadQuotas]);

  useEffect(() => {
    silentAtRef.current = 0;
  }, [auth?.accountId, auth?.session.apiUrl]);

  useEffect(() => {
    void loadQuotas();
  }, [loadQuotas]);

  return {
    quotas,
    quotaLoading,
    quotaError,
    loadQuotas,
    refreshQuotasSilent
  };
}

