---
name: Expo workspace runtime isolation
description: Preserve separate supported runtimes for the kiosk and customer Expo apps.
---

Do not align every Expo app to the same SDK merely to resolve a monorepo bundling failure. Each app must resolve its own compatible React and React Native runtime.

**Why:** The kiosk and customer app intentionally use different Expo generations. pnpm peer resolution selected a sibling app's runtime: browser hooks crashed from duplicate React, and Android bundling reached incompatible native codegen.

**How to apply:** When checking a kiosk or copied web export, verify the actual resolved runtime belongs to that app, including deep platform-specific native imports. A browser export alone cannot establish that Android resolves the correct native runtime.
