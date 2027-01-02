# fun-roads

A free phone web app for finding fun roads to drive, starting with New Hampshire.

## Decisions

- Installable web app (PWA), hosted on Vercel's free plan, no running costs
- Paved public roads for cars; "near me" means within 15 miles
- Two tabs. Home has the best road nearby, Surprise Me, and saved and recent roads. Map has the map and full list
- Swipe left on Home for the Map, and swipe the road list right for Home. The left edge is left alone because Safari's own back swipe lives there. Swipe a road's panel for the next or previous road in the list
- Animations, following the motion rules of the [stageshow](https://github.com/benjitaylor/skills/tree/main/stageshow) skill: roads draw themselves, scores count up, bars fill, and a small car drives the big road on Home, slowing for bends. The welcome shows a looping demo of the app
- Settings (the gear on Home) has Playful (the default), Smooth and Off. Phones set to reduce motion start with Off
- First visit shows a short welcome that asks for location
- Saved and recent roads stay on the device, with no account
- November to April, Home suggestions leave out roads known to close for winter
- Score: 50% curves, 25% scenery, 25% quiet and flowing
- Without a location, or with no roads in range, it shows the whole state
- Look: Apple-style map with a pull-up list, road-sign green, light and dark
- Road details: score breakdown, length and drive time
- Apple Maps and Google Maps load the whole road: from where you are to the nearer end, then along it. Android and Windows only show Google Maps
- November to April, every road shows a winter reminder
- Ratings: 1 to 5 stars, one per driver per road, changeable, no comments
- Ratings move a score by up to 20 points, and get halfway there at 10 ratings. 3 stars changes nothing
- Sign-in with Google only for now. Email needs a domain and Apple needs a paid membership, so both can come later
- Other people only see the average and the number of drivers

## Steps

- [x] 1. Find and score New Hampshire roads (`data/roads.json`)
- [x] 2. Map app with nearby roads and road details
- [x] 3. Installable, deployed to Vercel
- [ ] 4. Sign-in and ratings (built, waiting for the setup below)
- [x] 5. Home Screen

## Running the app

Needs Node 22 or later.

```sh
npm install
npm run dev      # local development
npm test         # unit tests
npm run build    # production files in dist/
npm run local    # built site with working ratings, a pretend Google account and a temporary database
```

The base map comes from [OpenFreeMap](https://openfreemap.org), which is free and needs no key. Icons are [Lucide](https://lucide.dev).

## Ratings setup

Ratings stay hidden until these are set for Production in Vercel. Never commit them.

- `DATABASE_URL`: added by connecting a Neon database to the project
- `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`: from a Google "Web application" client whose redirect URI is `https://fun-roads.vercel.app/api/auth/callback/google`

Each production build creates any missing tables. `APP_URL` is only needed if the site moves to another address. Sign-in uses [Better Auth](https://better-auth.com) and runs in `api/` with its code in `server/`.

## Rebuilding the road data

Ratings are attached to road ids, which come from a road's name and midpoint. If a rebuild changes an id, that road's ratings no longer show, so compare ids before publishing new data.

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
python pipeline/choose_stops.py work/nh.osm.pbf data/roads.json   # about a minute
python -m pytest pipeline/tests
```

## Known limits

- "Quiet" is estimated from road type, junctions, stops and built-up areas, not traffic counts.
- Winter closures are only known where OpenStreetMap records them, so some are missing.
- Roads OpenStreetMap classes as residential are not considered.
- Map routes were checked with a simple route planner, not with live traffic. Google Maps takes three stops at most from a phone, too few to hold it on NH 175, and the app says so.

Road data © OpenStreetMap contributors, available under the [ODbL](https://www.openstreetmap.org/copyright).
