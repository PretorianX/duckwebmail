import { Navigate, Route, Routes } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { AuthProvider, RequireAuth, useAuth } from "./auth/AuthContext";
import BackgroundServices from "./shared/BackgroundServices";
import LoginPage from "./routes/LoginPage";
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

function AuthenticatedApp() {
  return (
    <RequireAuth>
      <BackgroundServices>
        <Routes>
          <Route path="/mail" element={<MailPage />} />
          <Route path="/calendar" element={<CalendarPage />} />
          <Route path="/contacts" element={<ContactsPage />} />
          <Route path="/filters" element={<FiltersPage />} />
        </Routes>
      </BackgroundServices>
    </RequireAuth>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <NotificationHost />
      <Routes>
        <Route path="/" element={<HomeRedirect />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/*" element={<AuthenticatedApp />} />
      </Routes>
    </AuthProvider>
  );
}


