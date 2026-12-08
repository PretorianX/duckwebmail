import { Navigate, Route, Routes } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { AuthProvider, RequireAuth, useAuth } from "./auth/AuthContext";
import LoginPage from "./routes/LoginPage";
import SignupPage from "./routes/SignupPage";
import PlusPage, { PlusReturnPage } from "./routes/PlusPage";
import AboutPage from "./routes/AboutPage";
import CalendarPage from "./routes/CalendarPage";
import ContactsPage from "./routes/ContactsPage";
import FiltersPage from "./routes/FiltersPage";
import MailPage from "./routes/MailPage";
import SettingsPage from "./routes/SettingsPage";
import { NotificationHost } from "./notifications/NotificationHost";

function HomeRedirect() {
  const { t } = useTranslation();
  const { activeAuth, rehydrating } = useAuth();
  if (rehydrating) {
    return (
      <div style={{ padding: 16, color: "var(--text-color)" }} aria-live="polite">
        {t("app.restoringSession")}
      </div>
    );
  }
  return <Navigate to={activeAuth ? "/mail" : "/login"} replace />;
}

export default function App() {
  return (
    <AuthProvider>
      <NotificationHost />
      <Routes>
        <Route path="/" element={<HomeRedirect />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignupPage />} />
        <Route path="/plus" element={<PlusPage />} />
        <Route path="/plus/return" element={<PlusReturnPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route
          path="/mail"
          element={
            <RequireAuth>
              <MailPage />
            </RequireAuth>
          }
        />
        <Route
          path="/calendar"
          element={
            <RequireAuth>
              <CalendarPage />
            </RequireAuth>
          }
        />
        <Route
          path="/contacts"
          element={
            <RequireAuth>
              <ContactsPage />
            </RequireAuth>
          }
        />
        <Route
          path="/filters"
          element={
            <RequireAuth>
              <FiltersPage />
            </RequireAuth>
          }
        />
        <Route path="*" element={<HomeRedirect />} />
      </Routes>
    </AuthProvider>
  );
}


