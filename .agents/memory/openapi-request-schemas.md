---
name: OpenAPI request schemas
description: Avoiding duplicate exports from the current Orval and Zod generators.
---

Prefer named component schemas referenced by `$ref` for new JSON request bodies.

**Why:** With this workspace's Orval/Zod split generation and barrel exports, an inline request body produced the same `Get…Body` export in both generated API and generated type modules. Generation completed but the library build failed with duplicate exports.

**How to apply:** Define a distinct named request component and reference it from the operation. Run the complete codegen command, including its final library typecheck, before treating generated output as valid.
