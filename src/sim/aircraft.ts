import type { Aircraft } from "./types";
import {
  NM_TO_FEET,
  bearingDeg,
  clamp,
  degToRad,
  normalizeHeading,
  shortestAngleDiff,
  vecFromHeading,
} from "./utils";

export const MAX_TURN_RATE_DEG_PER_SEC = 3;
export const MAX_ACCEL_KTS_PER_SEC = 5;
export const MAX_CLIMB_FPM = 1500;
export const MAX_DESCENT_FPM = -1500;
const MAX_ILS_INTERCEPT_ANGLE_DEG = 60;
const LOCALIZER_CAPTURE_NM = 0.3;
const GLIDESLOPE_CAPTURE_NM = 12;

export const updateAircraft = (aircraft: Aircraft, dtSec: number) => {
  if (aircraft.ils) {
    const ils = aircraft.ils;
    const approachDir = normalizeHeading(ils.courseDeg + 180);
    const approachVec = vecFromHeading(approachDir);
    const rel = { x: aircraft.pos.x - ils.threshold.x, y: aircraft.pos.y - ils.threshold.y };
    const along = rel.x * approachVec.x + rel.y * approachVec.y;
    const perp = { x: -approachVec.y, y: approachVec.x };
    const cross = rel.x * perp.x + rel.y * perp.y;
    const clampedAlong = clamp(along, 0, ils.lengthNm);
    const interceptPoint = {
      x: ils.threshold.x + approachVec.x * clampedAlong,
      y: ils.threshold.y + approachVec.y * clampedAlong,
    };

    const interceptBearing = bearingDeg(aircraft.pos, interceptPoint);
    let interceptAngle = shortestAngleDiff(ils.courseDeg, interceptBearing);
    if (Math.abs(interceptAngle) > MAX_ILS_INTERCEPT_ANGLE_DEG) {
      interceptAngle = Math.sign(interceptAngle) * MAX_ILS_INTERCEPT_ANGLE_DEG;
    }

    let desiredHdg = normalizeHeading(ils.courseDeg + interceptAngle);
    const localizerCaptured = Math.abs(cross) <= LOCALIZER_CAPTURE_NM && along >= 0;
    if (localizerCaptured) {
      desiredHdg = ils.courseDeg;
    }

    const hdgDiff = shortestAngleDiff(aircraft.hdg, desiredHdg);
    if (Math.abs(hdgDiff) > MAX_ILS_INTERCEPT_ANGLE_DEG) {
      desiredHdg = normalizeHeading(
        aircraft.hdg + Math.sign(hdgDiff) * MAX_ILS_INTERCEPT_ANGLE_DEG
      );
    }

    aircraft.targetHdg = desiredHdg;

    if (localizerCaptured && along > 0 && along < GLIDESLOPE_CAPTURE_NM) {
      const glideAlt = along * NM_TO_FEET * Math.tan(degToRad(ils.glideslopeDeg));
      aircraft.targetAlt = Math.max(glideAlt, 0);
    }
  }

  const desiredHdg = aircraft.targetHdg ?? aircraft.hdg;
  const hdgDelta = shortestAngleDiff(aircraft.hdg, desiredHdg);
  const maxDelta = MAX_TURN_RATE_DEG_PER_SEC * dtSec;
  if (Math.abs(hdgDelta) <= maxDelta) {
    aircraft.hdg = normalizeHeading(desiredHdg);
  } else {
    aircraft.hdg = normalizeHeading(aircraft.hdg + Math.sign(hdgDelta) * maxDelta);
  }

  const desiredGs = aircraft.targetGs ?? aircraft.gs;
  const accel = MAX_ACCEL_KTS_PER_SEC * dtSec;
  if (Math.abs(desiredGs - aircraft.gs) <= accel) {
    aircraft.gs = desiredGs;
  } else {
    aircraft.gs += Math.sign(desiredGs - aircraft.gs) * accel;
  }

  if (aircraft.targetAlt !== null) {
    const altDiff = aircraft.targetAlt - aircraft.alt;
    if (Math.abs(altDiff) < 50) {
      aircraft.alt = aircraft.targetAlt;
      aircraft.targetAlt = null;
      aircraft.vs = 0;
    } else {
      aircraft.vs = clamp(altDiff, MAX_DESCENT_FPM, MAX_CLIMB_FPM);
    }
  } else if (aircraft.targetVs !== null) {
    aircraft.vs = clamp(aircraft.targetVs, MAX_DESCENT_FPM, MAX_CLIMB_FPM);
  } else {
    aircraft.vs = 0;
  }

  aircraft.alt += (aircraft.vs * dtSec) / 60;
  if (aircraft.alt < 0) aircraft.alt = 0;

  const distNm = (aircraft.gs * dtSec) / 3600;
  const rad = degToRad(aircraft.hdg);
  aircraft.pos.x += Math.sin(rad) * distNm;
  aircraft.pos.y += Math.cos(rad) * distNm;
};

export const isOnFinal = (aircraft: Aircraft, runwayHeading: number) => {
  const diff = Math.abs(shortestAngleDiff(aircraft.hdg, runwayHeading));
  return diff < 20;
};

export const bearingTo = (aircraft: Aircraft, target: { x: number; y: number }) =>
  bearingDeg(aircraft.pos, target);
