import { useEffect, useState } from "react";
import { Card } from "@pretorianx/mailduck-design-system";

import {
  readAdHideAboveQuotaBytes,
  readAdItems,
  readAdRotateMs,
  shouldHideAdForQuota
} from "./adConfig";
import styles from "./adSlot.module.css";

type AdSlotProps = {
  placement?: "sidebar" | "mobile";
  storageLimitBytes?: number | null;
};

export function AdSlot({ placement = "sidebar", storageLimitBytes = null }: AdSlotProps) {
  const items = readAdItems();
  const rotateMs = readAdRotateMs();
  const thresholdBytes = readAdHideAboveQuotaBytes();
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (items.length <= 1) return;
    const timer = window.setInterval(() => {
      setIndex((current) => (current + 1) % items.length);
    }, rotateMs);
    return () => window.clearInterval(timer);
  }, [items.length, rotateMs]);

  if (items.length === 0 || shouldHideAdForQuota(storageLimitBytes, thresholdBytes)) {
    return null;
  }

  const ad = items[index % items.length];
  const placeClass = placement === "mobile" ? styles.mobile : styles.sidebar;

  return (
    <aside className={placeClass} aria-label="Advertisement">
      <Card padding="sm" className={styles.card}>
        <a className={styles.link} href={ad.href} target="_blank" rel="noopener noreferrer">
          <span className={styles.title}>{ad.title}</span>
          <span className={styles.body}>{ad.body}</span>
        </a>
      </Card>
    </aside>
  );
}
