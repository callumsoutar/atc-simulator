import json
import urllib.parse
import urllib.request
from pathlib import Path

OVERPASS_URLS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]

BBOX = {
    "minLon": 173.0,
    "minLat": -38.5,
    "maxLon": 176.5,
    "maxLat": -36.0,
}

OUT_PATH = (
    Path(__file__).resolve().parent.parent / "src" / "sim" / "maps" / "nzaa-coastline.geojson"
)


def build_query():
    south = BBOX["minLat"]
    west = BBOX["minLon"]
    north = BBOX["maxLat"]
    east = BBOX["maxLon"]
    return f"""
[out:json][timeout:25];
(
  way["natural"="coastline"]({south},{west},{north},{east});
);
out geom;
""".strip()


def fetch_overpass(query):
    data = urllib.parse.urlencode({"data": query}).encode("utf-8")
    last_error = None
    for url in OVERPASS_URLS:
        try:
            with urllib.request.urlopen(url, data=data, timeout=60) as resp:
                return json.load(resp)
        except Exception as exc:
            last_error = exc
            continue
    raise SystemExit(f"Overpass request failed: {last_error}")


def main():
    query = build_query()
    payload = fetch_overpass(query)
    features = []

    for element in payload.get("elements", []):
        if element.get("type") != "way":
            continue
        geometry = element.get("geometry")
        if not geometry:
            continue
        coords = [[point["lon"], point["lat"]] for point in geometry]
        if len(coords) < 2:
            continue
        features.append(
            {"type": "Feature", "properties": {}, "geometry": {"type": "LineString", "coordinates": coords}}
        )

    OUT_PATH.write_text(json.dumps({"type": "FeatureCollection", "features": features}))
    print(f"Wrote {len(features)} coastline segments to {OUT_PATH}")


if __name__ == "__main__":
    main()
