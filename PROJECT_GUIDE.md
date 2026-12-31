# Project guide

## Current app

The latest Qilin design and native notification setup are on the `native-alerts` branch. For a presentation, run that build on your iPhone and show it live.

The public GitHub Pages site comes from `main`, which is an older web version. It does not have the latest Qilin design or native notification behavior, so it is not the current app demo.

## Run the native app on iPhone

On a fresh Mac checkout:

```sh
git clone --branch native-alerts https://github.com/sat10124-jpg/NYUSH-Shuttlebus-Planner.git
cd NYUSH-Shuttlebus-Planner
npm install
npx cap add ios
npm run cap:ios
```

If you already have a local `ios/` project:

```sh
git switch native-alerts
git pull origin native-alerts
npm run cap:ios
```

The script builds and syncs the web files and Capacitor plugins, prepares the app icon, then opens Xcode. Choose the connected iPhone as the run destination and press **Run**. In **Signing & Capabilities**, use **Automatically manage signing** and your own **Personal Team**. Your friend does not need to add their Apple Account to Xcode.

A free Apple Personal Team install is for development and expires after seven days. Installing on someone else's iPhone requires connecting it to a Mac with Xcode, pairing it, and enabling Developer Mode.

## Run the native app on Android

On a fresh checkout, run `npm install`, then:

```sh
npx cap add android
npm run cap:android
```

The script builds and syncs the app and opens Android Studio. Android Studio and its Android SDK are required.

## App status

- The native build has on-device scheduled local notifications.
- The Qiantan campus geofence is a preview and needs more real-phone testing.
- GitHub Actions builds an iOS Simulator app and an Android debug APK. The iOS Simulator build cannot be installed on a physical iPhone.
- The web app and native app are separate build paths. Changes in `native-alerts` do not update the current GitHub Pages site automatically.

## Branches

- `main`: older web/PWA version currently served by GitHub Pages.
- `native-alerts`: current Capacitor app source, Qilin design, notification setup, and native build instructions.

## Repository structure

```text
.github/workflows/mobile-build.yml  Builds iOS Simulator and Android debug artifacts
assets/shuttle-ui/                  Header, hero, and bottom-tab PNG artwork
app.js                              Schedule, class, reminder, and app behavior
app.py                              Small local web server for preview
capacitor.config.ts                 Capacitor app ID, name, and web output folder
icon.svg                            Web/PWA vector icon
index.html                          App page structure and navigation
manifest.webmanifest                PWA name, colors, and install icons
package.json                        Build, Capacitor sync, and platform-open commands
scripts/prepare_native.py           Prepares the app icon for native builds
shuttle-app-icon.png                App icon artwork
shuttle-notification.wav            Native notification sound asset
styles.css                          App layout, colors, responsive styles, and animation
sw.js                               Service-worker cache and offline behavior
vite.config.js                      Web asset build configuration
```

### What are `ios/` and `android/`?

These are generated Capacitor platform projects. `ios/` contains the Xcode project and iOS wrapper; `android/` contains the Android Studio project and Android wrapper. They are not committed to GitHub because Capacitor can create them from the tracked app config and plugins.

Create the platform once after a fresh clone with `npx cap add ios` or `npx cap add android`. After that, use `npm run cap:ios` or `npm run cap:android` to rebuild, sync, and open the project.

`dist/` is generated web output. `node_modules/` contains installed JavaScript packages. Neither is source code.
