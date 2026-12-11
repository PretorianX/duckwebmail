import { useCallback } from "react";

import { useAuth } from "../auth/AuthContext";
import { decodeBasicUsername } from "./decodeBasicUsername";

export function useSignedInEmail(): { email: string | null; copyEmail: () => void } {
  const { activeAuth } = useAuth();
  const header = activeAuth?.authHeader;
  const email = typeof header === "string" ? decodeBasicUsername(header) : null;
  const copyEmail = useCallback(() => {
    if (!email) return;
    void globalThis.navigator?.clipboard?.writeText(email);
  }, [email]);
  return { email, copyEmail };
}
