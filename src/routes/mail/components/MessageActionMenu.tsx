import { useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import styles from "../../mail.module.css";

type MenuProps = { anchor: HTMLButtonElement; onClose: () => void; children: ReactNode };

export function MessageActionMenu({ anchor, onClose, children }: MenuProps) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const menu = ref.current!;
    if (!anchor.isConnected) {
      onClose();
      return;
    }
    const rect = anchor.getBoundingClientRect();
    const below = window.innerHeight - rect.bottom - 12;
    const above = rect.top - 12;
    const flip = below < menu.scrollHeight && above > below;
    menu.style.maxHeight = Math.max(0, flip ? above : below) + "px";
    menu.style.left =
      Math.max(8, Math.min(rect.right - menu.offsetWidth, window.innerWidth - menu.offsetWidth - 8)) + "px";
    menu.style.top = (flip ? rect.top - menu.offsetHeight - 4 : rect.bottom + 4) + "px";
    menu.querySelector<HTMLButtonElement>("button:enabled")?.focus({ preventScroll: true });

    function dismiss(event: Event) {
      if (event.target instanceof Node && (menu.contains(event.target) || anchor.contains(event.target))) return;
      onClose();
    }
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("focusin", dismiss);
    document.addEventListener("scroll", dismiss, true);
    window.addEventListener("resize", onClose);
    return () => {
      document.removeEventListener("pointerdown", dismiss, true);
      document.removeEventListener("focusin", dismiss);
      document.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("resize", onClose);
      if (menu.contains(document.activeElement)) anchor.focus({ preventScroll: true });
    };
  }, [anchor, onClose]);

  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label={t("mail.messageActions")}
      className={styles.messageActionMenu}
      onKeyDown={(event) => {
        const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled"));
        const index = items.indexOf(document.activeElement as HTMLButtonElement);
        if (event.key === "Tab") {
          onClose();
          return;
        }
        if (event.key === "Escape") {
          event.stopPropagation();
          event.preventDefault();
          onClose();
          return;
        }
        const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: items.length - 1 }[event.key];
        if (typeof next === "number") {
          event.preventDefault();
          items[(next + items.length) % items.length]?.focus();
        }
      }}
    >
      {children}
    </div>,
    document.body
  );
}
