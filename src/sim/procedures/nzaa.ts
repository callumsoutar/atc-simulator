import type { Fix, ILS, LatLon, Procedures, Runway, Star } from "../types";
import { dmsToDecimal, latLonToNm, offsetFromHeading } from "../geo";
import { normalizeHeading } from "../utils";
import { loadLandPolygons, clipLandPolygons } from "../maps/land";
import { loadCoastlines } from "../maps/coastline";

// NZAA procedure overlay derived from published AIP charts (RNAV STARs + ILS) and ARP reference.
// STAR polylines are simplified segments built from published fix coordinates. Some intermediate
// fixes that are not listed with coordinates on the STAR plates are omitted to keep the geometry
// authoritative to the AIP sources we have.
const ARP: LatLon = {
  lat: dmsToDecimal(37, 0, 20.413, "S"),
  lon: dmsToDecimal(174, 47, 25.105, "E"),
};

// Approximate physical runway length for visualization. Update if you need exact AIP values.
const RUNWAY_LENGTH_NM = 1.96;
// Runway numbers are magnetic; convert to true for plotting in our true-north world.
const MAG_VARIATION_DEG = 20;
const RUNWAY_COURSE_05_MAG = 51;
const RUNWAY_COURSE_05_TRUE = normalizeHeading(RUNWAY_COURSE_05_MAG + MAG_VARIATION_DEG);

const buildRunways = () => {
  const center = latLonToNm(ARP, ARP);
  const half = RUNWAY_LENGTH_NM / 2;
  const toward05 = offsetFromHeading(center, RUNWAY_COURSE_05_TRUE, half);
  const thr05 = toward05;
  const thr23 = { x: center.x - (toward05.x - center.x), y: center.y - (toward05.y - center.y) };

  const runways: Runway[] = [
    {
      id: "05R",
      threshold: thr05,
      opposite: thr23,
      heading: RUNWAY_COURSE_05_TRUE,
      lengthNm: RUNWAY_LENGTH_NM,
    },
    {
      id: "23L",
      threshold: thr23,
      opposite: thr05,
      heading: normalizeHeading(RUNWAY_COURSE_05_TRUE + 180),
      lengthNm: RUNWAY_LENGTH_NM,
    },
  ];

  return runways;
};

const FIX_DEFS: Array<{ id: string; lat: number; lon: number }> = [
  { id: "OLBEX", lat: -35.693333, lon: 178.6075 },
  { id: "AKLOM", lat: -35.357778, lon: 178.394167 },
  { id: "TARBI", lat: -34.149444, lon: 176.9275 },
  { id: "AGREX", lat: -34.066111, lon: 176.748056 },
  { id: "KALAG", lat: -33.725, lon: 175.564444 },
  { id: "OKTUB", lat: -35.213889, lon: 176.16 },
  { id: "EXOPI", lat: -36.365, lon: 175.302222 },
  { id: "VIRIS", lat: -36.873333, lon: 174.841389 },
  { id: "DIPPU", lat: -36.593889, lon: 175.167222 },
  { id: "ANKLI", lat: -36.819722, lon: 175.033333 },
  { id: "DABAS", lat: -34.845278, lon: 177.944167 },
  { id: "AGEDU", lat: -34.478889, lon: 177.491667 },
  { id: "DISEM", lat: -34.6725, lon: 177.7475 },
  { id: "UKAPA", lat: -36.295556, lon: 174.238889 },
  { id: "SHILI", lat: -36.378333, lon: 174.269722 },
  { id: "SABAV", lat: -37.020833, lon: 175.0725 },
  { id: "ZORBA", lat: -37.148889, lon: 174.938889 },
  { id: "TEVUC", lat: -37.041111, lon: 175.179167 },
  { id: "SAMII", lat: -37.249722, lon: 175.477222 },
  { id: "PEPPE", lat: -37.576944, lon: 174.96 },
  { id: "ONISU", lat: -37.417222, lon: 174.946389 },
  { id: "UPTIB", lat: -37.352222, lon: 174.964722 },
  { id: "DAVEE", lat: -37.588611, lon: 174.81 },
  { id: "ANSER", lat: -37.343889, lon: 174.881944 },
  { id: "OSAKU", lat: -37.425556, lon: 174.857778 },
  { id: "GITUK", lat: -37.159444, lon: 174.571389 },
  { id: "VINCE", lat: -37.267778, lon: 174.814167 },
  { id: "AA503", lat: -37.258333, lon: 174.875556 },
  { id: "SCARY", lat: -37.5725, lon: 175.070833 },
  { id: "MERAS", lat: -37.193889, lon: 175.298611 },
  { id: "DODKU", lat: -37.443889, lon: 175.757222 },
  { id: "IGABI", lat: -37.413333, lon: 174.918056 },
  { id: "BOVRU", lat: -36.550833, lon: 175.201944 },
  { id: "APABO", lat: -36.195556, lon: 174.560278 },
  { id: "OMAHA", lat: -36.348611, lon: 174.661389 },
  { id: "AA423", lat: -36.569167, lon: 174.807778 },
  { id: "VIBAG", lat: -36.863056, lon: 175.004444 },
  { id: "SKEPY", lat: -37.538056, lon: 175.237778 },
  { id: "AA415", lat: -37.085556, lon: 175.093056 },
  { id: "KETOB", lat: -37.132222, lon: 175.028889 },
  { id: "EMRAG", lat: -36.941944, lon: 175.038333 },
  { id: "LENGU", lat: -37.080556, lon: 174.5375 },
  { id: "ELBOP", lat: -37.175278, lon: 174.841389 },
  { id: "ESNAX", lat: -37.093889, lon: 174.865278 },
];

const buildFixes = (): Record<string, Fix> => {
  const fixes: Record<string, Fix> = {};
  for (const fix of FIX_DEFS) {
    const latLon = { lat: fix.lat, lon: fix.lon };
    fixes[fix.id] = {
      id: fix.id,
      name: fix.id,
      latLon,
      pos: latLonToNm(latLon, ARP),
    };
  }
  return fixes;
};

const STAR_DEFS: Star[] = [
  {
    id: "DAVEE7B",
    label: "DAVEE 7B",
    runwayId: "05R",
    fixes: ["DAVEE", "VINCE", "GITUK", "LENGU"],
  },
  {
    id: "PEPPE6B",
    label: "PEPPE 6B",
    runwayId: "05R",
    fixes: ["PEPPE", "IGABI", "VINCE", "GITUK", "LENGU"],
  },
  {
    id: "SCARY3B",
    label: "SCARY 3B",
    runwayId: "05R",
    fixes: ["SCARY", "IGABI", "VINCE", "GITUK", "LENGU"],
  },
  {
    id: "DODKU1B",
    label: "DODKU 1B",
    runwayId: "05R",
    fixes: ["DODKU", "MERAS", "AA503", "VINCE", "GITUK", "LENGU"],
  },
  {
    id: "DAVEE6A",
    label: "DAVEE 6A",
    runwayId: "23L",
    fixes: ["DAVEE", "OSAKU", "ANSER", "ZORBA", "SABAV", "EMRAG"],
  },
  {
    id: "PEPPE5A",
    label: "PEPPE 5A",
    runwayId: "23L",
    fixes: ["PEPPE", "ONISU", "UPTIB", "KETOB", "SABAV", "EMRAG"],
  },
  {
    id: "SKEPY2A",
    label: "SKEPY 2A",
    runwayId: "23L",
    fixes: ["SKEPY", "AA415", "SABAV", "EMRAG"],
  },
  {
    id: "DODKU1A",
    label: "DODKU 1A",
    runwayId: "23L",
    fixes: ["DODKU", "SAMII", "TEVUC", "EMRAG"],
  },
];

const buildIls = (runways: Runway[]): ILS[] =>
  runways.map((runway) => ({
    runwayId: runway.id,
    courseDeg: runway.heading,
    glideslopeDeg: 3,
    threshold: runway.threshold,
    lengthNm: 14,
  }));

export const createNZAAProcedures = (): { runways: Runway[]; procedures: Procedures } => {
  const runways = buildRunways();
  const fixes = buildFixes();
  const ils = buildIls(runways);

  return {
    runways,
    procedures: {
      fixes,
      referenceFixes: ["EMRAG", "LENGU"],
      stars: STAR_DEFS,
      ils,
      land: clipLandPolygons(loadLandPolygons(ARP), 80),
      coastlines: loadCoastlines(ARP),
    },
  };
};

export const nzaaReference = () => ARP;
