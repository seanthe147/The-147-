---
name: Sunmi kiosk trial hardware
description: Owner-provided TS2 hardware facts and the safety boundary for trial acceptance.
---

The owner reports the trial Sunmi TS2 runs Android 9 with a 1920 × 1080 screen.

**Why:** These are facts supplied by the owner, not inferred from generic Sunmi model specifications.

**How to apply:** Preserve this target when preparing the kiosk trial. Physical resolution does not reveal Android display density or logical viewport; confirm those on the device rather than treating desktop browser dimensions as native acceptance.

An isolated checkout simulation does not prove the paired Square/Teya terminal connection.

**Why:** The approved trial excludes live customer orders/payments and direct Sunmi reader/printer integration.

**How to apply:** Keep simulated checkout evidence separate from physical-device and provider-sandbox acceptance. Do not close the hardware trial based on browser tests or JavaScript export alone.
