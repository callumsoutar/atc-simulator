import type { LatLon, Vec2 } from "../types";
import { latLonToNm } from "../geo";
import landGeojsonRaw from "./nzaa-land.geojson?raw";

export type LandPolygons = Vec2[][];

type GeoJSON = {
  type: string;
  features: Array<{
    geometry: {
      type: "Polygon" | "MultiPolygon";
      coordinates: number[][][] | number[][][][];
    };
  }>;
};

const asLatLon = (coord: number[]): LatLon => ({ lat: coord[1], lon: coord[0] });

const polygonToVecs = (ring: number[][], origin: LatLon): Vec2[] =>
  ring.map((coord) => latLonToNm(asLatLon(coord), origin));

const extractPolygons = (geojson: GeoJSON, origin: LatLon): LandPolygons => {
  const polygons: Vec2[][] = [];

  for (const feature of geojson.features) {
    const geometry = feature.geometry;
    if (geometry.type === "Polygon") {
      const rings = geometry.coordinates as number[][][];
      if (rings.length > 0) {
        polygons.push(polygonToVecs(rings[0], origin));
      }
    }

    if (geometry.type === "MultiPolygon") {
      const multi = geometry.coordinates as number[][][][];
      for (const poly of multi) {
        if (poly.length > 0) {
          polygons.push(polygonToVecs(poly[0], origin));
        }
      }
    }
  }

  return polygons;
};

const landGeojson = JSON.parse(landGeojsonRaw) as GeoJSON;

export const loadLandPolygons = (origin: LatLon): LandPolygons =>
  extractPolygons(landGeojson, origin);

type Box = { minX: number; minY: number; maxX: number; maxY: number };

const clipEdge = (points: Vec2[], edge: "left" | "right" | "bottom" | "top", box: Box) => {
  const output: Vec2[] = [];
  const inside = (p: Vec2) => {
    if (edge === "left") return p.x >= box.minX;
    if (edge === "right") return p.x <= box.maxX;
    if (edge === "bottom") return p.y >= box.minY;
    return p.y <= box.maxY;
  };
  const intersect = (s: Vec2, e: Vec2) => {
    if (edge === "left" || edge === "right") {
      const x = edge === "left" ? box.minX : box.maxX;
      const t = (x - s.x) / (e.x - s.x);
      return { x, y: s.y + (e.y - s.y) * t };
    }
    const y = edge === "bottom" ? box.minY : box.maxY;
    const t = (y - s.y) / (e.y - s.y);
    return { x: s.x + (e.x - s.x) * t, y };
  };

  for (let i = 0; i < points.length; i += 1) {
    const s = points[i];
    const e = points[(i + 1) % points.length];
    const sIn = inside(s);
    const eIn = inside(e);

    if (sIn && eIn) {
      output.push(e);
    } else if (sIn && !eIn) {
      if (e.x !== s.x || e.y !== s.y) output.push(intersect(s, e));
    } else if (!sIn && eIn) {
      if (e.x !== s.x || e.y !== s.y) output.push(intersect(s, e));
      output.push(e);
    }
  }

  return output;
};

const clipRingToBox = (ring: Vec2[], box: Box): Vec2[] => {
  if (ring.length < 3) return [];
  let output = ring;
  output = clipEdge(output, "left", box);
  output = clipEdge(output, "right", box);
  output = clipEdge(output, "bottom", box);
  output = clipEdge(output, "top", box);
  return output;
};

export const clipLandPolygons = (land: LandPolygons, radiusNm: number): LandPolygons => {
  const box = { minX: -radiusNm, minY: -radiusNm, maxX: radiusNm, maxY: radiusNm };
  return land
    .map((ring) => clipRingToBox(ring, box))
    .filter((ring) => ring.length >= 3);
};
