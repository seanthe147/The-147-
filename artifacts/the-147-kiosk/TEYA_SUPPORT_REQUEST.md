# Teya compatibility guidance request

Send to: **partnersupport@teya.com**

Status: **Draft only — not sent.** No credentials or merchant details are needed
for this initial compatibility question.

## Subject

POSLink Android SDK 1.10.0 — supported toolchain for Expo 54 kiosk

## Message

Hello Teya Partner Support,

We are preparing a staging-only POSLink integration for an existing Android
kiosk. The kiosk runs on a Sunmi TS2 (Android 9/API 28); the card machine is a
separate device, not an All-in-One installation. Initial payment testing will
use your mock terminal app, not our production terminal.

Our installed kiosk baseline is:

- Expo 54.0.37 / React Native 0.81.5
- minSdk 24; compileSdk 36; targetSdk 36
- Android Gradle Plugin 8.11.0
- Kotlin 2.1.20
- Gradle wrapper 8.14.3 in the existing generated Android project

These are installed dependency/catalog and generated-project inputs, not a
successful native SDK build.

We checked your current Android getting-started guide and Maven Central on
3 December 2026. The selected stable release is
`com.teya.epos:unified-sdk:1.10.0`.

The guide lists compileSdk 37, AGP 8.13.2 and Kotlin 2.3.0 as minimums.
The published `unified-sdk-poslink-android:1.10.0` AAR confirms
`minCompileSdk=37`; its Kotlin module metadata is 2.4.0 and its Gradle metadata
depends on Kotlin stdlib 2.4.10. Android's AGP 8.13 release notes list a maximum
supported API of 36.1. Your current sample uses compileSdk 37, AGP 8.13.2 and
Kotlin 2.3.10.

Could you please confirm:

1. What exact supported compileSdk, AGP, Gradle and Kotlin combination should
   consume SDK 1.10.0, including release D8/R8 processing? Is the sample's
   API-37/AGP-8.13.2 combination explicitly supported despite Android's table?
2. If our Expo 54 baseline cannot use that combination, is there a specific
   older SDK release you still support with our toolchain? Please confirm its
   supported lifetime and whether it includes pairing setup and
   `subscribeToPayment` for process-restart recovery. We do not want to guess
   a release or suppress compatibility checks.
3. Do you have a supported React Native/Expo native integration reference or
   known Kotlin/KSP/Compose constraints? Expo 54's installed KSP lookup ends
   at Kotlin 2.2.20, so simply changing Kotlin requires further validation.

We also plan to use `AuthConfig.Managed` with development pairing-application
credentials injected into Android-only build inputs, never JavaScript.
We understand that secrets embedded in an APK remain extractable. Please
confirm whether this is your supported provisioning approach for a restricted
staging APK and whether you require additional controls or credential rotation.

References:

- https://docs.teya.com/epos-sdk/poslink/android/getting-started
- https://repo.maven.apache.org/maven2/com/teya/epos/unified-sdk-poslink-android/1.10.0/unified-sdk-poslink-android-1.10.0.module
- https://developer.android.com/build/releases/agp-8-13-0-release-notes
- https://github.com/teya-engineering/unified-epos-sdk/tree/main/android-samples/poslink/EposPosLinkExample

Thank you.

## Handling the reply

Share only Teya's technical guidance, not client secrets, tokens, pairing
codes or account/customer details. Before resuming integration, recheck the
recommended artifact's actual metadata against its supported toolchain and
the kiosk's installed Expo dependencies. A support reply is compatibility
guidance, not evidence of a successful build or device test.
