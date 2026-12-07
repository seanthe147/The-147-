---
name: Expo cloud build source
description: Source verification and approval boundaries for connected Expo cloud builds.
---

Before requesting a build through connected Expo tooling, verify the selected linked GitHub ref contains the audited release source and its intended native build profile. Do not assume GitHub `main` matches the Replit workspace.

**Why:** A cloud request resolved an older GitHub release without the audited scene support or supported Xcode image, even though the local workspace had both. The request had to be cancelled and produced no useful release evidence.

**How to apply:** Compare the remote ref's release identity, native configuration, and build profile before consuming an approved build allowance. Use an explicitly selected release/test ref for source synchronization. Keep automatic submission disabled for build-only approval; separately verify internal TestFlight distribution. Native device results remain required even after a successful cloud build.

A successful GitHub fetch does not prove that the saved credential can push. Prefer secure runtime credentials over tokens embedded in repository URLs.

**Why:** Reading the older remote source succeeded, but pushing was rejected because saved credentials were stale. A different existing project credential was valid. Read-only access and write authorization were separate checks.

**How to apply:** Verify the user-authorized write using an existing credential without displaying its value or storing it in a remote URL. Do not infer that all project credentials are invalid from one stale credential, and do not expose raw authenticated remote URLs while diagnosing failures.

Audit configured native file inputs against the actual cloud-source checkout or explicit cloud file provisioning, not just local filesystem existence.

**Why:** A locally present Firebase Android client file passed local configuration checks but was excluded by Git ignore rules. A paid GitHub-sourced build reached Android prebuild and failed because that required input was absent.

**How to apply:** Before requesting a metered native build, check that required icons, configuration files, and plugin inputs are tracked or securely provisioned for the selected cloud environment. Preserve intentional privacy rules unless the owner approves a change; never add private service-account keys to source control.

Keep the Android Firebase client configuration private in Expo rather than committing it to GitHub.

**Why:** The owner explicitly chose private Expo file provisioning when the GitHub-sourced build could not receive the ignored local file.

**How to apply:** Preserve the Firebase Git ignore rules and supply the required client file through the production cloud environment. This concerns source-file storage; Firebase client settings are still embedded in the Android app by design. Private service-account keys must never be embedded in the client or committed.

Use structured, validated Git tree data for source comparisons rather than
assuming that a returned shell transcript preserves every delimiter and line.

**Why:** A shell transcript used for a tree comparison lost tab separators and
part of its output. Parsing it naively produced missing paths and a false
difference list, while a structured read produced the complete tree.

**How to apply:** Reject missing paths, invalid hashes and truncated trees
before synchronizing source. Compare remote blob hashes to verified local
bytes; do not treat a successful shell exit as proof the parsed listing is
complete.

Verify the complete runtime workspace dependency source, not only app files,
lockfiles and package manifests. Typecheck the actual remote release snapshot,
not merely a newer local workspace.

**Why:** A kiosk release synchronized the new welcome screen but retained an
older shared generated API client. Metro/Hermes compiled successfully, yet the
missing imported function crashed its first render on Android. Local typechecks
and browser tests exercised the newer shared client and could not catch that
different cloud source.

**How to apply:** Traverse `workspace:` dependencies and compare their source
blob hashes too. Run a release-snapshot typecheck before requesting metered
native compilation or publishing an update. Do not remove a screen or suppress
its missing import to conceal an incomplete source synchronization.

Workflow files are looked up relative to the linked Expo app's base directory,
which can differ from the Git repository root.

**Why:** An OTA workflow at the repository root validated successfully, but the
run could not find it because the linked project searched under the kiosk app.
Schema validation alone did not validate file placement.

**How to apply:** Keep the workflow under the selected app's `.eas/workflows`,
and assert the app identity, native runtime and API isolation before publication.

An accepted cloud workflow can remain in progress without worker log URLs
before eventually succeeding. Missing logs alone do not establish an app-code
failure or justify starting a duplicate publication.

**Why:** A trial OTA remained in progress without errors or processing logs,
then published from the approved source without another run or code changes.

**How to apply:** Keep the existing run, use bounded status/delivery checks,
and distinguish submitted from published. After success, verify its source,
update output and native channel delivery before declaring it available.

Verify API-dependent OTAs against the API address embedded in the installed
trial, not just a healthy local preview.

**Why:** A source-matched customer check-in release passed local service tests,
but the public API used by the installed kiosk still returned an older route
table. Publishing the client first would have broken check-in.

**How to apply:** Gate publication on the required public response contract and
the simulation-only identity using fixed test fixtures. Apply compatible server
changes first. Do not bypass rollout order by switching to a different origin,
using live API routes or weakening trial safeguards.
