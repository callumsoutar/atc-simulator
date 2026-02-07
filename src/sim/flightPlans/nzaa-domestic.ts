import type { FlightPlan, Procedures } from "../types";

// Domestic arrivals into Auckland are driven by published Standard Route Clearances (SRCs).
// The AIP NZAA 61.1 table lists domestic city-pairs and their standard routes. For our
// terminal-area simulation we model the *terminal portion* of those routes only:
// - Each plan terminates at a STAR entry fix published in the NZAA STAR charts.
// - En-route fixes outside the TMA are omitted because their coordinates are not listed
//   on the STAR plates used in this sim.
// This keeps arrivals procedurally correct within the radar scope while avoiding random geometry.
// 05R/23L STAR entry fixes are limited to the STARs published on the RWY 05R and 23L charts;
// quadrant-to-entry mapping is therefore constrained to those entry points.

const SRC_SOURCE = "AIP NZAA 61.1 (Domestic Standard Route Clearances)";

const ORIGINS: Record<string, string> = {
  CH: "NZCH",
  DN: "NZDN",
  GS: "NZGS",
  GB: "NZGB",
  HN: "NZHN",
  KT: "NZKT",
  KK: "NZKK",
  NR: "NZNR",
  NS: "NZNS",
  NP: "NZNP",
  NV: "NZNV",
  PM: "NZPM",
  PP: "NZPP",
  QN: "NZQN",
  RO: "NZRO",
  AP: "NZAP",
  TG: "NZTG",
  WU: "NZWU",
  WN: "NZWN",
  WK: "NZWK",
  WR: "NZWR",
  WB: "NZWB",
};

type Quadrant = "NW" | "NE" | "SW" | "SE";

const QUADRANT_ENTRY: Record<Quadrant, { "05R": string; "23L": string }> = {
  NW: { "05R": "SCARY", "23L": "PEPPE" },
  NE: { "05R": "PEPPE", "23L": "SKEPY" },
  SW: { "05R": "DAVEE", "23L": "DAVEE" },
  SE: { "05R": "DODKU", "23L": "DODKU" },
};

const DOMESTIC_SRC: Array<{
  designator: string;
  origin: string;
  quadrant: Quadrant;
}> = [
  { designator: "AACH1", origin: ORIGINS.CH, quadrant: "SE" },
  { designator: "AACH6", origin: ORIGINS.CH, quadrant: "SE" },
  { designator: "AADN3", origin: ORIGINS.DN, quadrant: "SE" },
  { designator: "AAGS3", origin: ORIGINS.GS, quadrant: "NE" },
  { designator: "AAGS4", origin: ORIGINS.GS, quadrant: "NE" },
  { designator: "AAGB2", origin: ORIGINS.GB, quadrant: "NE" },
  { designator: "AAHN1", origin: ORIGINS.HN, quadrant: "SW" },
  { designator: "AAKT1", origin: ORIGINS.KT, quadrant: "NW" },
  { designator: "AAKK2", origin: ORIGINS.KK, quadrant: "NW" },
  { designator: "AANR2", origin: ORIGINS.NR, quadrant: "NE" },
  { designator: "AANR5", origin: ORIGINS.NR, quadrant: "NE" },
  { designator: "AANS2", origin: ORIGINS.NS, quadrant: "SW" },
  { designator: "AANP2", origin: ORIGINS.NP, quadrant: "SW" },
  { designator: "AANV1", origin: ORIGINS.NV, quadrant: "SE" },
  { designator: "AANV5", origin: ORIGINS.NV, quadrant: "SE" },
  { designator: "AAPM3", origin: ORIGINS.PM, quadrant: "SW" },
  { designator: "AAPM5", origin: ORIGINS.PM, quadrant: "SW" },
  { designator: "AAPP1", origin: ORIGINS.PP, quadrant: "SW" },
  { designator: "AAQN2", origin: ORIGINS.QN, quadrant: "SE" },
  { designator: "AAQN4", origin: ORIGINS.QN, quadrant: "SE" },
  { designator: "AARO1", origin: ORIGINS.RO, quadrant: "NE" },
  { designator: "AAAP1", origin: ORIGINS.AP, quadrant: "SW" },
  { designator: "AATG1", origin: ORIGINS.TG, quadrant: "NE" },
  { designator: "AAWU2", origin: ORIGINS.WU, quadrant: "SW" },
  { designator: "AAWN2", origin: ORIGINS.WN, quadrant: "SW" },
  { designator: "AAWK3", origin: ORIGINS.WK, quadrant: "NE" },
  { designator: "AAWR1", origin: ORIGINS.WR, quadrant: "NW" },
  { designator: "AAWB3", origin: ORIGINS.WB, quadrant: "SW" },
];

export const STAR_ENTRY_BY_RUNWAY: Record<string, Record<string, string>> = {
  "05R": {
    DAVEE: "DAVEE 7B",
    PEPPE: "PEPPE 6B",
    SCARY: "SCARY 3B",
    DODKU: "DODKU 1B",
  },
  "23L": {
    DAVEE: "DAVEE 6A",
    PEPPE: "PEPPE 5A",
    DODKU: "DODKU 1A",
    SKEPY: "SKEPY 2A",
  },
};

export const buildNZAAFlightPlans = (procedures: Procedures): Record<string, FlightPlan> => {
  const plans: Record<string, FlightPlan> = {};

  DOMESTIC_SRC.forEach((src) => {
    (["05R", "23L"] as const).forEach((runway) => {
      const entry = QUADRANT_ENTRY[src.quadrant][runway];
      if (!procedures.fixes[entry]) return;

      const id = `${src.origin}_${runway}_${src.designator}`;
      plans[id] = {
        id,
        origin: src.origin,
        destination: "NZAA",
        route: [entry],
        starEntry: entry,
        preferredRunways: [runway],
        source: `${SRC_SOURCE} (${src.designator})`,
      };
    });
  });

  return plans;
};

export const selectStarForEntry = (runwayId: string | null, entryFix: string) => {
  if (!runwayId) return null;
  const entryMap = STAR_ENTRY_BY_RUNWAY[runwayId];
  return entryMap ? entryMap[entryFix] ?? null : null;
};
