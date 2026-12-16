# Development tools

Start at the repository root. Install [development dependencies](../PROJECT.md#install-and-run-development-checks) before running a suite. The browser game itself runs directly from the checkout.

## Pick a check

| Change | Command | What to look for |
| --- | --- | --- |
| Imports, module boundaries or simulation logic | `npm run verify` | Lint, static module links, deterministic physics and city tests |
| Driving or crash response | `npm run test:driving` | Swept contacts, impulses, dents, entry, exit and walking |
| NPC or district behaviour | `npm run test:city` | Identity, boarding, police response, arrest and streaming failures |
| A specific interaction | `node tools/checks.mjs door` | One scenario from the [scenario list](interaction-test.html) |
| All interaction scenarios | `npm run test:interactions` | One result per scenario |
| Rendering and camera | `node tools/motion-test.mjs` | Frame interpolation at different display rates |
| Delivery and fallback | [Build recipe](../docs/benchmarks/downloads/README.md) | Cold and repeat payloads, missing assets, delayed patrol load |

Keep frame pacing measurements separate from functional tests. Other Chromium sessions can affect the results. See the [profiling notes](../docs/benchmarks/driving-stalls/README.md).

## Directory map

| Path | Responsibility |
| --- | --- |
| [checks/](checks/) | Static checks that can run without launching the game |
| [fixtures/](fixtures/) | Vehicle layouts, energy accounting and scripted driver inputs shared by tests |
| [benchmarks/](benchmarks/) | Instrumentation and controlled rendering overrides for profiling |
| [assets/](assets/) | Offline conversion and lossless delivery packers |
| [osm/](osm/) | Map imports, baking and data checks |
| [pedestrians/](pedestrians/) | Rig, motion and portrait preparation |
| [headless.mjs](headless.mjs) | Shared browser launcher and local file routing |
| [build-game.mjs](build-game.mjs) | Standalone playable build for an empty output location |

Existing command-line entry points stay at the top level so previously recorded test commands continue to work. Keep reusable test helpers in the relevant subdirectory. Browser callbacks resolve imports against the page URL, while Node resolves them against the importing file.
