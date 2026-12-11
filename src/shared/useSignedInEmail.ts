import { useCallback } from "react";

import { useAuth } from "../auth/AuthContext";
import { decodeBasicUsername } from "./decodeBasicUsername";

export function useSignedInEmail(): { email: string | null; copyEmail: () => void } {
  const { activeAuth } = useAuth();
  const email = activeAuth ? decodeBasicUsername(activeAuth.authHeader) : null;
  const copyEmail = useCallback(() => {
    if (!email) return;
    void globalThis.navigator?.clipboard?.writeText(email);
  }, [email]);
  return { email, copyEmail };
}
