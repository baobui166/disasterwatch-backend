# DisasterWatch

[![CI](https://github.com/baobui166/disasterwatch-backend/actions/workflows/ci.yml/badge.svg)](https://github.com/baobui166/disasterwatch-backend/actions/workflows/ci.yml)

Real-time disaster alerts and relief requests on one map, for Vietnam and Southeast Asia.

When a storm, flood or earthquake hits, information is scattered across many places, and calls for help drift past on social media, so it is hard to tell who has been helped and who has not. DisasterWatch brings both into one place.

**See disasters as they happen.** Anyone who opens the site sees the map right away, no account needed. Earthquakes, storms, floods, wildfires, volcanoes and droughts are pulled automatically from USGS and GDACS, colored by alert level, and appear on the map as soon as a new event comes in, without reloading the page. Every event shows its source and when it was last updated.

**Ask for help.** People who need help (or someone asking on their behalf) sign up, choose the kind of help (food, evacuation, medical), how urgent it is and where they are on the map. The request's status updates live: verified, which team is on the way, the team leader's phone number. The public location is shifted by a few hundred meters and the phone number is never shown publicly, to keep the sender safe.

**Coordinate relief.** Coordinators see a new request the moment it is sent, ordered by urgency and waiting time. They call to verify it, drop duplicates and false reports, then assign it to the nearest available team. The system suggests a team based on its coverage area and the type of need, and never lets one team take two jobs at once.

> DisasterWatch is for reference only and does not replace the emergency numbers **113** (Police), **114** (Fire), **115** (Ambulance). For official information, see [nchmf.gov.vn](https://nchmf.gov.vn), Vietnam's national weather forecasting center.

<p align="center">
  <img src="docs/images/map-desktop.png" alt="Disaster map on a computer" width="77.6%">
  <img src="docs/images/map-mobile.png" alt="Disaster map on a phone" width="21.4%">
</p>

## Features

**Citizens** (no sign-in needed to view):
- Map of earthquakes, storms, floods, wildfires, volcanoes and droughts from USGS and GDACS, updated automatically when new events arrive.
- Filter by type, alert level and time range; a list of events near your location.
- Send a request for help (food, evacuation, medical) with your location, follow its status in real time, and see which team is coming.
- Emergency numbers 113 · 114 · 115 and the NCHMF link on the map, the help request form and the sign-in pages.

**Coordinators** (admin accounts):
- Request queue ordered by urgency, on a map, updated instantly.
- Verify, reject (with a reason), and assign to the nearest available team.
- Manage relief teams, block spam accounts, statistics page.

<p align="center">
  <img src="docs/images/admin-dispatch.png" alt="Dispatch board for help requests" width="100%">
</p>

## Architecture

```mermaid
flowchart LR
  browser["Browser<br/>citizens · coordinators"]

  subgraph compose["docker compose"]
    direction TB
    web["frontend<br/>nginx + React"]
    api["backend<br/>Express + Socket.IO"]
    db[("MongoDB<br/>replica set")]
    web -- "/api/v1 · /socket.io" --> api
    api --> db
  end

  subgraph ext["External"]
    direction TB
    usgs["USGS<br/>earthquakes"]
    gdacs["GDACS<br/>storms, floods, wildfires…"]
    esri["Esri<br/>basemap"]
  end

  browser -- "page · API · realtime" --> web
  api -- "scheduled sync" --> usgs
  api --> gdacs
  browser -. "map tiles" .-> esri
```

- **One address for the browser:** nginx serves the page and passes `/api` and `/socket.io` to the backend, so the sign-in cookies (httpOnly, `SameSite=strict`) work without any CORS setup.
- **Realtime:** new disaster events, new requests and every status change are pushed over Socket.IO to the right people: everyone (events), the sender (their own requests), the admins (the queue).
- **Replica set:** MongoDB must be a replica set because the API uses transactions. Docker sets up a single-node replica set; production uses MongoDB Atlas.

## Disaster data sync

Once the server is running and connected to MongoDB, it fetches data on a schedule:

- **USGS:** earthquakes of magnitude 4.0 and above.
- **GDACS:** storms, floods, volcanoes, wildfires, droughts. GDACS earthquakes are skipped, because GDACS takes them from USGS too.

How it works:

- **Area:** only events in Southeast Asia and the Western Pacific (longitude 90 → 150, latitude -12 → 30) from the last 30 days. The area is set in `src/config/sync.config.ts`.
- **Writes:** every event is upserted, so running the sync again never creates duplicates.
- **Affected areas:** for storms and floods, the server also downloads the GDACS affected areas: three wind zones (60/90/120 km/h) for a storm, the affected area for a flood.

---

Setup, running with Docker, environment variables, API and tests: see [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md). Deploying to a VPS with https: [docs/DEPLOY.md](docs/DEPLOY.md). No VPS or domain yet: deploy for free on Render with [docs/DEPLOY-RENDER.md](docs/DEPLOY-RENDER.md). These guides are in Vietnamese.
