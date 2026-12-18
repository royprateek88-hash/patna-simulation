# Vehicle damage and player health

## Reference research

The [GTA V manual](https://dlassets-ssl.xboxlive.com/public/content/4f0a3089-ba2c-4f3d-9e38-102a41cbd885/GameManual/bffef18e-3f19-4190-a9b1-75402359b13b/en-US/index.html) describes the player losing health and recovering at a hospital. [GTABase's gameplay guide](https://www.gtabase.com/articles/grand-theft-auto-v/gta-5-features-guide-gameplay-hud-combat-money) describes partial regeneration. A player who survives a fight still has a reason to seek help.

The [community documentation for GTA V engine health](https://github.com/citizenfx/natives/blob/master/VEHICLE/GetVehicleEngineHealth.md) describes a healthy engine at 1,000, smoke and loss of function around 300, and fire at zero or below. The [repair native](https://github.com/citizenfx/natives/blob/master/VEHICLE/SetVehicleFixed.md) separately warns that fixing the vehicle may leave a broken engine. This is modding documentation, so it does not establish Rockstar's exact collision formula. [Los Santos Customs](https://gta.fandom.com/wiki/Los_Santos_Customs) provides a reference for driving into a service location.

## Patna tuning

The following values are local gameplay choices.

- Player-managed vehicles and regular lane traffic take engine damage from positive-energy impacts with both closing speed and vehicle delta-v above 3 m/s. Front impacts weigh more heavily. Repeated contacts within 250 ms contribute only the increase over the previous peak.
- The engine loses power, emits smoke at 55%, and emits heavier smoke at 25%. At 8% or less the engine cuts out and burns for 14 simulation seconds. Exit with F and move away. Remaining inside costs 12 HP per second. The fire goes out without an explosion.
- K after burnout provides 15% powertrain health. Fuel and career condition can still prevent driving. The recovery key R rights a damaged car without completing a workshop service.
- Open M and select Auto repair. Stop in the marked bay and press K or tap the prompt. The map pin stays until the player reaches the bay at the correct elevation. Moving off, starting a vehicle interaction or taking an injury cancels the three-second service. Free roam is free. Active careers pay ₹500 for repairs. First aid alone is free. Walking into the bay for treatment does not repair a vehicle.
- Crash injury, fire and melee damage affect the same player HP meter. When nearly stationary, regeneration starts six seconds after the last injury and caps at 50%. Zero HP triggers a 3.2-second recovery in place. On foot the player falls and gets back up. Recovery gives four seconds to escape without extinguishing the fire. There is no hospital transfer or fee.

## Ambient traffic

Only damaged traffic vehicles with active effects are tracked in the smoke set. Effects share a bounded 192-particle batch. A burned engine cannot resume lane driving. An eligible saved journey retains the condition record. Taking a traffic vehicle transfers its damage and fire deadline. Recycling the traffic slot clears the emitter and the old particles check their original condition record.

This does not simulate fire spreading, evacuation of AI passengers or independently controlled police and ambulance fleet fires.

## Verification

- `node tools/garage-check.mjs` and `node tools/garage-check.mjs --mobile` use the desktop keyboard and Chromium touch emulation. The test positions the car five metres out, reverses into the bay, brakes, cancels and retries service, and injects crash contacts. It checks injury, burns, recovery, escape, partial regeneration, treatment on foot, fall and get-up clips, and particle cleanup.
- `node tools/traffic-fire-check.mjs` puts two active NPC vehicles in a controlled head-on collision using the vehicle solver. It verifies independent ignition, hazards, recycling one slot, burnout and cleanup.

These are fixed-step tests. They do not measure spontaneous incident frequency or driving access from every district.
