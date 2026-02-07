export type AircraftRow = {
  callsign: string;
  rwyStar: string;
  ssr: string;
  hdg: number;
  alt: number;
  speed: number;
  type: string;
  dep: string;
  dest: string;
  eta: string;
};

export type TopStripState = {
  txFrequency: string;
  rxFrequency?: string;
  zuluTime: string;
  localTime: string;
  facilityLabel: string;
  metarText: string;
};

export type TopbarToggleName = "runways" | "stars" | "waypoints" | "gameOptions";
