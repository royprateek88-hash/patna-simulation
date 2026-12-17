# Vehicle damage and player health

## Reference research

The [GTA V manual](https://dlassets-ssl.xboxlive.com/public/content/4f0a3089-ba2c-4f3d-9e38-102a41cbd885/GameManual/bffef18e-3f19-4190-a9b1-75402359b13b/en-US/index.html) describes the player losing health and recovering at a hospital. [GTABase's gameplay guide](https://www.gtabase.com/articles/grand-theft-auto-v/gta-5-features-guide-gameplay-hud-combat-money) describes partial regeneration. A player who survives a fight still has a reason to seek help.

The [community documentation for GTA V engine health](https://github.com/citizenfx/natives/blob/master/VEHICLE/GetVehicleEngineHealth.md) describes a healthy engine at 1,000, smoke and loss of function around 300, and fire at zero or below. The [repair native](https://github.com/citizenfx/natives/blob/master/VEHICLE/SetVehicleFixed.md) separately warns that fixing the vehicle may leave a broken engine. This is modding documentation, so it does not establish Rockstar's exact collision formula. [Los Santos Customs](https://gta.fandom.com/wiki/Los_Santos_Customs) provides a reference for driving into a service location.

## Patna tuning

The following values are local gameplay choices.

- Player-managed vehicles take engine damage from positive-energy impacts with both closing speed and vehicle delta-v above 3 m/s. Front impacts weigh more heavily. Repeated contacts within 250 ms contribute only the increase over the previous peak.
- The engine loses power, emits smoke at 55%, and emits heavier smoke at 25%. At 8% or less the engine cuts out and burns for 14 simulation seconds. Exit with F and move away. Remaining inside costs 12 HP per second. The fire goes out without an explosion.
- K after burnout provides 15% powertrain health. Fuel and career condition can still prevent driving. The recovery key R rights a damaged car without completing a workshop service.
- Open M and select Auto repair. Stop in the marked bay and press K or tap the prompt. Leaving cancels the three-second service. Free roam is free. Active careers pay ₹500 for repairs. First aid alone is free.
- Crash injury, fire and melee damage affect the same player HP meter. When nearly stationary, regeneration starts six seconds after the last injury and caps at 50%. Zero HP triggers the existing short recovery in place. There is no hospital transfer or fee.

## Verification

Run `node tools/garage-check.mjs` for the deterministic browser test. It starts five metres from the bay, reverses in with normal controls, brakes and injects physics contacts. It checks map selection, repair, smoke, fire, ongoing injury, escape and particle cleanup. It does not measure natural collision frequency, driving access from every district or the behaviour of ambient traffic.
