import { writeFile } from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";

const SOURCES = [
  // Natural Earth 1:10m land polygons (GeoJSON hosted on GitHub).
  "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_land.geojson",
  // Natural Earth 1:10m minor islands for extra coastal detail.
  "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_minor_islands.geojson",
];

// Rough bounding box around Auckland region for a tight local basemap.
const AUCKLAND_BBOX = {
  minLon: 173.0,
  minLat: -38.5,
  maxLon: 176.5,
  maxLat: -36.0,
};

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outPath = path.resolve(__dirname, "../src/sim/maps/nzaa-land.geojson");

const forEachCoord = (coords, fn) => {
  if (!Array.isArray(coords)) return;
  if (coords.length === 0) return;
  if (typeof coords[0] === "number") {
    fn(coords);
    return;
  }
  for (const c of coords) forEachCoord(c, fn);
};

const computeBbox = (geometry) => {
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  forEachCoord(geometry.coordinates, ([lon, lat]) => {
    if (lon < minLon) minLon = lon;
    if (lat < minLat) minLat = lat;
    if (lon > maxLon) maxLon = lon;
    if (lat > maxLat) maxLat = lat;
  });
  return { minLon, minLat, maxLon, maxLat };
};

const intersects = (a, b) =>
  a.minLon <= b.maxLon &&
  a.maxLon >= b.minLon &&
  a.minLat <= b.maxLat &&
  a.maxLat >= b.minLat;

const run = async () => {
  const features = [];

  for (const source of SOURCES) {
    const res = await fetch(source);
    if (!res.ok) {
      throw new Error(`Failed to download coastline data from ${source}: ${res.status}`);
    }
    const geojson = await res.json();
    for (const feature of geojson.features) {
      if (intersects(computeBbox(feature.geometry), AUCKLAND_BBOX)) {
        features.push(feature);
      }
    }
  }

  const filtered = {
    type: "FeatureCollection",
    features,
  };

  await writeFile(outPath, JSON.stringify(filtered));
  console.log(`Saved coastline data to ${outPath}`);
};

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
