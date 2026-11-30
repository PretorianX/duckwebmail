import { useEffect, useMemo, useRef, useState } from "react";
import styled, { keyframes } from "styled-components";
import { useTranslation } from "react-i18next";

import { sanitizeEmailHtml } from "./sanitizeEmailHtml";

function normalizePlainTextForDisplay(value: string): string {
  const hasLiteralEscapes = value.includes("\\r") || value.includes("\\n");
  const step1 = hasLiteralEscapes
    ? value.replaceAll("\\r\\n", "\n").replaceAll("\\n", "\n").replaceAll("\\r", "\n")
    : value;
  return step1.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
}

function looksLikeHtmlMarkup(value: string): boolean {
  return /<\/?[a-zA-Z][\s\S]*?>/.test(value);
}

const spin = keyframes`
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
`;

const EmailContainer = styled.div`
  all: initial;
  display: block;
  border-radius: 8px;
  overflow: hidden;
  position: relative;

  & {
    font-family: Arial, sans-serif;
    line-height: 1.6;
    color: #333;
  }

  & iframe {
    width: 100%;
    border: none;
    background: white;
  }

  & .plain-text {
    white-space: pre-wrap;
    word-break: break-word;
    padding: 15px;
    background: white;
    color: #333;
  }

  & a {
    color: #0066cc;
    text-decoration: underline;
  }

  & img {
    max-width: 100%;
    height: auto;
  }
`;

const LoadingOverlay = styled.div`
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: white;
  min-height: 80px;
`;

const Spinner = styled.div`
  width: 24px;
  height: 24px;
  border: 3px solid rgba(var(--accent-rgb), 0.25);
  border-top-color: var(--accent-color);
  border-radius: 50%;
  animation: ${spin} 0.8s linear infinite;
`;

const ImageGate = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 12px;
  margin-bottom: 8px;
  border: 1px solid var(--border-color);
  border-radius: 10px;
  background: rgba(var(--accent-rgb), 0.06);
  font-family: ${({ theme }) => theme.typography?.fontFamily?.sans ?? "system-ui, sans-serif"};
  font-size: 0.9rem;
  color: var(--text-color);
`;

const ImageGateButton = styled.button`
  border: 1px solid var(--border-color);
  background: var(--card-background);
  color: var(--text-color);
  border-radius: 8px;
  padding: 6px 10px;
  font-weight: 700;
  cursor: pointer;
`;

export default function SafeEmailViewer({
  htmlContent,
  textContent,
  className
}: {
  htmlContent: string;
  textContent: string;
  className?: string;
}) {
  const { t } = useTranslation();
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [allowRemoteImages, setAllowRemoteImages] = useState(false);

  const hasRemoteImages = useMemo(() => {
    // Match img tags with src or srcset containing http(s): or protocol-relative // URLs
    return /<img\b[^>]*\b(src|srcset)\s*=\s*["']?(https?:)?\/\//i.test(htmlContent || "");
  }, [htmlContent]);

  const sanitizedHtml = useMemo(() => {
    return sanitizeEmailHtml(htmlContent || "", { allowRemoteImages });
  }, [allowRemoteImages, htmlContent]);

  const normalizedText = useMemo(() => normalizePlainTextForDisplay(textContent || ""), [textContent]);
  const normalizedHtmlAsText = useMemo(() => normalizePlainTextForDisplay(sanitizedHtml || ""), [sanitizedHtml]);

  const srcDoc = useMemo(() => {
    if (!sanitizedHtml) return "";
    if (!looksLikeHtmlMarkup(sanitizedHtml)) return "";
    return `<!doctype html><html><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><base target="_blank" /><style>body{font-family:Arial,sans-serif;line-height:1.6;color:#333;margin:0;padding:15px}img{max-width:100%;height:auto}</style></head><body>${sanitizedHtml}</body></html>`;
  }, [sanitizedHtml]);

  const adjustHeight = () => {
    const iframe = iframeRef.current;
    if (!iframe) return;
    const doc = iframe.contentDocument;
    if (!doc?.body || !doc.documentElement) return;
    const height = Math.max(doc.body.scrollHeight, doc.documentElement.scrollHeight);
    iframe.style.height = `${height}px`;
  };

  useEffect(() => {
    setIsLoading(true);
    adjustHeight();
    window.addEventListener("resize", adjustHeight);
    return () => window.removeEventListener("resize", adjustHeight);
  }, [srcDoc]);

  const handleLoad = () => {
    adjustHeight();
    setIsLoading(false);
  };

  if (srcDoc) {
    return (
      <EmailContainer className={className}>
        {hasRemoteImages && !allowRemoteImages ? (
          <ImageGate>
            <span>{t("mail.remoteImagesBlocked")}</span>
            <ImageGateButton type="button" onClick={() => setAllowRemoteImages(true)}>
              {t("mail.showImages")}
            </ImageGateButton>
          </ImageGate>
        ) : null}
        {isLoading && (
          <LoadingOverlay>
            <Spinner />
          </LoadingOverlay>
        )}
        <iframe
          ref={iframeRef}
          title={t("mail.emailContent")}
          sandbox="allow-same-origin allow-popups"
          srcDoc={srcDoc}
          onLoad={handleLoad}
        />
      </EmailContainer>
    );
  }

  return (
    <EmailContainer className={className}>
      <div className="plain-text">{normalizedText || normalizedHtmlAsText || t("mail.noContentAvailable")}</div>
    </EmailContainer>
  );
}
