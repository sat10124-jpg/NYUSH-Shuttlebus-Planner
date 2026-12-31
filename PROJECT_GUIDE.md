# Project guide

## Try the app

The public [web app](https://sat10124-jpg.github.io/NYUSH-Shuttlebus-Planner/) is the fastest way to try the shuttle planner. Open it in a browser; on a phone, you can also add it to the home screen.

The public site uses the `main` branch. The newer Capacitor app and Qilin redesign are on `native-alerts`, so the web site does not include every recent design change or native notification feature.

## App versions

- **Web/PWA:** The GitHub Pages link runs in a browser. It covers shuttle departures, class schedules, and the browser reminder flow.
- **Native iOS/Android:** The `native-alerts` branch adds Capacitor packaging and on-device scheduled reminders. Native iPhone installation requires a Mac with Xcode and device signing. A free Apple Personal Team install expires after seven days.
- **Campus-aware reminders:** The Qiantan geofence is still a preview and needs more real-phone testing.

For a quick demo, use the web link for the core planning flow and show the native build on your phone for native reminders.

## Branches

- `main`: public web/PWA version currently served by GitHub Pages.
- `native-alerts`: Capacitor source, native notification setup, Qilin design, and native build instructions.

GitHub Actions builds an iOS Simulator app and Android debug APK from `native-alerts`. A simulator app does not install on a physical iPhone.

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

They are generated Capacitor platform projects: `ios/` contains the Xcode project and iOS wrapper, while `android/` contains the Android Studio project and Android wrapper. They are generated locally and are not committed to GitHub.

Create the platform you need once after cloning:

```sh
npx cap add ios
# or
npx cap add android
```

Then use `npm run cap:ios` or `npm run cap:android` to build and sync the app and open the native project. Full setup steps are in the [README](README.md#native-app-build-and-install).

`dist/` is generated web output. `node_modules/` contains installed JavaScript packages. Neither is source code.
