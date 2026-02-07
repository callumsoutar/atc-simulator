import { memo, type ReactNode } from "react";
import styles from "./TopSystemBar.module.css";
import type { TopStripState, TopbarToggleName } from "./topbar.types";

type ToggleMap = Record<TopbarToggleName, boolean>;

type TopStripProps = {
  state: TopStripState;
  toggles: ToggleMap;
  onToggle: (name: TopbarToggleName, next: boolean) => void;
  className?: string;
};

const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(" ");

const IconMenu = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
    <path d="M4 7H20M4 12H20M4 17H20" stroke="currentColor" strokeWidth="1.8" />
  </svg>
);

const IconRunway = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
    <path d="M12 3V21M8 7L12 3L16 7M8 17L12 21L16 17" stroke="currentColor" strokeWidth="1.7" />
  </svg>
);

const IconStar = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
    <path d="M12 3L14.6 8.4L20.5 9.2L16.2 13.3L17.3 19.1L12 16.2L6.7 19.1L7.8 13.3L3.5 9.2L9.4 8.4L12 3Z" stroke="currentColor" strokeWidth="1.5" />
  </svg>
);

const IconFix = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
    <circle cx="12" cy="12" r="2.6" stroke="currentColor" strokeWidth="1.6" />
    <path d="M12 3V7M12 17V21M3 12H7M17 12H21" stroke="currentColor" strokeWidth="1.6" />
  </svg>
);

const IconSettings = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden>
    <path d="M12 8.3A3.7 3.7 0 1 0 12 15.7A3.7 3.7 0 1 0 12 8.3Z" stroke="currentColor" strokeWidth="1.6" />
    <path d="M19.4 15L21 12L19.4 9L16.5 9L15 6.5L12 5L9 6.5L7.5 9L4.6 9L3 12L4.6 15L7.5 15L9 17.5L12 19L15 17.5L16.5 15L19.4 15Z" stroke="currentColor" strokeWidth="1.4" />
  </svg>
);

const ToggleButton = ({
  label,
  active,
  onClick,
  children,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) => (
  <button
    type="button"
    title={label}
    aria-label={label}
    aria-pressed={active}
    onClick={onClick}
    className={cx(styles.iconButton, active && styles.iconButtonActive)}
  >
    {children}
  </button>
);

const TopStrip = ({ state, toggles, onToggle, className }: TopStripProps) => {
  return (
    <div className={cx(styles.topStrip, className)}>
      <div className={styles.stripCluster}>
        <button type="button" title="Menu" aria-label="Menu" className={styles.iconButton}>
          <IconMenu />
        </button>
        <div className={cx(styles.segment, styles.brandSegment)}>ATC SIM</div>
        <div className={cx(styles.segment, styles.facilitySegment)}>{state.facilityLabel}</div>
      </div>

      <div className={styles.stripCluster}>
        <div className={styles.segment}>{state.txFrequency}</div>
        <div className={cx(styles.segment, styles.tinySegment)}>Z</div>
        <div className={styles.segment}>{state.rxFrequency ?? "---.---"}</div>
        <div className={styles.segment}>OPEN SCT</div>
        <div className={styles.segment}>{state.zuluTime}</div>
        <div className={styles.segment}>{state.localTime}</div>
        <div className={cx(styles.segment, styles.tinySegment)}>QSET</div>
        <ToggleButton
          label="Toggle Runways"
          active={toggles.runways}
          onClick={() => onToggle("runways", !toggles.runways)}
        >
          <IconRunway />
        </ToggleButton>
        <ToggleButton
          label="Toggle STARs"
          active={toggles.stars}
          onClick={() => onToggle("stars", !toggles.stars)}
        >
          <IconStar />
        </ToggleButton>
        <ToggleButton
          label="Toggle Waypoints"
          active={toggles.waypoints}
          onClick={() => onToggle("waypoints", !toggles.waypoints)}
        >
          <IconFix />
        </ToggleButton>
        <ToggleButton
          label="Game Options"
          active={toggles.gameOptions}
          onClick={() => onToggle("gameOptions", !toggles.gameOptions)}
        >
          <IconSettings />
        </ToggleButton>
      </div>

      <div className={styles.stripCluster}>
        <div className={cx(styles.segment, styles.metarSegment)} title={state.metarText}>
          {state.metarText}
        </div>
        <div className={cx(styles.segment, styles.metarLabel)}>Metars</div>
      </div>
    </div>
  );
};

export default memo(TopStrip);
