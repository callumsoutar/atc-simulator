import type { Aircraft, ILS, Procedures, Runway, Vec2 } from "../sim/types";
import {
  clamp,
  degToRad,
  normalizeHeading,
  shortestAngleDiff,
  vecFromHeading,
} from "../sim/utils";
import {
  MAX_ACCEL_KTS_PER_SEC,
  MAX_CLIMB_FPM,
  MAX_DESCENT_FPM,
  MAX_TURN_RATE_DEG_PER_SEC,
} from "../sim/aircraft";

export type ViewState = {
  center: Vec2;
  zoom: number;
  rangeNm: number;
  size: { width: number; height: number };
};

export type IntentPreview = {
  id: string;
  heading: number | null;
  speed: number | null;
  altitude: number | null;
};

export type MeasurementOverlay = {
  callsign: string;
  from: Vec2;
  to: Vec2;
  distanceNm: number;
  bearingDeg: number;
  headingDeg: number;
  speedKts: number;
  etaSec: number | null;
};

export type RadarOverlayOptions = {
  showRunways: boolean;
  showStars: boolean;
  showWaypoints: boolean;
};

export const createViewState = (): ViewState => ({
  center: { x: 0, y: 0 },
  zoom: 1,
  rangeNm: 60,
  size: { width: 800, height: 600 },
});

export const pixelsPerNm = (view: ViewState) => {
  const minDim = Math.min(view.size.width, view.size.height);
  return (minDim / (view.rangeNm * 2)) * view.zoom;
};

export const worldToScreen = (world: Vec2, view: ViewState) => {
  // World coordinates are in NM, +Y = north, +X = east.
  const scale = pixelsPerNm(view);
  const cx = view.size.width / 2;
  const cy = view.size.height / 2;
  const dx = (world.x - view.center.x) * scale;
  const dy = (world.y - view.center.y) * scale;
  return { x: cx + dx, y: cy - dy };
};

export const screenToWorld = (screen: Vec2, view: ViewState) => {
  const scale = pixelsPerNm(view);
  const cx = view.size.width / 2;
  const cy = view.size.height / 2;
  const dx = (screen.x - cx) / scale;
  const dy = (screen.y - cy) / scale;
  return { x: view.center.x + dx, y: view.center.y - dy };
};

const drawRunways = (ctx: CanvasRenderingContext2D, runways: Runway[], view: ViewState) => {
  ctx.save();
  ctx.strokeStyle = "rgba(220, 230, 245, 0.65)";
  ctx.lineWidth = 2;
  for (const runway of runways) {
    const start = worldToScreen(runway.threshold, view);
    const end = worldToScreen(runway.opposite, view);
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
    ctx.stroke();

    ctx.fillStyle = "rgba(220, 230, 245, 0.85)";
    ctx.font = "12px 'DIN Alternate', sans-serif";
    ctx.fillText(runway.id, start.x + 6, start.y - 6);
  }
  ctx.restore();
};

const drawLand = (ctx: CanvasRenderingContext2D, land: Vec2[][], view: ViewState) => {
  if (land.length === 0) return;
  ctx.save();
  ctx.fillStyle = "rgba(14, 16, 20, 0.55)";

  for (const ring of land) {
    if (ring.length < 3) continue;
    const start = worldToScreen(ring[0], view);
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    for (let i = 1; i < ring.length; i += 1) {
      const pt = worldToScreen(ring[i], view);
      ctx.lineTo(pt.x, pt.y);
    }
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
};

const drawCoastlines = (ctx: CanvasRenderingContext2D, coastlines: Vec2[][], view: ViewState) => {
  if (coastlines.length === 0) return;
  ctx.save();
  ctx.strokeStyle = "rgba(230, 238, 250, 0.65)";
  ctx.lineWidth = 1;
  for (const line of coastlines) {
    if (line.length < 2) continue;
    const start = worldToScreen(line[0], view);
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    for (let i = 1; i < line.length; i += 1) {
      const pt = worldToScreen(line[i], view);
      ctx.lineTo(pt.x, pt.y);
    }
    ctx.stroke();
  }
  ctx.restore();
};

const drawRangeRings = (ctx: CanvasRenderingContext2D, view: ViewState) => {
  const spacing = 5;
  const scale = pixelsPerNm(view);
  const maxRing = Math.ceil(view.rangeNm / spacing);
  const cx = view.size.width / 2;
  const cy = view.size.height / 2;

  ctx.save();
  ctx.strokeStyle = "rgba(220, 230, 245, 0.14)";
  ctx.lineWidth = 1;

  for (let i = 1; i <= maxRing; i += 1) {
    const radius = i * spacing * scale;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = "rgba(220, 230, 245, 0.4)";
    ctx.font = "11px 'DIN Alternate', sans-serif";
    ctx.fillText(`${i * spacing} NM`, cx + radius + 6, cy - 4);
  }

  ctx.restore();
};

// Center axes removed per scope style.

const drawAircraft = (
  ctx: CanvasRenderingContext2D,
  aircraft: Aircraft[],
  view: ViewState,
  selectedId: string | null,
  intentPreview: IntentPreview | null
) => {
  ctx.save();
  ctx.font = "12px 'DIN Alternate', sans-serif";
  const projectionMinutes = 1.5;

  const computeProjection = (ac: Aircraft, preview: IntentPreview | null) => {
    const targetHdg =
      preview?.heading ??
      (ac.targetHdg ?? null);
    const targetGs =
      preview?.speed ??
      (ac.targetGs ?? null);
    const targetAlt =
      preview?.altitude ??
      (ac.targetAlt ?? ac.assignedAlt ?? null);
    const altTarget =
      targetAlt !== null && Math.abs(targetAlt - ac.alt) >= 50 ? targetAlt : null;

    const needsProjection =
      (targetHdg !== null && Math.abs(shortestAngleDiff(ac.hdg, targetHdg)) > 1) ||
      (targetGs !== null && Math.abs(ac.gs - targetGs) > 1) ||
      (altTarget !== null && Math.abs(ac.alt - altTarget) > 20);

    if (!needsProjection) return null;

    let pos = { ...ac.pos };
    let hdg = ac.hdg;
    let gs = ac.gs;
    let alt = ac.alt;
    let marker: { pos: Vec2; heading: number; label: "TOC" | "TOD" } | null = null;
    const points: Vec2[] = [{ ...pos }];

    const dt = 1;
    const altDiff = altTarget !== null ? altTarget - ac.alt : 0;
    const maxRate =
      altDiff > 0 ? MAX_CLIMB_FPM : altDiff < 0 ? Math.abs(MAX_DESCENT_FPM) : 0;
    const timeToAlt =
      altTarget === null || maxRate === 0 ? 0 : (Math.abs(altDiff) / maxRate) * 60;
    const timeToHdg =
      targetHdg === null
        ? 0
        : Math.abs(shortestAngleDiff(ac.hdg, targetHdg)) / MAX_TURN_RATE_DEG_PER_SEC;
    const timeToSpd =
      targetGs === null ? 0 : Math.abs(targetGs - ac.gs) / MAX_ACCEL_KTS_PER_SEC;
    let maxTime = Math.max(240, timeToAlt, timeToHdg, timeToSpd) + 30;
    maxTime = Math.min(900, maxTime);

    const markerLabel: "TOC" | "TOD" | null =
      altTarget === null ? null : altTarget > ac.alt ? "TOC" : "TOD";

    for (let t = 0; t < maxTime; t += dt) {
      const prevPos = { ...pos };
      const prevAlt = alt;

      if (targetHdg !== null) {
        const hdgDelta = shortestAngleDiff(hdg, targetHdg);
        const maxDelta = MAX_TURN_RATE_DEG_PER_SEC * dt;
        if (Math.abs(hdgDelta) <= maxDelta) {
          hdg = normalizeHeading(targetHdg);
        } else {
          hdg = normalizeHeading(hdg + Math.sign(hdgDelta) * maxDelta);
        }
      }

      if (targetGs !== null) {
        const accel = MAX_ACCEL_KTS_PER_SEC * dt;
        if (Math.abs(targetGs - gs) <= accel) {
          gs = targetGs;
        } else {
          gs += Math.sign(targetGs - gs) * accel;
        }
      }

      let altCrossed = false;
      if (altTarget !== null) {
        const altDelta = altTarget - alt;
        if (Math.abs(altDelta) < 50) {
          alt = altTarget;
          altCrossed = true;
        } else {
          const vs = clamp(altDelta, MAX_DESCENT_FPM, MAX_CLIMB_FPM);
          const prevAlt = alt;
          alt += (vs * dt) / 60;
          if ((prevAlt - altTarget) * (alt - altTarget) <= 0) {
            altCrossed = true;
          }
        }
      }

      const distNm = (gs * dt) / 3600;
      const rad = degToRad(hdg);
      pos = {
        x: pos.x + Math.sin(rad) * distNm,
        y: pos.y + Math.cos(rad) * distNm,
      };

      points.push({ ...pos });

      if (!marker && altCrossed && altTarget !== null && markerLabel) {
        let markerPos = { ...pos };
        if (prevAlt !== alt && (altTarget - prevAlt) * (alt - prevAlt) >= 0) {
          const frac = (altTarget - prevAlt) / (alt - prevAlt);
          markerPos = {
            x: prevPos.x + (pos.x - prevPos.x) * frac,
            y: prevPos.y + (pos.y - prevPos.y) * frac,
          };
        }
        marker = { pos: markerPos, heading: hdg, label: markerLabel };
      }

      if (altTarget !== null && altCrossed && t > 1) {
        break;
      }

      const hdgDone = targetHdg === null || Math.abs(shortestAngleDiff(hdg, targetHdg)) < 1;
      const spdDone = targetGs === null || Math.abs(gs - targetGs) < 1;
      const altDone = altTarget === null || Math.abs(alt - altTarget) < 50;

      if (hdgDone && spdDone && altDone && t > 5) break;
    }

    return { points, marker };
  };

  for (const ac of aircraft) {
    const pos = worldToScreen(ac.pos, view);
    const isSelected = ac.id === selectedId;
    const color = isSelected ? "#a5ffb1" : "#6bff7a";

    const preview = isSelected && intentPreview?.id === ac.id ? intentPreview : null;
    const projection = isSelected ? computeProjection(ac, preview) : null;
    if (projection) {
      ctx.strokeStyle = "rgba(255, 219, 120, 0.85)";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([]);
      ctx.beginPath();
      const start = worldToScreen(projection.points[0], view);
      ctx.moveTo(start.x, start.y);
      for (let i = 1; i < projection.points.length; i += 1) {
        const pt = worldToScreen(projection.points[i], view);
        ctx.lineTo(pt.x, pt.y);
      }
      ctx.stroke();

      if (projection.marker) {
        const m = worldToScreen(projection.marker.pos, view);
        const dir = vecFromHeading(projection.marker.heading);
        const perp = { x: -dir.y, y: dir.x };
        const tick = 0.5;
        const a = worldToScreen(
          { x: projection.marker.pos.x + perp.x * tick, y: projection.marker.pos.y + perp.y * tick },
          view
        );
        const b = worldToScreen(
          { x: projection.marker.pos.x - perp.x * tick, y: projection.marker.pos.y - perp.y * tick },
          view
        );
        ctx.strokeStyle = "rgba(255, 219, 120, 0.98)";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();

        const labelOffset = 10;
        const labelPos = {
          x: m.x + perp.x * labelOffset,
          y: m.y - perp.y * labelOffset,
        };
        ctx.fillStyle = "rgba(255, 219, 120, 0.98)";
        ctx.font = "11px 'DIN Alternate', sans-serif";
        ctx.textBaseline = "middle";
        ctx.textAlign = "left";
        ctx.fillText(projection.marker.label, labelPos.x + 6, labelPos.y);
      }
    }

    if (ac.track.length > 1) {
      ctx.strokeStyle = "rgba(107, 255, 122, 0.4)";
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 6]);
      ctx.beginPath();
      const start = worldToScreen(ac.track[0], view);
      ctx.moveTo(start.x, start.y);
      for (let i = 1; i < ac.track.length; i += 1) {
        const pt = worldToScreen(ac.track[i], view);
        ctx.lineTo(pt.x, pt.y);
      }
      ctx.lineTo(pos.x, pos.y);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const vectorDistance = (ac.gs * projectionMinutes) / 60;
    if (!projection && vectorDistance > 0.1) {
      const vec = vecFromHeading(ac.hdg);
      const endWorld = {
        x: ac.pos.x + vec.x * vectorDistance,
        y: ac.pos.y + vec.y * vectorDistance,
      };
      const end = worldToScreen(endWorld, view);
      ctx.strokeStyle = "rgba(107, 255, 122, 0.75)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(pos.x, pos.y);
      ctx.lineTo(end.x, end.y);
      ctx.stroke();
    }

    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.5;

    const radius = 5;
    ctx.beginPath();
    for (let i = 0; i < 5; i += 1) {
      const angle = degToRad(ac.hdg + i * 72);
      const x = pos.x + Math.sin(angle) * radius;
      const y = pos.y - Math.cos(angle) * radius;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();

    const headingVec = vecFromHeading(ac.hdg);
    const trackEnd = worldToScreen(
      { x: ac.pos.x + headingVec.x * 1.5, y: ac.pos.y + headingVec.y * 1.5 },
      view
    );
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
    ctx.lineTo(trackEnd.x, trackEnd.y);
    ctx.stroke();

    // Data blocks are rendered in the HTML overlay for draggable positioning.
  }

  ctx.restore();
};

const drawIls = (
  ctx: CanvasRenderingContext2D,
  ilsList: ILS[],
  view: ViewState,
  activeRunwayId: string | null
) => {
  ctx.save();
  for (const ils of ilsList) {
    if (activeRunwayId && ils.runwayId !== activeRunwayId) continue;
    const isActive = activeRunwayId === ils.runwayId;
    ctx.strokeStyle = isActive ? "rgba(220, 230, 245, 0.75)" : "rgba(220, 230, 245, 0.35)";
    ctx.lineWidth = isActive ? 2 : 1;
    const start = worldToScreen(ils.threshold, view);
    const approachDir = (ils.courseDeg + 180) % 360;
    const approachVec = vecFromHeading(approachDir);
    const endWorld = {
      x: ils.threshold.x + approachVec.x * ils.lengthNm,
      y: ils.threshold.y + approachVec.y * ils.lengthNm,
    };
    const end = worldToScreen(endWorld, view);
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
    ctx.stroke();

    // Tick marks every 1 NM, longer at 5 and 10 NM.
    const perp = { x: -approachVec.y, y: approachVec.x };
    ctx.lineWidth = 1;
    for (let d = 1; d <= Math.floor(ils.lengthNm); d += 1) {
      const tickLen = d % 10 === 0 ? 0.45 : d % 5 === 0 ? 0.3 : 0.18;
      const centerWorld = {
        x: ils.threshold.x + approachVec.x * d,
        y: ils.threshold.y + approachVec.y * d,
      };
      const aWorld = {
        x: centerWorld.x + perp.x * tickLen,
        y: centerWorld.y + perp.y * tickLen,
      };
      const bWorld = {
        x: centerWorld.x - perp.x * tickLen,
        y: centerWorld.y - perp.y * tickLen,
      };
      const a = worldToScreen(aWorld, view);
      const b = worldToScreen(bWorld, view);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    ctx.fillStyle = isActive ? "rgba(220, 230, 245, 0.9)" : "rgba(220, 230, 245, 0.6)";
    ctx.font = "11px 'DIN Alternate', sans-serif";
    ctx.fillText(`ILS ${ils.runwayId}`, end.x + 6, end.y + 12);
  }
  ctx.restore();
};

const drawStars = (
  ctx: CanvasRenderingContext2D,
  procedures: Procedures,
  view: ViewState,
  visibleRunways: Set<string>
) => {
  ctx.save();
  ctx.lineWidth = 1;
  ctx.font = "11px 'DIN Alternate', sans-serif";
  ctx.setLineDash([]);
  for (const star of procedures.stars) {
    if (!visibleRunways.has(star.runwayId)) continue;
    const points = star.fixes
      .map((fixId) => procedures.fixes[fixId])
      .filter(Boolean)
      .map((fix) => worldToScreen(fix.pos, view));

    if (points.length < 2) continue;

    ctx.strokeStyle = "rgba(220, 230, 245, 0.35)";
    ctx.beginPath();
    points.forEach((pt, index) => {
      if (index === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.stroke();

  }
  ctx.restore();
};

const drawFixes = (
  ctx: CanvasRenderingContext2D,
  procedures: Procedures,
  view: ViewState,
  visibleRunways: Set<string>
) => {
  ctx.save();
  ctx.fillStyle = "rgba(220, 230, 245, 0.7)";
  ctx.font = "10px 'DIN Alternate', sans-serif";
  const fixIds = new Set<string>();
  procedures.stars.forEach((star) => {
    if (visibleRunways.has(star.runwayId)) {
      star.fixes.forEach((id) => fixIds.add(id));
    }
  });
  procedures.referenceFixes.forEach((id) => fixIds.add(id));

  for (const id of fixIds) {
    const fix = procedures.fixes[id];
    if (!fix) continue;
    const pos = worldToScreen(fix.pos, view);
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillText(fix.name, pos.x + 4, pos.y - 4);
  }
  ctx.restore();
};

// Mouse readout removed per scope style.

const formatEta = (etaSec: number | null) => {
  if (etaSec === null || !Number.isFinite(etaSec) || etaSec < 0) return "--:--";
  const rounded = Math.round(etaSec);
  const minutes = Math.floor(rounded / 60);
  const seconds = rounded % 60;
  return `${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;
};

const drawMeasurement = (
  ctx: CanvasRenderingContext2D,
  view: ViewState,
  measure: MeasurementOverlay | null
) => {
  if (!measure) return;

  const start = worldToScreen(measure.from, view);
  const end = worldToScreen(measure.to, view);

  ctx.save();
  ctx.strokeStyle = "rgba(255, 219, 120, 0.95)";
  ctx.lineWidth = 1.4;
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(start.x, start.y);
  ctx.lineTo(end.x, end.y);
  ctx.stroke();

  ctx.fillStyle = "rgba(255, 219, 120, 0.95)";
  ctx.beginPath();
  ctx.arc(end.x, end.y, 2.5, 0, Math.PI * 2);
  ctx.fill();

  const info = `${measure.callsign}  BRG ${Math.round(measure.bearingDeg)
    .toString()
    .padStart(3, "0")}  HDG ${Math.round(measure.headingDeg)
    .toString()
    .padStart(3, "0")}  DME ${measure.distanceNm.toFixed(1)} NM  ETA ${formatEta(
    measure.etaSec
  )} @ ${Math.round(measure.speedKts)}KT`;

  ctx.font = "11px 'OCR A Extended', 'IBM Plex Mono', monospace";
  const textWidth = ctx.measureText(info).width;
  const paddingX = 8;
  const paddingY = 5;
  const boxX = end.x + 10;
  const boxY = end.y - 22;
  ctx.fillStyle = "rgba(3, 5, 8, 0.86)";
  ctx.fillRect(boxX, boxY, textWidth + paddingX * 2, 22);
  ctx.strokeStyle = "rgba(255, 219, 120, 0.6)";
  ctx.lineWidth = 1;
  ctx.strokeRect(boxX, boxY, textWidth + paddingX * 2, 22);
  ctx.fillStyle = "rgba(255, 219, 120, 0.98)";
  ctx.textBaseline = "middle";
  ctx.fillText(info, boxX + paddingX, boxY + 11);
  ctx.restore();
};

export const renderRadar = (
  ctx: CanvasRenderingContext2D,
  world: { aircraft: Aircraft[]; runways: Runway[] },
  view: ViewState,
  selectedId: string | null,
  mouseWorld: Vec2 | null,
  procedures: Procedures,
  activeRunwayId: string | null,
  visibleStarRunways: Set<string>,
  intentPreview: IntentPreview | null,
  measure: MeasurementOverlay | null,
  overlays?: RadarOverlayOptions
) => {
  const settings: RadarOverlayOptions = overlays ?? {
    showRunways: true,
    showStars: true,
    showWaypoints: true,
  };
  ctx.clearRect(0, 0, view.size.width, view.size.height);
  drawLand(ctx, procedures.land, view);
  drawCoastlines(ctx, procedures.coastlines, view);
  if (settings.showStars) {
    drawStars(ctx, procedures, view, visibleStarRunways);
  }
  if (settings.showWaypoints) {
    drawFixes(ctx, procedures, view, visibleStarRunways);
  }
  if (settings.showRunways) {
    drawRunways(ctx, world.runways, view);
    drawIls(ctx, procedures.ils, view, activeRunwayId);
  }
  drawAircraft(ctx, world.aircraft, view, selectedId, intentPreview);
  drawMeasurement(ctx, view, measure);
};
