# Following one simulation tick

Start in [main.js](../src/main.js). Search for `physics.begin` to find the simulation clock and `living?.update` to find the transfer from world observations to decisions. The simulation advances at 60 Hz. Drawing can happen at a different rate.

## From a driver decision to a crash

1. [LivingWorld](../src/sim/living-world.js) schedules decisions. [Minds](../src/sim/minds.js) holds driver state, and [journeys](../src/sim/journeys.js) preserves trip progress. For a missed turn, follow [navigation](../src/sim/navigation.js) into [lane portals](../src/sim/portals.js).
2. [Traffic](../src/vehicles/traffic.js) advances lane positions and maintains the nearby vehicle index. [PlayerVehicle](../src/gameplay/player.js) processes player input. Both paths reach [resolveVehicles](../src/vehicles/vehicle-contact.js).
3. The contact solver distinguishes separation from overlap and computes impulses. A fast sliding vehicle also uses [sweepFraction](../src/vehicles/sweep.js). Both checks use the same oriented body and existing crush. Compare heights before diagnosing a missed contact under a flyover.
4. [PhysicsEvents](../src/physics/events.js) filters repeated reports and forwards contacts to Living World. [Dispatch](../src/sim/dispatch.js) assigns responders. Sending the same contact directly to the simulation would bypass that filter.
5. [Wreck motion](../src/vehicles/wreck-motion.js) updates velocity, sweeps for secondary contacts and keeps the lane index aligned. [Damage](../src/vehicles/damage.js) applies panel geometry changes over multiple frames. A visible dent may finish after the impulse.

## Run a focused check

Run from the repository root after [tool setup](../PROJECT.md). Browser suites run sequentially and require Chromium.

| Command | Coverage |
| --- | --- |
| `npm --prefix tools test` | Event deduplication, rollover, AI, route planning and work budgets |
| `npm --prefix tools run test:driving` | Fast contact, bridge separation, impacts, driving and walking in rain |
| `npm --prefix tools run test:city` | Passenger boarding, responder actions, arrests and streaming faults |

For a reproducible local drive, [open Marine Drive](http://localhost:5330/?debug&autostart&mode=custom&loc=marine-drive&simSeed=77&traffic=48&weather=clear&hour=15&q=balanced) after starting the [local server](../README.md#run-it-locally). With debug enabled, inspect `__game.traffic.physics.mind === __game.living` to confirm the connection. Controlled incident checks exercise specific outcomes. They do not measure the frequency of spontaneous incidents.
