export type Vec2 = { x: number; y: number };
export type LatLon = { lat: number; lon: number };

export type AircraftType = "arrival" | "departure";
export type NavMode = "enroute" | "star" | "vector" | "approach";

export type FlightPlan = {
  id: string;
  origin: string;
  destination: string;
  route: string[];
  starEntry: string;
  preferredRunways: string[];
  source: string;
};

export type Difficulty = "easy" | "normal" | "hard";
export type TrafficMode = "arrivals" | "departures" | "mixed";
export type WeatherMode = "default" | "real";

export type GameConfig = {
  difficulty: Difficulty;
  trafficMode: TrafficMode;
  weatherMode: WeatherMode;
  metar: string;
};

export type ApproachClearance = {
  runwayId: string;
  courseDeg: number;
  threshold: Vec2;
  glideslopeDeg: number;
};

export type Aircraft = {
  id: string;
  callsign: string;
  wake: "L" | "M" | "H";
  aircraftType: string;
  destination: string;
  arrival: string | null;
  type: AircraftType;
  navMode: NavMode;
  starId: string | null;
  starIndex: number;
  flightPlanId: string | null;
  routeIndex: number;
  pos: Vec2;
  hdg: number;
  gs: number;
  alt: number;
  vs: number;
  assignedAlt: number | null;
  track: Vec2[];
  trackTimer: number;
  targetHdg: number | null;
  targetGs: number | null;
  targetAlt: number | null;
  targetVs: number | null;
  approach: ApproachClearance | null;
  ils: ILS | null;
};

export type Runway = {
  id: string;
  threshold: Vec2;
  opposite: Vec2;
  heading: number;
  lengthNm: number;
};

export type Fix = {
  id: string;
  name: string;
  latLon: LatLon;
  pos: Vec2;
};

export type Star = {
  id: string;
  runwayId: string;
  fixes: string[];
  label: string;
};

export type ILS = {
  runwayId: string;
  courseDeg: number;
  glideslopeDeg: number;
  threshold: Vec2;
  lengthNm: number;
};

export type Procedures = {
  fixes: Record<string, Fix>;
  referenceFixes: string[];
  stars: Star[];
  ils: ILS[];
  land: Vec2[][];
  coastlines: Vec2[][];
};

export type World = {
  time: number;
  aircraft: Aircraft[];
  runways: Runway[];
  fixes: Record<string, Vec2>;
  starRoutes: Record<string, Vec2[]>;
  flightPlans: Record<string, FlightPlan>;
  config: GameConfig;
  spawn: {
    nextIn: number;
  };
};
