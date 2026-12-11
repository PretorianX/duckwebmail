import type { ReactNode } from "react";

import { AdSlot } from "./AdSlot";
import styles from "./adSlot.module.css";

type ModuleAdColumnProps = {
  children: ReactNode;
  storageLimitBytes?: number | null;
};

export function ModuleAdColumn({ children, storageLimitBytes = null }: ModuleAdColumnProps) {
  return (
    <div className={styles.moduleColumn}>
      <div className={styles.mobileSlot}>
        <AdSlot placement="mobile" storageLimitBytes={storageLimitBytes} />
      </div>
      <div className={styles.moduleBody}>{children}</div>
    </div>
  );
}
