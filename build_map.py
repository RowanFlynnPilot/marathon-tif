"""Write src/wisconsin.json: county outlines for the statewide map.

Run by hand; county lines do not change. Source: U.S. Census Bureau
cartographic boundaries (public domain), 1:5,000,000, shoreline clipped,
requested in Wisconsin Transverse Mercator (EPSG:3071).
"""
import json
import pathlib

import requests

URL = ("https://tigerweb.geo.census.gov/arcgis/rest/services/"
       "Generalized_ACS2023/State_County/MapServer/12/query")
ROOT = pathlib.Path(__file__).parent
WIDTH = 1000


def area(ring):
    return sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in zip(ring, ring[1:])) / 2


def centroid(ring):
    a = area(ring)
    pairs = list(zip(ring, ring[1:]))
    return [round(sum((p[i] + q[i]) * (p[0] * q[1] - q[0] * p[1]) for p, q in pairs) / (6 * a))
            for i in (0, 1)]


def main():
    r = requests.get(URL, timeout=60, params={
        "where": "STATE='55'", "outFields": "BASENAME", "outSR": 3071, "f": "json"})
    r.raise_for_status()
    features = r.json()["features"]
    if len(features) != 72:
        raise ValueError(f"expected Wisconsin's 72 counties, got {len(features)}")

    points = [p for f in features for ring in f["geometry"]["rings"] for p in ring]
    left, top = min(p[0] for p in points), max(p[1] for p in points)
    scale = WIDTH / (max(p[0] for p in points) - left)
    height = round((top - min(p[1] for p in points)) * scale)

    counties = []
    for f in features:
        rings = []
        for ring in f["geometry"]["rings"]:
            # Rounding to one grid keeps neighbors' shared borders identical.
            grid = [(round((x - left) * scale), round((top - y) * scale)) for x, y in ring]
            grid = [p for i, p in enumerate(grid) if i == 0 or p != grid[i - 1]]
            if len(grid) > 3 and area(grid):
                rings.append(grid)
        name = f["attributes"]["BASENAME"]
        main_ring = max(rings, key=lambda g: abs(area(g)))
        counties.append({
            "slug": name.lower().replace(".", "").replace(" ", "-"),
            "name": name,
            "center": centroid(main_ring),
            "path": "".join("M" + "L".join(f"{x} {y}" for x, y in g[:-1]) + "Z" for g in rings),
        })
    counties.sort(key=lambda c: c["slug"])

    index = json.loads((ROOT / "public/data/index.json").read_text(encoding="utf-8"))
    missing = {c["slug"] for c in index["counties"]} - {c["slug"] for c in counties}
    if missing:
        raise ValueError(f"no outline for {sorted(missing)}")

    lines = ",\n".join(json.dumps(c, separators=(",", ":")) for c in counties)
    (ROOT / "src/wisconsin.json").write_text(
        f'{{"width":{WIDTH},"height":{height},"counties":[\n{lines}\n]}}\n', encoding="utf-8")
    print(f"{len(counties)} counties, {WIDTH}x{height}")


if __name__ == "__main__":
    main()
