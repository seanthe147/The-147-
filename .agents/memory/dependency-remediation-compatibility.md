---
name: Dependency remediation compatibility
description: Security update constraints for Expo tooling and version-based scanners
---

Prefer compatible-major security updates and exercise the tools, not just
TypeScript checks. Avoid open-ended minimum-version overrides for packages
whose major versions change module exports.

**Why:** An unbounded js-yaml override selected version 5, which removed the
default ESM export expected by Orval. Type checking passed but code generation
failed. Image-size changed its CommonJS export shape and removed synchronous
file-path input between majors; both need adapting in legacy Metro, while
the Buffer input API remains compatible.

**How to apply:** Include real OpenAPI generation and Metro asset processing
when updating these tools. Preserve the Node-20-compatible Undici line for
Expo Launch. For locally patched packages, a version-only vulnerability scan
can still flag the original version: report this explicitly, keep behavioral
regressions, and replace the backport with an upstream release when available.

Orval's inferred Zod major can differ from the consuming workspace package.
**Why:** A regenerated client selected Zod 4 APIs while the server schema package
still used Zod 3; generated fetch helpers also started requiring DOM iterables.
**How to apply:** Explicitly target the consumer's Zod major and run workspace
type checks after generation, not just before dependency updates. Security
migrations to Zod 4 must use the fixed implementation, not merely install a
newer package while continuing to import its bundled legacy `zod/v3` API.

Local security repairs must cover the files consumers actually execute.
**Why:** deepmerge ships separate source, CommonJS and UMD implementations;
patching only the source leaves its default runtime entrypoint vulnerable.
Also, filtering source keys alone misses poisoning while cloning a target.
**How to apply:** Test every distributed runtime entrypoint with hostile values
on both sides of a merge. Keep version-only scanner exceptions explicitly
linked to the tested patch and remove both when an upstream fix is available.

An upstream security fix may change the extraction contract even when the
consuming CLI still declares the older major version. Adapt the consumer's
streaming boundary rather than retaining a vulnerable archive parser solely
to preserve its old stream API.

**Why:** The maintained tar release moved from Node streams to web-readable
input and requires Node 22; the older Expo CLI uses tar as a writable stream
for template extraction. A version override alone would make that path fail
even though normal app exports and type checks pass.

**How to apply:** Confirm the real cloud build runtime before selecting the
archive parser major. Exercise template extraction, checksum, rename/filter,
selected files and stream-error behavior with a small offline fixture; avoid
mistaking an Expo export for coverage of the template download path.
