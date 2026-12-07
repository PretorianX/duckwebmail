import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronDown } from "lucide-react";

import styles from "./composeEditor.module.css";

export type AnchoredOption = {
  id: string;
  label: string;
  style?: CSSProperties;
  icon?: ReactNode;
  disabled?: boolean;
};

type Props = {
  label: string;
  menuLabel: string;
  title: string;
  options: AnchoredOption[];
  selectedId?: string;
  onSelect: (id: string) => void;
  iconOnly?: ReactNode;
};

function nextIndex(index: number, count: number, delta: number): number {
  if (count <= 0) return 0;
  return Math.min(count - 1, Math.max(0, index + delta));
}

export function AnchoredMenu({ label, menuLabel, title, options, selectedId, onSelect, iconOnly }: Props) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [box, setBox] = useState<{ top: number; left: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.id === selectedId)
  );

  const place = () => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const menuHeight = 240;
    const menuWidth = 220;
    let top = rect.bottom + 4;
    if (top + menuHeight > window.innerHeight) {
      top = Math.max(8, rect.top - menuHeight - 4);
    }
    let left = rect.left;
    if (left + menuWidth > window.innerWidth - 8) {
      left = Math.max(8, window.innerWidth - menuWidth - 8);
    }
    setBox({ top, left });
  };

  const openMenu = () => {
    setActiveIndex(selectedIndex);
    setOpen(true);
  };

  const closeMenu = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };

  const selectIndex = (index: number) => {
    const option = options[index];
    if (!option || option.disabled) return;
    onSelect(option.id);
    setOpen(false);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      event.stopPropagation();
      openMenu();
      return;
    }
    if (!open) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      setActiveIndex((index) => nextIndex(index, options.length, 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      setActiveIndex((index) => nextIndex(index, options.length, -1));
    } else if (event.key === "Home") {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setActiveIndex(Math.max(0, options.length - 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      selectIndex(activeIndex);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeMenu();
    }
  };

  useLayoutEffect(() => {
    if (!open) return;
    place();
    listRef.current?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const option = listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    if (option && typeof option.scrollIntoView === "function") {
      option.scrollIntoView({ block: "nearest" });
    }
  }, [activeIndex, open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (buttonRef.current?.contains(target) || listRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onResize = () => place();
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onResize, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onResize, true);
    };
  }, [open]);

  return (
    <div className={styles.anchor}>
      <button
        ref={buttonRef}
        type="button"
        className={iconOnly ? styles.toolButton : styles.pickerButton}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={title}
        title={title}
        onPointerDown={(e) => e.preventDefault()}
        onClick={() => (open ? closeMenu() : openMenu())}
        onKeyDown={onKeyDown}
      >
        {iconOnly ?? (
          <>
            <span className={styles.pickerButtonText}>{label}</span>
            <ChevronDown className={styles.pickerChevron} aria-hidden="true" />
          </>
        )}
      </button>
      {open
        ? createPortal(
            <div
              ref={listRef}
              className={styles.menu}
              style={box ? { top: box.top, left: box.left, width: 220 } : { width: 220 }}
              role="listbox"
              aria-label={menuLabel}
              aria-activedescendant={`${menuLabel}-opt-${activeIndex}`}
              tabIndex={0}
              onKeyDown={onKeyDown}
            >
              {options.map((option, index) => (
                <button
                  key={option.id || `empty-${index}`}
                  id={`${menuLabel}-opt-${index}`}
                  type="button"
                  role="option"
                  data-index={index}
                  aria-selected={option.id === selectedId}
                  disabled={option.disabled}
                  className={index === activeIndex ? styles.menuOptionActive : styles.menuOption}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => selectIndex(index)}
                >
                  <span className={styles.menuOptionText} style={option.style}>
                    {option.icon}
                    {option.label}
                  </span>
                </button>
              ))}
            </div>,
            document.body
          )
        : null}
    </div>
  );
}
