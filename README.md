# fun-roads

A free phone web app for finding fun roads to drive, starting with New Hampshire.

## Decisions

- Installable web app (PWA), hosted on Vercel's free plan, no running costs
- Paved public roads for cars; opens on roads within 15 miles
- Score: 50% curves, 25% scenery, 25% quiet and flowing
- Without a location, or with no roads in range, it shows the whole state
- Look: Apple-style map with a pull-up list, road-sign green, light and dark
- Road details: score breakdown, length and drive time, directions to the nearer end in a maps app
- November to April, every road shows a winter reminder
- Later: ratings from signed-in users

## Steps

- [x] 1. Find and score New Hampshire roads (`data/roads.json`)
- [x] 2. Map app with nearby roads and road details
- [ ] 3. Installable, deployed to Vercel
- [ ] 4. Sign-in and ratings

## Running the app

Needs Node 22 or later.

```sh
npm install
npm run dev      # local development
npm test         # unit tests
npm run build    # production files in dist/
```

The base map comes from [OpenFreeMap](https://openfreemap.org), which is free and needs no key. Icons are [Lucide](https://lucide.dev).

## Rebuilding the road data

Needs Python 3 and `osmium-tool`. Run from the repo root, with the downloads in `work/`:

- the [US Northeast extract](https://download.openstreetmap.fr/extracts/north-america/us-northeast-latest.osm.pbf) (2 GB) as `work/ne.osm.pbf`
- the [Census state boundaries](https://www2.census.gov/geo/tiger/GENZ2023/shp/cb_2023_us_state_500k.zip) as `work/states.zip`

```sh
pip install -r pipeline/requirements.txt
python pipeline/boundary.py work/states.zip work
osmium extract -s smart -p work/nh_buf.geojson work/ne.osm.pbf -o work/nh.osm.pbf
osmium tags-filter work/nh.osm.pbf \
  w/highway=trunk,primary,secondary,tertiary,unclassified,residential \
  n/highway=traffic_signals,stop n/tourism=viewpoint n/natural=peak n/place=city,town,village \
  wr/natural=water,wood,coastline wr/waterway=river \
  wr/landuse=forest,residential,commercial,industrial,retail \
  wr/boundary=protected_area,national_park wr/leisure=nature_reserve -o work/filtered.osm.pbf
python pipeline/build_roads.py work/filtered.osm.pbf work/nh.geojson data/roads.json
python -m pytest pipeline/tests
```

## Known limits

- "Quiet" is estimated from road type, junctions, stops and built-up areas, not traffic counts.
- Winter closures are only known where OpenStreetMap records them, so some are missing.
- Roads OpenStreetMap classes as residential are not considered.

Road data © OpenStreetMap contributors, available under the [ODbL](https://www.openstreetmap.org/copyright).
