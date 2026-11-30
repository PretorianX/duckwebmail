import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";

import "./i18n/i18n";
import App from "./App";
import { LanguageProvider } from "./i18n/LanguageContext";
import { TimezoneProvider } from "./time/TimezoneContext";
import { ThemeProvider } from "./theme/ThemeContext";
import { DsThemeBridge } from "./theme/DsThemeBridge";
import GlobalStyle from "./theme/GlobalStyle";
import { applyBrandChrome } from "./shared/applyBrandChrome";
import "./shared/brandMark.css";

applyBrandChrome();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ThemeProvider>
      <DsThemeBridge>
        <LanguageProvider>
          <TimezoneProvider>
            <GlobalStyle />
            <BrowserRouter>
              <App />
            </BrowserRouter>
          </TimezoneProvider>
        </LanguageProvider>
      </DsThemeBridge>
    </ThemeProvider>
  </React.StrictMode>
);


