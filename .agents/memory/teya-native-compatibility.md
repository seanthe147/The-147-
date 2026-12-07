---
name: Teya native compatibility gate
description: How to handle discrepancies between Teya's guide, Maven binaries and the kiosk's Expo toolchain.
---

Verify Teya's selected release's binary metadata as well as its live guide
before changing the kiosk toolchain. If published requirements disagree, do
not silently patch Expo/KSP or choose an older SDK without Teya support.

**Why:** The investigation found the live guide's Kotlin minimum lagged the
stable binary's Kotlin module metadata, and its compile-SDK requirement exceeded
the documented supported API of its listed minimum AGP. Copying the guide's
numbers alone would not establish supported Expo compatibility.

**How to apply:** Recheck live Maven and Android/Teya guidance on each attempt.
Use the kiosk's resolved dependencies, not the customer app's newer runtime.
Distinguish input/snapshot inspection from a successful native build and from
separate mock-terminal/device acceptance. Keep the native SDK proof staging-only
and separate from server checkout. The task explicitly permits recording a
compatibility blocker instead of forcing an unsupported toolchain.
