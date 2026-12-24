# Silk

Silk is a browser-based skin for Decent Espresso machines running Decaid.
It is an independent derivative of [Streamline.js 0.2.41](https://github.com/decentespresso/streamline-js/commit/6b7dec618309f62d5f95e6a7433df7800f8cf1a5).

## Dashboard

Swipe the profile deck, tap a card or use the arrow keys to switch.
Hold a card to edit or replace a favorite. **Profiles** opens
the searchable library. The deck, library and favorite picker show the
programmed peak pressure, peak flow and starting temperature when available.
A check marks the loaded profile while the highlight follows your preview.
The star in the toolbar filters
favorites; each row's star assigns, replaces or clears a favorite without
loading that recipe. Empty slots are only shown when assigning a favorite.
Confirm to load the selected profile. An active non-favorite gets its own
temporary card without displacing any of the five saved profiles.

The header shows water and steam temperatures, tank level and connected
scale weight. The wave icon reflects the calibrated tank volume, even
when the number is in millimetres. Tap the weight to tare. Bengle adds
the cup warmer and, with the probe attached, milk temperature. When DYE2
is enabled, the tabs below the clock switch between profile favorites (P),
automatic favorites (F) and recipes (R).

The dashboard favors large tappable readings. Tap a value for a ruler,
keyboard entry and recent values. Move the scale or tap a marked value,
then Save. Open Settings from the top bar for more options. The labels and
readings open the same picker. Hold a saved preset there to edit it;
the settings icon in the grind picker opens grinder management.
Steam time, steam flow, hot water volume and water temperature each have
their own field. With an active milk temperature target, milk temperature
replaces steam time, not steam flow.
During extraction the disabled adjustments give way to live readings.
Tap the chart to expand it. Tap again or press Escape to return. The
button beside the profile name switches between brew focus and the
dashboard during extraction. Neither view interrupts the shot.
Below the chart, select Summary, Preinfusion or Extraction for the
displayed shot. History, profiles and the editor still use the Streamline chart
and data model.

Open **Theme** on the dashboard and turn on **Reduced animations** to
skip animated zooms, panel transitions and decorative motion on this device.
The switch is off by default. Silk still respects the system's reduced
motion preference when the switch is off.

**Orbit** opens when Decaid reports steam, hot water or a group flush, including
starts from the group head. Tap the operation name to see the dashboard or
the gauge icon to bring Orbit back. Neither action stops the machine.

- **Steam** shows delivery time or, with an armed milk probe, milk temperature.
  The steam timer pauses during warm-up and breaks.
- **Water** shows estimated volume, measured flow and the target temperature.
- **Flush** shows the timer, group temperature and estimated volume.

The `≈` sign marks volume estimated from flow since Silk first saw delivery.
A missing reading shows as `--`. Orbit does not control automatic stopping.

## Local preview

Run `node scripts/preview.mjs` with Node 22 and visit
[127.0.0.1:49371](http://127.0.0.1:49371/). The server binds to loopback
and injects sample data only in the preview. Add `?theme=light` or
`?theme=dark` to choose a theme. Add `&ghc` to simulate a machine with
its own group-head controls or `&milk` for a simulated Bengle milk probe.
The demo exercises the dashboard, not an
entire Decaid server: it does not persist to a machine, simulate every
device capability, or implement firmware, account, plugin or maintenance services.
Serving the production files directly, without this preview server, is
**not** a simulator.

## Install

Use the Silk ZIP in Decaid's Launcher > Skins > cogwheel > Install skin >
ZIP file. The install ID is `streamline.silk`. It does not replace the
stock skin, but **uses the same Decaid workflow, profiles, favorites and
shared settings**. Changes made in the installed skin can affect the machine
and other skins. The [original manual](https://github.com/decentespresso/streamline-js/blob/6b7dec618309f62d5f95e6a7433df7800f8cf1a5/README.md) describes the stock layout.

The skin shows a scale-loss warning once per shot, as in Streamline.
Decaid can also flag an unconfirmed zero while a scale is connected.
The warning does not control Bengle's firmware stop. Do not tare during a pour.

## Development

Run `npm ci`, `npm test`, and `npm run build`. With Playwright Chromium
installed, run `node scripts/check-silk.mjs` (or add `--edge` on Windows).
Add `--languages` to check the adjustment labels in every selectable
language at both phone and tablet sizes.
Run `npm run build:locales` after changing the translation sheet or its English fallbacks.
For a local performance run, `node scripts/measure-silk.mjs --edge` uses 100 simulated
profiles and a 67 ms sensor interval. It measures startup, idle, navigation and a shot
with 4x CPU throttling. Pass `--native` to run without throttling.

Build a local ZIP from a committed revision with:

```sh
git archive --format=zip -o ../Silk.zip HEAD index.html share.html dye-return.html skin-manifest.json src LICENSE.txt
```

## License

Silk modifies the Streamline.js dashboard, controls, themes and settings.
It retains the original Decent Espresso copyright and
[GPL-3.0-or-later notice](LICENSE.txt). See the [GNU GPL v3](https://www.gnu.org/licenses/gpl-3.0.html)
for the full terms. The [Lucide icons](src/ui/lucide/LICENSE) and
[keypress sound](src/sounds/README.md) retain their upstream notices.
