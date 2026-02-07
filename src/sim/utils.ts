import type { Vec2 } from "./types";

export const NM_TO_FEET = 6076.12;

export const degToRad = (deg: number) => (deg * Math.PI) / 180;
export const radToDeg = (rad: number) => (rad * 180) / Math.PI;

export const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

export const quantize = (value: number, step: number) =>
  Math.round(value / step) * step;

export const normalizeHeading = (deg: number) => {
  let normalized = deg % 360;
  if (normalized < 0) normalized += 360;
  return normalized;
};

export const shortestAngleDiff = (fromDeg: number, toDeg: number) => {
  const diff = normalizeHeading(toDeg) - normalizeHeading(fromDeg);
  if (diff > 180) return diff - 360;
  if (diff < -180) return diff + 360;
  return diff;
};

export const distanceNm = (a: Vec2, b: Vec2) => {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
};

export const bearingDeg = (from: Vec2, to: Vec2) => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const angle = radToDeg(Math.atan2(dx, dy));
  return normalizeHeading(angle);
};

export const vecFromHeading = (headingDeg: number) => {
  const rad = degToRad(headingDeg);
  return { x: Math.sin(rad), y: Math.cos(rad) } as Vec2;
};

export const addVec = (a: Vec2, b: Vec2) => ({ x: a.x + b.x, y: a.y + b.y });
export const scaleVec = (a: Vec2, s: number) => ({ x: a.x * s, y: a.y * s });
