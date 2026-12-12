# How updates reach people

Merging to `main` is all it takes. Nobody sends a file or deletes the app.

| Where | What happens |
| --- | --- |
| Website | On opening, the page compares its build with `version.json`. Newer: "There is a new update", OK, it reloads on the new version. |
| Phone and TV apps, most releases | On opening, the app reads a signed note. Newer: OK, about 1 MB of pages is fetched and the app reopens on them. No Android prompt. |
| Phone and TV apps, when the native part changed | OK downloads the whole APK (about 10 MB) and hands it to Android's installer, over the installed app. Android asks for "Update", and the first time also to allow Sahrae to install. |

No newer version: nothing is shown and nothing waits. Found more than 25 seconds
after opening, or while something plays: it is offered the next time Sahrae opens.

## Parts

- `src/services/updateCore.ts` the rules, `src/services/updates.ts` the work, `src/components/UpdateGate.tsx` the screen
- `android-overlay/.../Updater.java` the apps' side, reached through `/__update`
- `.github/scripts/update-stamp.mjs` writes the native part's id and the channels into the APK
- `.github/scripts/publish-update.sh` signs and publishes to the releases `update-phone` and `update-tv`
  (test builds: `test-update-phone-<branch>`, `test-update-tv-<branch>`)

## Good to know

- "The native part" is `android-overlay/`, `assets/`, `capacitor.config.ts`, the app's own workflow
  file and the Capacitor version. Changing any of them makes that release a whole-APK update.
- The note is signed with the key that signs the APK, so losing or changing that key would strand every installed app.
- New pages are on trial until the app reports it is up. If it never does, the previous pages return
  and that build is not offered on that device again.
- Do not delete the `update-phone` and `update-tv` releases.
- Apps older than this feature (phone 1.0.435, TV 1.0.265 and before) cannot update themselves: they need one last install by hand.
