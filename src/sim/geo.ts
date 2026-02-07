import type { LatLon, Vec2 } from "./types";

export const dmsToDecimal = (
  degrees: number,
  minutes: number,
  seconds: number,
  hemisphere: "N" | "S" | "E" | "W"
) => {
  const decimal = degrees + minutes / 60 + seconds / 3600;
  if (hemisphere === "S" || hemisphere === "W") return -decimal;
  return decimal;
};

export const latLonToNm = (point: LatLon, origin: LatLon): Vec2 => {
  const nmPerDegLat = 60;
  const nmPerDegLon = 60 * Math.cos((origin.lat * Math.PI) / 180);
  const dLat = point.lat - origin.lat;
  const dLon = point.lon - origin.lon;
  return {
    x: dLon * nmPerDegLon,
    y: dLat * nmPerDegLat,
  };
};

export const offsetFromHeading = (
  origin: Vec2,
  headingDeg: number,
  distanceNm: number
): Vec2 => {
  const rad = (headingDeg * Math.PI) / 180;
  return {
    x: origin.x + Math.sin(rad) * distanceNm,
    y: origin.y + Math.cos(rad) * distanceNm,
  };
};
