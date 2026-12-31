# Interviewer and project guide

## Fastest way to try the project

The public [web/PWA demo](https://sat10124-jpg.github.io/NYUSH-Shuttlebus-Planner/) is the easiest link to share with interviewers. It runs in a browser and can be added to a phone's home screen.

The public demo is served from the `main` branch. The newer Capacitor app and its Qilin redesign are on `native-alerts`, so the live Pages demo does not include every change from that branch. The web demo does not run native iOS or Android notification plugins.

For a presentation, share the web demo for self-guided testing, then show the native build on your own iPhone if you want to demonstrate scheduled local notifications. The optional campus geofence is still experimental and should be presented as in progress.

## What interviewers can test

- Choose a shuttle direction and review departures.
- Add recurring classes and check the upcoming-class view.
- Adjust the walk-to-stop buffer and see the leave-by times.
- Try the browser schedule and reminder flow.

For phone-level reminders, use a native build. With a free Apple Personal Team, an iPhone build is a development install rather than a one-link public install; it needs Xcode signing and the profile expires after seven days. Interviewers do not need to install Xcode just to try the web demo.

## Branches

- `main`: the public web/PWA version currently served by GitHub Pages.
- `native-alerts`: Capacitor iOS and Android source, local notification support, campus-geofence preview, current Qilin design, and native setup instructions.

The latest native build workflow is [GitHub Actions run 51](https://github.com/sat10124-jpg/NYUSH-Shuttlebus-Planner/actions/runs/52900271012). It successfully built an iOS Simulator app and an Android debug APK. The iOS simulator artifact cannot be installed on a physical iPhone; use Xcode on a Mac for that.

## Repository map

```text
.github/workflows/mobile-build.yml  Builds the iOS simulator app and Android debug APK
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

### About `ios/` and `android/`

These folders are generated Capacitor platform projects. `ios/` is the Xcode workspace and iOS wrapper; `android/` is the Android Studio project and Android wrapper. They are not committed to the repo. This keeps generated platform files out of the source branch and lets Capacitor create them from the tracked config and plugins.

On a fresh clone, create the platform you need once with `npx cap add ios` or `npx cap add android`. After that, `npm run cap:ios` or `npm run cap:android` builds and syncs the web app and plugin changes, then opens the native project. See the native section in [README](README.md#native-app-build-and-install) for full commands and signing steps.

`dist/` is generated web output and `node_modules/` contains installed JavaScript packages. Neither is source code that interviewers need to edit.
