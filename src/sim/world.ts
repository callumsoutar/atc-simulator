import type { Aircraft, Difficulty, FlightPlan, GameConfig, Runway, Vec2, World } from "./types";
import { bearingDeg, distanceNm, normalizeHeading, quantize, vecFromHeading } from "./utils";
import { updateAircraft } from "./aircraft";
import { selectStarForEntry } from "./flightPlans/nzaa-domestic";

const CALLSIGN_PREFIX = "NZ";

const AIRCRAFT_TYPES: Array<{ type: string; wake: "L" | "M" | "H" }> = [
  { type: "A320", wake: "M" },
  { type: "B738", wake: "M" },
  { type: "B763", wake: "H" },
  { type: "AT76", wake: "M" },
  { type: "DH8D", wake: "M" },
  { type: "C208", wake: "L" },
];

const DESTINATIONS = ["NZWN", "NZCH", "NZDN", "NZPP", "NZHT", "NZHN"];
const MIN_STAR_SEPARATION_NM = 5;

const DIFFICULTY_SETTINGS: Record<
  Difficulty,
  { maxAircraft: number; spawnMin: number; spawnMax: number; arrivalBias: number }
> = {
  easy: { maxAircraft: 6, spawnMin: 35, spawnMax: 45, arrivalBias: 0.6 },
  normal: { maxAircraft: 10, spawnMin: 7, spawnMax: 14, arrivalBias: 0.5 },
  hard: { maxAircraft: 14, spawnMin: 5, spawnMax: 10, arrivalBias: 0.45 },
};

export const DEFAULT_GAME_CONFIG: GameConfig = {
  difficulty: "easy",
  trafficMode: "mixed",
  weatherMode: "default",
  metar: "",
};

const randBetween = (min: number, max: number) => min + Math.random() * (max - min);

const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];

const generateCallsign = (world: World) => {
  const used = new Set(world.aircraft.map((ac) => ac.callsign.toUpperCase()));
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const candidate = `${CALLSIGN_PREFIX}${Math.floor(randBetween(100, 999))}`;
    if (!used.has(candidate)) return candidate;
  }
  return `${CALLSIGN_PREFIX}${Math.floor(randBetween(1000, 9999))}`;
};

const makeRunways = (): Runway[] => {
  const lengthNm = 2.4;
  const half = lengthNm / 2;
  const thr09 = { x: -half, y: 0 };
  const thr27 = { x: half, y: 0 };
  return [
    {
      id: "09",
      threshold: thr09,
      opposite: thr27,
      heading: 90,
      lengthNm,
    },
    {
      id: "27",
      threshold: thr27,
      opposite: thr09,
      heading: 270,
      lengthNm,
    },
  ];
};

const createAircraft = (partial: Partial<Aircraft>): Aircraft => ({
  id: partial.id ?? `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
  callsign: partial.callsign ?? "UNKNOWN",
  wake: partial.wake ?? "M",
  aircraftType: partial.aircraftType ?? "A320",
  destination: partial.destination ?? "NZAA",
  arrival: partial.arrival ?? null,
  type: partial.type ?? "arrival",
  navMode: partial.navMode ?? "vector",
  starId: partial.starId ?? null,
  starIndex: partial.starIndex ?? 0,
  flightPlanId: partial.flightPlanId ?? null,
  routeIndex: partial.routeIndex ?? 0,
  pos: partial.pos ?? { x: 0, y: 0 },
  hdg: partial.hdg ?? 0,
  gs: partial.gs ?? 0,
  alt: partial.alt ?? 0,
  vs: partial.vs ?? 0,
  assignedAlt: partial.assignedAlt ?? null,
  track: partial.track ?? [],
  trackTimer: partial.trackTimer ?? 0,
  targetHdg: partial.targetHdg ?? null,
  targetGs: partial.targetGs ?? null,
  targetAlt: partial.targetAlt ?? null,
  targetVs: partial.targetVs ?? null,
  approach: partial.approach ?? null,
  ils: partial.ils ?? null,
});

const hasStarSpacing = (world: World, starId: string, candidatePos: Vec2) => {
  return !world.aircraft.some((ac) => {
    if (ac.type !== "arrival") return false;
    if (ac.starId !== starId) return false;
    return distanceNm(ac.pos, candidatePos) < MIN_STAR_SEPARATION_NM;
  });
};

const spawnArrivalFromPlan = (
  plan: FlightPlan,
  world: World,
  activeRunwayId?: string
): Aircraft | null => {
  const entryPos = world.fixes[plan.starEntry];
  if (!entryPos) return null;

  const starId = selectStarForEntry(activeRunwayId ?? null, plan.starEntry);
  if (!starId) return null;
  const starRoute = starId ? world.starRoutes[starId] : null;
  const nextPos = starRoute && starRoute.length > 1 ? starRoute[1] : null;

  const inboundHeading = nextPos
    ? normalizeHeading(bearingDeg(entryPos, nextPos) + 180)
    : normalizeHeading(bearingDeg(entryPos, { x: 0, y: 0 }) + 180);
  const entryDist = distanceNm(entryPos, { x: 0, y: 0 });
  const maxInbound = Math.max(0, 60 - entryDist - 1);
  const desiredMin = 25;
  const desiredMax = 40;
  const spawnDistance =
    maxInbound > desiredMin
      ? randBetween(desiredMin, Math.min(desiredMax, maxInbound))
      : Math.max(0, maxInbound);
  const vec = vecFromHeading(inboundHeading);
  const pos = {
    x: entryPos.x + vec.x * spawnDistance,
    y: entryPos.y + vec.y * spawnDistance,
  };
  if (!hasStarSpacing(world, starId, pos)) return null;
  const heading = bearingDeg(pos, entryPos);

  const callsign = generateCallsign(world);
  const acType = pick(AIRCRAFT_TYPES);
  const assignedAlt = quantize(randBetween(7000, 11000), 1000);

  return createAircraft({
    callsign,
    type: "arrival",
    aircraftType: acType.type,
    wake: acType.wake,
    destination: "NZAA",
    pos,
    hdg: heading,
    gs: quantize(randBetween(220, 280), 5),
    alt: quantize(randBetween(9000, 13000), 100),
    targetHdg: heading,
    targetGs: quantize(randBetween(210, 250), 5),
    targetAlt: assignedAlt,
    assignedAlt,
    navMode: "enroute",
    flightPlanId: plan.id,
    routeIndex: 0,
    starId,
    starIndex: 0,
    arrival: starId ?? plan.starEntry,
    track: [pos],
  });
};

const pickFlightPlan = (world: World, activeRunwayId?: string) => {
  const plans = Object.values(world.flightPlans);
  if (plans.length === 0) return null;
  if (!activeRunwayId) return pick(plans);

  const filtered = plans.filter((plan) => plan.preferredRunways.includes(activeRunwayId));
  if (filtered.length > 0) return pick(filtered);
  return pick(plans);
};

const spawnDeparture = (runway: Runway, world: World): Aircraft => {
  const threshold = runway.threshold;
  const callsign = generateCallsign(world);
  const heading = normalizeHeading(runway.heading);
  const acType = pick(AIRCRAFT_TYPES);
  const assignedAlt = quantize(randBetween(4000, 7000), 1000);
  return createAircraft({
    callsign,
    type: "departure",
    aircraftType: acType.type,
    wake: acType.wake,
    destination: pick(DESTINATIONS),
    pos: { ...threshold },
    hdg: heading,
    gs: 0,
    alt: 0,
    targetGs: quantize(randBetween(220, 260), 5),
    targetAlt: assignedAlt,
    assignedAlt,
    targetHdg: heading,
    track: [threshold],
  });
};

export const createWorld = (
  runways: Runway[] = makeRunways(),
  config: GameConfig = DEFAULT_GAME_CONFIG,
  starRoutes: Record<string, Vec2[]> = {},
  flightPlans: Record<string, import("./types").FlightPlan> = {},
  fixes: Record<string, Vec2> = {}
): World => ({
  time: 0,
  aircraft: [],
  runways,
  fixes,
  starRoutes,
  flightPlans,
  config: { ...config },
  spawn: {
    nextIn: 2,
  },
});

export const updateWorld = (world: World, dtSec: number, activeRunwayId?: string) => {
  world.time += dtSec;

  const config = world.config ?? DEFAULT_GAME_CONFIG;
  const settings = DIFFICULTY_SETTINGS[config.difficulty] ?? DIFFICULTY_SETTINGS.easy;

  world.spawn.nextIn -= dtSec;
  if (world.spawn.nextIn <= 0) {
    if (world.aircraft.length < settings.maxAircraft) {
      const allowArrivals = config.trafficMode !== "departures";
      const allowDepartures = config.trafficMode !== "arrivals";

      if (allowArrivals || allowDepartures) {
        let spawnArrivalNext = allowArrivals && !allowDepartures;
        if (allowArrivals && allowDepartures) {
          spawnArrivalNext = Math.random() < settings.arrivalBias;
        }

        if (spawnArrivalNext) {
          const plan = pickFlightPlan(world, activeRunwayId);
          const arrival = plan ? spawnArrivalFromPlan(plan, world, activeRunwayId) : null;
          if (arrival) world.aircraft.push(arrival);
        } else {
          const availableRunways = activeRunwayId
            ? world.runways.filter((runway) => runway.id === activeRunwayId)
            : world.runways;
          const pool = availableRunways.length > 0 ? availableRunways : world.runways;
          const runway = pool[Math.floor(Math.random() * pool.length)];
          world.aircraft.push(spawnDeparture(runway, world));
        }
      }
    }
    world.spawn.nextIn = randBetween(settings.spawnMin, settings.spawnMax);
  }

  for (const ac of world.aircraft) {
    if (ac.type === "arrival" && ac.navMode === "enroute" && ac.flightPlanId) {
      const plan = world.flightPlans[ac.flightPlanId];
      if (plan) {
        const targetFixId = plan.route[ac.routeIndex] ?? plan.starEntry;
        const fixPos = world.fixes[targetFixId];
        if (fixPos) {
          ac.targetHdg = bearingDeg(ac.pos, fixPos);
          if (distanceNm(ac.pos, fixPos) < 1.2) {
            if (targetFixId === plan.starEntry) {
              const starId = selectStarForEntry(activeRunwayId ?? null, plan.starEntry);
              if (starId) {
                ac.navMode = "star";
                ac.starId = starId;
                ac.starIndex = 0;
                ac.arrival = starId;
              } else {
                ac.navMode = "vector";
                ac.starId = null;
              }
            } else {
              ac.routeIndex += 1;
            }
          }
        }
      }
    }

    if (ac.type === "arrival" && ac.navMode === "star" && !ac.ils && ac.starId) {
      const route = world.starRoutes[ac.starId];
      if (route && route.length > 0) {
        let index = ac.starIndex ?? 0;
        if (index >= route.length) index = route.length - 1;
        const fixPos = route[index];
        if (fixPos) {
          const dist = distanceNm(ac.pos, fixPos);
          if (dist < 1 && index < route.length - 1) {
            index += 1;
          }
          ac.starIndex = index;
          const nextPos = route[index];
          if (nextPos) {
            ac.targetHdg = bearingDeg(ac.pos, nextPos);
          }
        }
      }
    }
    updateAircraft(ac, dtSec);
    ac.trackTimer += dtSec;
    if (ac.trackTimer >= 1) {
      ac.track.push({ ...ac.pos });
      ac.trackTimer = 0;
      if (ac.track.length > 12) {
        ac.track.shift();
      }
    }
  }

  world.aircraft = world.aircraft.filter((ac) => {
    const dist = distanceNm(ac.pos, { x: 0, y: 0 });
    if (dist > 60) return false;
    if (ac.ils) {
      const threshold = ac.ils.threshold;
      const d = distanceNm(ac.pos, threshold);
      if (d < 0.4 && ac.alt < 100) return false;
    }
    return true;
  });
};
