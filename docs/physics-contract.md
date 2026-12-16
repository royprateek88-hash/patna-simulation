# Physics and Living World contract

Version 1. The physical layer lives on `feat/physics-core`, the Living World Engine on `feature/vehicle-collisions`. The shared code is `src/physics/events.js`. It imports nothing from either side.

## Ownership

| Subject | Physical layer | Living World Engine |
| --- | --- | --- |
| Vehicle motion | Tyres, suspension, engine, brakes, contact, rollover | Desired speed, lane, gap, stop, flee |
| Contact | Whether bodies touched, where, how hard, what it did to the machine | Whether it is an incident, who saw it, who comes |
| Near miss | Reports clearance and relative motion | Decides whether a driver was startled |
| Damage | Dents, crush, parts, mechanical state, persistence | Reads `v.mech` to decide. Never writes it. |
| Wreck | Body until it rests, then an obstacle | Hazards, medical, tow, clearance time |
| Props | Displacement and obstacle footprint | Route and lane choice around it |
| People | Physical hit, balance, fall | Fear, help, flight, memory |

Files: physics owns `src/physics/*`, `src/vehicles/{rigid-body,kerb-contact,vehicle-dynamics,vehicle-contact,damage,finish}.js`, `src/world/streetlight-impact.js` and the body of `PlayerVehicle.update` and `collide`. Living World owns `src/sim/*`, `src/gameplay/{police,arrest,interactions}.js`, `src/people/*` and `src/pedestrians/*`. `src/vehicles/traffic.js` and `src/main.js` are shared: each side keeps its edits to small hooks and neither reformats them.

## Calls

`const physics = traffic.physics` is one `PhysicsEvents` per game. `physics.mind = living` connects the two.

| Direction | Call | Meaning |
| --- | --- | --- |
| Physics to mind | `mind.contact(a,b,point,normal,closing,impulse,ma,mb,slip)` | Unchanged V2 signature. Vehicle against vehicle. Once per crash, again if a later peak is 1.6 times harder. |
| Physics to mind | `mind.nearMiss(a,b)` | Unchanged V2 signature. |
| Physics to anyone | `physics.on(type, fn)` | `impact`, `nearMiss`, `immobilised`, `mobile`, `detached`, `obstacle`, `cleared` |
| Mind to physics | `v.mind.cap`, `pace`, `spacing`, `hold`, lane plans | Intentions. The driver model turns them into `{throttle, brake, steer, hand}`. |
| Mind to physics | `physics.obstaclesNear(x,z,r,out)` | Wrecks and displaced props that occupy road space |
| Shared | `v.mech` | `{drivable, power, brake, steer, pull, tyres[4], cause}`. Factors from 0 to 1. Written by physics. |

`impact` carries `closing`, `slip` (m/s), `impulse` (normal, N·s), `ma`, `mb` (kg), `meff` (effective mass at the contact point along the normal, kg), `dvA`, `dvB` (m/s), `energy` (J of kinetic energy the solver removed), `crushA`, `crushB` (m), `point`, `normal`, `against` (`vehicle`, `static`, `pole`, `prop`, `person`) and `damaging`. Events are pooled. Copy what you keep. Walls, kerbs and masts have `b = null`; a pair is deduplicated per partner, so a car pinned on a wall while another car strikes it reports both. `nearMiss` is reported at most once per pair every 3 s.

## Three kinds of closeness

1. **Margin.** The lane solver refused a step to keep its skin. Counted, never an event for an incident.
2. **Near miss.** No contact, and the bodies were closing.
3. **Impact.** The contact solver applied an impulse. `damaging` adds that a panel took permanent crush.

Only the third can injure, damage or immobilise.
