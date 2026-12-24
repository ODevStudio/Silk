# Silk

## Versions and upgrades

Silk updates must replace Silk in place, never create a second installation
or overwrite stock Streamline. The installation ID is `streamline.silk`.
Keep it unchanged in `skin-manifest.json` (`id`) and `src/version.js`
(`SKIN_ID`). Keep the display name `Silk`. Never append a version, branch,
theme or preview suffix to either identity. The ZIP filename is not the ID.

1. Check the latest release, existing preview ZIPs and the version already
   installed by the tester. Pick a higher, unused patch version for every
   different build. Do not rely on the checkout alone: local previews can
   be ahead of it. Do not reuse a version for different contents.
2. Keep the manifest version and `APP_VERSION` identical. For a repository
   version bump also update `package.json` and both root version fields in
   `package-lock.json`. For a ZIP-only preview, set the two runtime values
   in a staging copy and report that the checkout version has not changed.
3. Run `node --test test/version.test.mjs` and the relevant tests. For UI
   changes run `node scripts/check-silk.mjs --edge --languages` on Windows
   (omit `--edge` for Chromium). Use `node scripts/preview.mjs` for simulated
   data. A normal static server is not a simulator.
4. Use `Silk-X.Y.Z.zip` for a local tablet preview and `Silk.zip` for the
   GitHub release asset. Use the README package allowlist. Archive the
   intended files: `git archive HEAD` omits uncommitted changes. Never ship
   the simulator, development files or a GitHub source archive as the asset.
5. Reopen the finished ZIP, not just the source tree. Check for one root
   `skin-manifest.json`, root `index.html`, `src/version.js` and the license.
   Check the ID and version pair again, verify the changed files against
   the intended build and report the archive SHA-256.

## Verify replacement

Regression to check: on Decaid 0.9.6 (3628), the tablet user reported one
Silk 0.2.71 entry and two 0.2.72 entries. Both local archives declared
`streamline.silk`. Decaid's Windows storage test (revision `e8642b02`)
kept one entry and one folder through that sequence. The tablet's installed
IDs and the cause were not confirmed.

On an isolated Decaid test instance, install the previous ZIP, then the
new ZIP without uninstalling first, then the same new ZIP again. After each
step expect **one** Silk entry, ID `streamline.silk`, with the expected
version. Check the selected skin and the version actually running after
reopening it. Verify a visible change from the new build. Package checks
alone do not establish that Decaid upgraded or reloaded the skin.

For an offline check, follow Decaid's `test/webui_storage_install_test.dart`
fixture. Use temporary storage and pass the actual ZIPs to `installFromPath`.
Check both the installation folders and `installedSkins` after each step.
This tests replacement, not Android's file picker, selector or WebView.

If multiple Silk entries appear, stop reinstalling. Record the Decaid
version, installation method, and each entry's name, ID, version and source.
Compare the installed list (`GET /api/v1/webui/skins`) and the default
(`GET /api/v1/webui/skins/default`) on the test instance. Distinguish
multiple entries from one updated installation with an old page still open.
Do not guess from display names, delete skins, clear app data or change the
ID to work around duplicates. Report any verification that was not run.

Never install, switch, reload or exercise a skin on a connected espresso
machine as part of these checks. Leave the user's tablet unchanged unless
explicitly authorized. Keep previews local; do not push, tag, publish or
change repository visibility without an explicit request.
