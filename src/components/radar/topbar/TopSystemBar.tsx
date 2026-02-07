import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import AircraftStatusTable from "./AircraftStatusTable";
import TopStrip from "./TopStrip";
import styles from "./TopSystemBar.module.css";
import type { AircraftRow, TopStripState, TopbarToggleName } from "./topbar.types";

type TopSystemBarProps = {
  stripState: Omit<TopStripState, "zuluTime" | "localTime">;
  rows: AircraftRow[];
  selectedCallsign?: string | null;
  onToggle?: (name: TopbarToggleName, enabled: boolean) => void;
  controlPanel?: ReactNode;
  onHeightChange?: (heightPx: number) => void;
  className?: string;
};

const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(" ");

const formatZuluTime = (value: Date) => value.toISOString().slice(11, 19);

const formatLocalTime = (value: Date) =>
  value.toLocaleTimeString([], {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

const TopSystemBar = ({
  stripState,
  rows,
  selectedCallsign,
  onToggle,
  controlPanel,
  onHeightChange,
  className,
}: TopSystemBarProps) => {
  const [clock, setClock] = useState(() => new Date());
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [toggles, setToggles] = useState<Record<TopbarToggleName, boolean>>({
    runways: true,
    stars: true,
    waypoints: true,
    gameOptions: false,
  });

  useEffect(() => {
    const interval = window.setInterval(() => {
      setClock(new Date());
    }, 1000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!rootRef.current || !onHeightChange) return;
    const node = rootRef.current;
    const observer = new ResizeObserver((entries) => {
      const next = Math.ceil(entries[0]?.contentRect.height ?? node.getBoundingClientRect().height);
      onHeightChange(next);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [onHeightChange]);

  const fullStripState = useMemo<TopStripState>(
    () => ({
      ...stripState,
      zuluTime: formatZuluTime(clock),
      localTime: formatLocalTime(clock),
    }),
    [stripState, clock]
  );

  const handleToggle = (name: TopbarToggleName, enabled: boolean) => {
    setToggles((prev) => ({ ...prev, [name]: enabled }));
    onToggle?.(name, enabled);
  };

  return (
    <div ref={rootRef} className={cx(styles.topbar, className)}>
      <TopStrip state={fullStripState} toggles={toggles} onToggle={handleToggle} />
      <div className={styles.tableArea}>
        {controlPanel}
        <AircraftStatusTable rows={rows} selectedCallsign={selectedCallsign} />
      </div>
    </div>
  );
};

export default memo(TopSystemBar);
