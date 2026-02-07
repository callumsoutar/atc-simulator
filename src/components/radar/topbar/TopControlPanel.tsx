import { memo, useState } from "react";
import styles from "./TopSystemBar.module.css";

type RunwayLike = {
  id: string;
};

type TopControlPanelProps = {
  runways: RunwayLike[];
  activeRunwayId: string | null;
  onRunwayChange: (runwayId: string) => void;
  starVisibility: Record<string, boolean>;
  onToggleStarVisibility: (runwayId: string, next: boolean) => void;
  selectedCallsign: string | null;
  editHeading: number | null;
  editAltitude: number | null;
  editSpeed: number | null;
  onAdjustHeading: (delta: number) => void;
  onAdjustAltitude: (delta: number) => void;
  onAdjustSpeed: (delta: number) => void;
  onEditHeadingChange: (value: number) => void;
  onEditAltitudeChange: (value: number) => void;
  onEditSpeedChange: (value: number) => void;
  onSaveEdits: () => void;
  onUndoEdits: () => void;
  onClearIls: () => void;
  directFix: string;
  onDirectFixChange: (value: string) => void;
  onDirectGo: () => void;
  measureEnabled: boolean;
  onToggleMeasure: () => void;
  isListening: boolean;
  onStartVoice: () => void;
  onStopVoice: () => void;
  voiceText: string;
  voiceError: string | null;
  command: string;
  commandPlaceholder: string;
  onCommandChange: (value: string) => void;
  onCommandSubmit: () => void;
  log: string[];
};

const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(" ");

const TopControlPanel = ({
  runways,
  activeRunwayId,
  onRunwayChange,
  starVisibility,
  onToggleStarVisibility,
  selectedCallsign,
  editHeading,
  editAltitude,
  editSpeed,
  onAdjustHeading,
  onAdjustAltitude,
  onAdjustSpeed,
  onEditHeadingChange,
  onEditAltitudeChange,
  onEditSpeedChange,
  onSaveEdits,
  onUndoEdits,
  onClearIls,
  directFix,
  onDirectFixChange,
  onDirectGo,
  measureEnabled,
  onToggleMeasure,
  isListening,
  onStartVoice,
  onStopVoice,
  voiceText,
  voiceError,
  command,
  commandPlaceholder,
  onCommandChange,
  onCommandSubmit,
  log,
}: TopControlPanelProps) => {
  const [opsOpen, setOpsOpen] = useState(false);
  const latestLog = log[0] ?? "No transmissions.";

  return (
    <div className={styles.controlsShell}>
      <div className={styles.compactRows}>
        <div className={styles.inlineControlsRow}>
          <div className={styles.opsAnchor}>
            <button
              type="button"
              className={cx(styles.compactBtn, opsOpen && styles.compactBtnActive)}
              onClick={() => setOpsOpen((prev) => !prev)}
            >
              RWY / STAR
            </button>
            {opsOpen && (
              <div className={styles.opsPopover}>
                <div className={styles.sectionTitle}>Duty Runway</div>
                <div className={styles.runwayRow}>
                  {runways.map((runway) => (
                    <button
                      key={runway.id}
                      type="button"
                      className={cx(
                        styles.compactBtn,
                        activeRunwayId === runway.id && styles.compactBtnActive
                      )}
                      onClick={() => onRunwayChange(runway.id)}
                    >
                      {runway.id}
                    </button>
                  ))}
                </div>
                <div className={styles.checkboxRows}>
                  {runways.map((runway) => (
                    <label key={`star-${runway.id}`} className={styles.checkboxLabel}>
                      <input
                        type="checkbox"
                        checked={starVisibility[runway.id] ?? false}
                        onChange={(event) => onToggleStarVisibility(runway.id, event.target.checked)}
                      />
                      STAR {runway.id}
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>

          <span className={styles.pillTag}>{selectedCallsign ?? "NO SEL"}</span>

          <div className={styles.valueControlInline}>
            <span>HDG</span>
            <button type="button" className={styles.stepBtnTiny} onClick={() => onAdjustHeading(-10)}>
              -
            </button>
            <input
              className={styles.compactInput}
              type="number"
              step={10}
              value={editHeading === null ? "" : editHeading}
              onChange={(event) => onEditHeadingChange(Number(event.target.value))}
              disabled={!selectedCallsign}
            />
            <button type="button" className={styles.stepBtnTiny} onClick={() => onAdjustHeading(10)}>
              +
            </button>
          </div>

          <div className={styles.valueControlInline}>
            <span>ALT</span>
            <button type="button" className={styles.stepBtnTiny} onClick={() => onAdjustAltitude(-1000)}>
              -
            </button>
            <input
              className={styles.compactInput}
              type="number"
              step={1000}
              value={editAltitude === null ? "" : editAltitude}
              onChange={(event) => onEditAltitudeChange(Number(event.target.value))}
              disabled={!selectedCallsign}
            />
            <button type="button" className={styles.stepBtnTiny} onClick={() => onAdjustAltitude(1000)}>
              +
            </button>
          </div>

          <div className={styles.valueControlInline}>
            <span>SPD</span>
            <button type="button" className={styles.stepBtnTiny} onClick={() => onAdjustSpeed(-5)}>
              -
            </button>
            <input
              className={styles.compactInput}
              type="number"
              step={5}
              value={editSpeed === null ? "" : editSpeed}
              onChange={(event) => onEditSpeedChange(Number(event.target.value))}
              disabled={!selectedCallsign}
            />
            <button type="button" className={styles.stepBtnTiny} onClick={() => onAdjustSpeed(5)}>
              +
            </button>
          </div>

          <button type="button" className={styles.compactBtnActive} onClick={onSaveEdits}>
            SAVE
          </button>
          <button type="button" className={styles.compactBtn} onClick={onUndoEdits}>
            UNDO
          </button>
          <button type="button" className={styles.compactBtn} onClick={onClearIls}>
            CLR ILS
          </button>
          <button
            type="button"
            className={cx(styles.compactBtn, measureEnabled && styles.compactBtnActive)}
            onClick={onToggleMeasure}
          >
            RULER
          </button>
        </div>

        <div className={styles.inlineControlsRow}>
          <div className={styles.directInline}>
            <span>DCT</span>
            <input
              className={styles.compactInput}
              type="text"
              value={directFix}
              placeholder="FIX"
              onChange={(event) => onDirectFixChange(event.target.value)}
              disabled={!selectedCallsign}
            />
            <button type="button" className={styles.compactBtnActive} onClick={onDirectGo}>
              GO
            </button>
          </div>

          {!isListening ? (
            <button type="button" className={styles.compactBtnActive} onClick={onStartVoice}>
              VOICE
            </button>
          ) : (
            <button type="button" className={styles.compactBtn} onClick={onStopVoice}>
              STOP
            </button>
          )}
          <span className={styles.metaText}>{isListening ? "Listening..." : "Idle"}</span>

          <div className={styles.commandInline}>
            <input
              className={styles.commandInputCompact}
              value={command}
              placeholder={commandPlaceholder}
              onChange={(event) => onCommandChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") onCommandSubmit();
              }}
            />
            <button type="button" className={styles.compactBtnActive} onClick={onCommandSubmit}>
              TX
            </button>
          </div>

          <div className={styles.lastLog} title={latestLog}>
            {latestLog}
          </div>
        </div>

        {(voiceText || voiceError) && (
          <div className={styles.inlineStatusRow}>
            {voiceText && <div className={styles.metaText}>“{voiceText}”</div>}
            {voiceError && <div className={styles.errorText}>{voiceError}</div>}
          </div>
        )}
      </div>
    </div>
  );
};

export default memo(TopControlPanel);
