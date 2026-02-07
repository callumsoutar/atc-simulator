import type { LatLon, Vec2 } from "../types";
import { latLonToNm } from "../geo";
import coastlineRaw from "./nzaa-coastline.geojson?raw";

export type CoastlinePolylines = Vec2[][];

type GeoJSON = {
  type: string;
  features: Array<{
    geometry: {
      type: "LineString" | "MultiLineString";
      coordinates: number[][] | number[][][];
    };
  }>;
};

const toVec = (coord: number[], origin: LatLon): Vec2 =>
  latLonToNm({ lat: coord[1], lon: coord[0] }, origin);

export const loadCoastlines = (origin: LatLon): CoastlinePolylines => {
  const data = JSON.parse(coastlineRaw) as GeoJSON;
  const polylines: CoastlinePolylines = [];

  for (const feature of data.features) {
    const geometry = feature.geometry;
    if (geometry.type === "LineString") {
      const coords = geometry.coordinates as number[][];
      polylines.push(coords.map((coord) => toVec(coord, origin)));
    } else if (geometry.type === "MultiLineString") {
      const multi = geometry.coordinates as number[][][];
      for (const line of multi) {
        polylines.push(line.map((coord) => toVec(coord, origin)));
      }
    }
  }

  return polylines;
};
