---
name: Expo workspace runtime isolation
description: Preserve separate supported runtimes for the kiosk and customer Expo apps.
---

Do not align every Expo app to the same SDK merely to resolve a monorepo bundling failure. Each app must resolve its own compatible React and React Native runtime.

**Why:** The kiosk and customer app intentionally use different Expo generations. pnpm peer resolution selected a sibling app's runtime: browser hooks crashed from duplicate React, and Android bundling reached incompatible native codegen.

**How to apply:** When checking a kiosk or copied web export, verify the actual resolved runtime belongs to that app, including deep platform-specific native imports. A browser export alone cannot establish that Android resolves the correct native runtime.

Context-bearing libraries must also resolve consistently between local providers
and shared-package hooks, particularly React Query.

**Why:** Shared generated hooks selected the customer app's peer-resolved React
Query instance while the kiosk provided its own, causing “No QueryClient set”
even with a correctly mounted provider.

**How to apply:** Keep context libraries on the consuming app's singleton
resolution path and verify a shared hook actually renders, not just typechecks.

Declare Babel presets used by an app in that app's own build dependencies,
matching the installed Expo package's required range. Do not rely on Expo's
transitive dependency being resolvable from the application's Babel config.

**Why:** The kiosk's initial local Android export passed, but a clean cloud OTA
export failed to resolve `babel-preset-expo` under pnpm's isolated dependencies.
The native build and a local export were not proof of clean OTA reproducibility.

**How to apply:** Check direct resolution from the app, test its Babel config
against TypeScript syntax, and run a cold Android export after build-tool changes.
Keep these JavaScript build-tool repairs separate from native SDK upgrades.
