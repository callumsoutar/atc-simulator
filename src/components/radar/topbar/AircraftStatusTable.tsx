import { memo, useMemo } from "react";
import styles from "./TopSystemBar.module.css";
import type { AircraftRow } from "./topbar.types";

type AircraftStatusTableProps = {
  rows: AircraftRow[];
  selectedCallsign?: string | null;
  className?: string;
};

const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(" ");

const AircraftStatusTable = ({ rows, selectedCallsign, className }: AircraftStatusTableProps) => {
  const renderedRows = useMemo(
    () =>
      rows.map((row) => {
        const selected = selectedCallsign === row.callsign;
        return (
          <div
            key={row.callsign}
            className={cx(styles.tableBodyRow, selected && styles.selectedRow)}
            data-callsign={row.callsign}
          >
            <div className={styles.tableCell}>{row.callsign}</div>
            <div className={styles.tableCell}>{row.rwyStar}</div>
            <div className={cx(styles.tableCell, styles.tableCellCenter)}>{row.ssr}</div>
            <div className={cx(styles.tableCell, styles.tableCellNum)}>
              {row.hdg.toString().padStart(3, "0")}
            </div>
            <div className={cx(styles.tableCell, styles.tableCellNum)}>{Math.round(row.alt)}</div>
            <div className={cx(styles.tableCell, styles.tableCellNum)}>{Math.round(row.speed)}</div>
            <div className={styles.tableCell}>{row.type}</div>
            <div className={styles.tableCell}>{row.dep}</div>
            <div className={styles.tableCell}>{row.dest}</div>
            <div className={cx(styles.tableCell, styles.tableCellNum)}>{row.eta}</div>
          </div>
        );
      }),
    [rows, selectedCallsign]
  );

  return (
    <div className={cx(styles.tableShell, className)}>
      <div className={styles.tableHeaderRow}>
        <div className={styles.tableHeaderCell}>Callsign</div>
        <div className={styles.tableHeaderCell}>RWY STAR</div>
        <div className={styles.tableHeaderCell}>SSR</div>
        <div className={styles.tableHeaderCell}>HDG</div>
        <div className={styles.tableHeaderCell}>ALT</div>
        <div className={styles.tableHeaderCell}>SPEED</div>
        <div className={styles.tableHeaderCell}>TYPE</div>
        <div className={styles.tableHeaderCell}>DEP</div>
        <div className={styles.tableHeaderCell}>DEST</div>
        <div className={styles.tableHeaderCell}>ETA</div>
      </div>
      <div className={styles.tableScroll}>{renderedRows}</div>
    </div>
  );
};

export default memo(AircraftStatusTable);
