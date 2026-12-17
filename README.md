# Patna Simulation

**An open-world driving game set in Patna, Bihar, India.** Explore the Ganga riverfront, leave the car at Patna Junction and walk through the station forecourt to Mahavir Mandir. The city streams around you as you travel.

[Play on stage](https://ganga-path-stage.vercel.app) · [Controls](#playing) · [Local setup](#run-it-locally) · [Developer guide](PROJECT.md) · [Engine reference](REFERENCE.md) · [Map coverage](docs/patna-coverage.md)

![In-game view of a black Fortuner on J.P. Ganga Path, with vendors and pedestrians along the riverfront](og-image.jpg)

> **Development status** · The [public site](https://patnasimulation.site) is in maintenance mode. The game runs locally from the repository with a WebGL 2 browser and a static file server.

## Explore Patna

- **Marine Drive** follows 21 km of J.P. Ganga Path. Drive past the riverside stalls and ghats, then turn into the city. Open the map with **M** to plan your route.
- **Patna Junction** shares the same world. Park near the forecourt, explore the platforms on foot or watch trains arrive as the light changes.
- **Apna Shehar, Apna Raaj** starts with a used bike and ₹5,000. Press **J** while stopped to begin the story. Complete ten chapters or pick up one of six repeatable jobs, including three Bihar Police assignments. Progress stays in the current browser.

## Playing

You start on foot on Marine Drive. Walk up to the parked Fortuner and press **F** or tap **Get in**. Each vehicle has a fictional PS registration that stays with it when you take the wheel.

| Action | Keyboard and mouse | Touch |
| --- | --- | --- |
| Drive and brake | **W** / **S** for throttle and brake, **A** / **D** to steer | Hold and turn the wheel, tap Brake |
| Walk | **W A S D**, **Shift** to sprint, **Space** to jump | Left stick and Jump |
| Enter or leave a vehicle | **F** beside a vehicle or while seated | Get in / Get out |
| Look around and change view | Mouse, **C** to cycle, **V** for first person | Drag to look, tap Cam |
| Map and story | **M** and **J** | Map and Story |
| Horn and handbrake | **H** and **Space** | Horn and Handbrake |
| Pause and graphics settings | **Esc** | Pause |

See [gamepad controls and mission rules](REFERENCE.md#playing) for the full control layout, save behaviour and scoring.

## Run it locally

From the repository root, start a static server with Python 3.

```sh
python3 -m http.server 5330 --bind 127.0.0.1
```

Open [localhost:5330](http://localhost:5330/) and select **Free Roam** to explore or **Story Mode** to start the first mission. **Continue Story** resumes your saved progress. The browser loads ES modules and workers over HTTP. Opening the HTML file directly skips that server and can prevent the game from starting.

Running the game requires no npm install or build step. The [development tools](REFERENCE.md#testing-and-benchmarks) use Node.js and Chromium for automated checks.

## How the city works

Three.js renders the city with WebGL 2. The browser runs traffic, pedestrians and vehicle physics locally. OpenStreetMap supplies street and building geometry, while authored landmarks and procedural details fill out the scene. [Coverage measurements](docs/patna-coverage.md) document where the model differs from the mapped city.

| Area | Start here |
| --- | --- |
| Startup, input and the frame loop | [Game entry point](src/main.js) · [Architecture](REFERENCE.md#architecture) |
| Terrain, roads and streamed districts | [World builder](src/locations/marine-drive/world.js) · [Station district](src/locations/junction-district.js) |
| Map preparation and new districts | [Data pipeline](REFERENCE.md#data-pipeline) · [Adding a place](REFERENCE.md#adding-a-new-place) |
| Quality and reliability | [Test checklist](CHECKLIST.md) · [Performance measurements](REFERENCE.md#performance) · [Known issues](REFERENCE.md#known-issues) |

## Credits and license

© 2026 shxwat. Patna Simulation is proprietary. See the [license](LICENSE) for permitted use.

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under the ODbL. Third-party code, models, textures and audio retain their respective licenses. See [asset credits](CREDITS.md) and [third-party notices](THIRD_PARTY_NOTICES.md).
