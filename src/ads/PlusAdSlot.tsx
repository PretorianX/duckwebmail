import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  PLUS_ADS,
  PLUS_AD_ROTATE_MS,
  PLUS_PRICING_URL,
  nextPlusAdIndex,
  showsPlusHouseAd
} from "./plusAds";
import styles from "./plusAd.module.css";

type PlusAdSlotProps = {
  hostname?: string;
  placement?: "sidebar" | "mobile";
};

export function PlusAdSlot({ hostname, placement = "sidebar" }: PlusAdSlotProps) {
  const { t } = useTranslation();
  const host = hostname ?? window.location.hostname;
  const [index, setIndex] = useState(0);
  const visible = showsPlusHouseAd(host);

  useEffect(() => {
    if (!visible) return;
    const timer = window.setInterval(() => {
      setIndex((current) => nextPlusAdIndex(current));
    }, PLUS_AD_ROTATE_MS);
    return () => window.clearInterval(timer);
  }, [visible]);

  if (!visible) return null;

  const ad = PLUS_ADS[index] ?? PLUS_ADS[0];
  const placeClass = placement === "mobile" ? styles.mobile : styles.sidebar;

  return (
    <aside className={`${styles.slot} ${placeClass}`} aria-label={t("ads.label")} role="complementary">
      <p className={styles.label}>{t("ads.label")}</p>
      <a className={styles.link} href={PLUS_PRICING_URL} target="_blank" rel="noopener noreferrer">
        <span className={styles.title}>{t(ad.titleKey)}</span>
        <span className={styles.body}>{t(ad.bodyKey)}</span>
        <span className={styles.cta}>{t("ads.seePlus")}</span>
      </a>
      <div className={styles.dots} aria-hidden="true">
        {PLUS_ADS.map((item, dotIndex) => (
          <span key={item.id} className={dotIndex === index ? styles.dotActive : styles.dot} />
        ))}
      </div>
    </aside>
  );
}
