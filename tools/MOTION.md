# Character and vehicle motion

The simulator renders separately from a 60 Hz simulation tick. A rendered frame runs at most three physics ticks, and hidden tabs clear held input and discard accumulated time. Character gait phase advances by collision-resolved travel or turn distance. Standing and moving foot contacts use the sampled clip markers, terrain queries, and distance-limited two-joint IK. Reverse movement samples the gait backwards. The on-foot controller adds acceleration, turn-dependent posture, low steps, stumbling, and crouch transitions to the existing clips.

## Interactions

`src/interactions.js` owns the vehicle reservation and the approach, alignment, reach, opening, seat transfer, closing, and recovery phases. A stopped traffic vehicle is promoted to a playable version with its driver and passenger positions. The driver transfers from the seat to the crowd using the same live rig. Nearby geometry, traffic, and pedestrians can block the approach. Escape cancels before the transfer begins. Once the body is committed, a blocked exit returns the character toward the seat with continuous motion.

Front door meshes are cut and hinged lazily in model space. If a cabin lacks a usable door cut, the controller tries the other compatible side and otherwise cancels. Auto-rickshaws use an open-side transfer. Two-wheelers use dedicated profiles for seat crossing, hand and foot anchors, dismounting, and righting. Traction, steering, chassis roll, and suspension remain in `PlayerVehicle`. The steering rig places hands on the modeled rim where one exists and uses a dimension-based proxy in other models. The original car assets generally have fused shells and approximate interiors. Rear doors, door damage and deformable panels are outside this implementation.

Near falls blend authored full-body clips with constrained limb endpoints, damped momentum, and ground contact. Recovery uses the available get-up clip. The hips and torso remain animation-driven. This is an active-ragdoll approximation with a single authored recovery clip. Each vehicle family uses the available rig and procedural seat motion. These transfers do not include vehicle-specific motion capture or full-body collision against individual dashboard and cabin meshes, so detailed cabin and hand contacts still need model-by-model tuning.

## Animation assets

The motion pack uses the existing retargeted animations in [CREDITS.md](../CREDITS.md). `src/retarget.js` maps supported Mixamo and Quaternius bone names into each character's world-space rest orientation, then writes parent-local, in-place transforms. `tools/bake-crowd-motion.html` builds the compact runtime pack. There are no added external assets or runtime physics dependencies. If the motion pack fails twice, the browser generates idle, walk, run, and seated clips from each available rig. Combat and motion-captured reactions require the normal pack.

## Reproduction

Open [interaction tests](http://localhost:5330/tools/interaction-test.html) for the two-door obstruction and repeat entry scenario, the occupied driver transfer, or the bike righting scenario. The fixture uses the same runtime as play and checks identity, reservations, and continuous driver movement.

Press **F3** in game or add `?inspect=1` to see the skeleton, planted feet, door handles, seat and hinge anchors, nearby NPC states, animation blend weights, frame and CPU time, and GPU timing when supported by WebGL. `motion=0` reduces camera movement, `shake=0` disables camera shake, and `interactCam=1` enables optional interaction framing. The game honors the browser's reduced-motion setting.

The two marked crossing fixtures are on compact-map access spurs. Pedestrians wait at the shoulder and check approach speeds before crossing. The real-scale map keeps its source road layout.
