# Silk

Silk is an independent skin for Decent Espresso machines running [Decaid](https://github.com/decentespresso/decaid). Choose a profile, set your dose and yield, then follow pressure, flow and weight as the shot runs.

[Install Silk](#install-silk) · [Download Silk.zip](https://github.com/ODevStudio/Silk/releases/latest/download/Silk.zip) · [Release notes](https://github.com/ODevStudio/Silk/releases/latest)

## Introduction video

26 seconds, silent · [Download MP4 (1080p, 60 fps)](https://github.com/ODevStudio/Silk/releases/download/v0.2.74/Silk-Introduction.mp4)

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/preview/dashboard.png">
  <img src="docs/preview/at-the-bar.avif" alt="Silk follows an espresso shot, milk temperature, hot water and a group flush, then shows all four themes">
</picture>

## Install Silk

In Decaid, open **Launcher > Skins**, tap the cogwheel and choose **Install skin**.

### From GitHub (recommended)

1. Choose **GitHub Release**.
2. In **Repository**, enter `ODevStudio/Silk`, not the full URL. Leave **Asset name** blank.
3. Tap **Install**. Decaid downloads the latest release.

### From a ZIP file

1. Download [Silk.zip](https://github.com/ODevStudio/Silk/releases/latest/download/Silk.zip) to your tablet or computer. Choose **Silk.zip**, not **Source code (zip)**.
2. Leave it zipped. In **Install skin**, choose **ZIP file** and select **Silk.zip**.

After either method, select **Silk** under **Active Skin** and tap **Go to skin** (**Open in Browser** on Linux).

**Updating?** On Decaid versions that support side-by-side installations, use the same GitHub source to update in place. Each local ZIP import creates a separate copy. Check the version under **Active Skin** before opening Silk.

<details>
<summary>Install the development build instead</summary>

Choose **GitHub Branch**. Enter `ODevStudio/Silk` in **Repository**, leave **Branch** set to `main` and tap **Install**. Select **Silk** under **Active Skin** and tap **Go to skin**.

</details>

> [!IMPORTANT]
> Silk installs alongside Streamline as `streamline.silk`. Both skins use the same Decaid workflow, profiles, favorites and shared settings. Changes in Silk can affect the machine and other skins.

<a name="at-the-bar"></a>

## Using Silk

On machines with **group-head controls**, start and stop at the group head. Silk shows the chart or gauge automatically. Only machines without those controls show **Coffee**, **Water**, **Steam** and **Flush** buttons on screen.

| Espresso · Classic Dark | Milk temperature · Satin Pearl |
| :---: | :---: |
| ![Pressure, flow and weight during extraction](docs/preview/espresso.png) | ![Milk probe reading and target temperature during steaming](docs/preview/milk.png) |
| **Hot water · Classic Light** | **Group flush · Satin Graphite** |
| ![Estimated hot water volume, target temperature and flow](docs/preview/water.png) | ![Flush countdown, group temperature and estimated volume](docs/preview/flush.png) |

*The screenshots and film use simulated readings and the group-head layout.*

### Before a shot

<picture>
  <source media="(prefers-color-scheme: light)" srcset="docs/preview/light.png">
  <img alt="Silk dashboard with the Adaptive profile, an 18 g dose, a 36 g target and the last shot chart" src="docs/preview/dashboard.png">
</picture>

- **Profiles:** Swipe, tap a card or use the arrow keys to browse. Open **Profiles** to search. The highlight follows your preview. The check mark stays on the loaded profile until you confirm a change.
- **Favorites:** Hold a card to edit or replace it. Loading a profile outside your five favorites adds a temporary card.
- **Quick adjustments:** Tap a label or value. Use the ruler, type a number or choose a recent value, then tap **Save**. Hold a preset to edit it.
- **Scale:** Tap the weight in the header to tare **before** brewing. Do not tare during a pour.

### During and after a shot

Live readings replace the adjustments during extraction. Use the button next
to the profile name to switch between brew focus and the dashboard. Tap the
chart to expand it. Tap again or press Escape to return. Neither action
interrupts the shot.

Below the chart, select **Summary**, **Preinfusion** or **Extraction** to review
the shot.

Silk shows Streamline's scale-loss warning once per shot. Decaid can also
report an unconfirmed zero while the scale is still connected. The warning
does not control Bengle's firmware stop.

### Steam, water and flush

The **Orbit** gauge opens when Decaid reports an operation. Tap the operation
name to see the dashboard or the gauge icon to return. Changing views does
not stop the machine. Orbit does not control automatic stopping.

- **Steam** shows time or, with an active milk probe target, milk temperature. The timer pauses during warm-up and breaks.
- **Water** shows estimated volume, measured flow and target temperature.
- **Flush** shows the countdown, group temperature and estimated volume.

`≈` marks volume estimated from flow since Silk first detected delivery.
`--` means a reading is unavailable.

### Appearance and equipment

Open **Theme** to switch between Classic Light, Classic Dark, Satin Pearl and
Satin Graphite. Turn on **Reduced animations** to skip zooms, panel transitions
and decorative motion on this device. The switch is off by default. Silk also
respects the system's reduced motion preference.

<details>
<summary>Profile details, tank readings, Bengle and DYE2</summary>

- Profile cards, the library and the favorite picker show programmed peak pressure, peak flow and starting temperature when available.
- The library's toolbar star filters favorites. A row's star lets you assign, replace or clear a favorite without loading the profile. Empty slots appear only when assigning a favorite.
- Open **Settings** from the top bar. To manage grinders, tap the settings icon in **Grind size**.
- The header shows water and steam temperatures, tank level and scale weight. The wave icon reflects calibrated tank volume even when the reading is in millimetres. Older WebViews show a solid wave icon instead of the fill gradient.
- Steam time, steam flow, hot water volume and water temperature have separate controls. On Bengle, the header also shows the cup warmer and, with the probe attached, milk temperature. A milk temperature target replaces steam time, not steam flow.
- With DYE2 enabled, the tabs below the clock switch between profile favorites (**P**), automatic favorites (**F**) and recipes (**R**). Recipe buttons show names only. Choose **P** to see profile targets and icons.

</details>

## Development

<details>
<summary>Preview the dashboard without a machine</summary>

With Node.js 22, run `node scripts/preview.mjs` and open
[127.0.0.1:49371](http://127.0.0.1:49371/).

- [Group-head controls, Satin Graphite](http://127.0.0.1:49371/?ghc&theme=dark&style=satin)
- [On-screen controls and a simulated Bengle milk probe, Satin Pearl](http://127.0.0.1:49371/?milk&theme=light&style=satin)

Use `?theme=light` or `?theme=dark` for the Classic themes. Add `&ghc` for
group-head controls or `&milk` for the milk probe.

The preview server binds to loopback and injects sample data. It does not
write to a machine or simulate every device capability, firmware, account,
plugin or maintenance service. Serving the production files directly is
**not** a simulator.

</details>

<details>
<summary>Build, test and package Silk</summary>

```sh
npm ci
npm test
npm run build
```

- With Playwright Chromium installed, run `node scripts/check-silk.mjs`. Add `--edge` on Windows or `--languages` to check adjustment labels in every selectable language at phone and tablet sizes.
- Run `npm run build:locales` after changing the translation sheet or its English fallbacks.
- Run `node scripts/measure-silk.mjs --edge` to measure startup, idle, navigation and a shot with 100 simulated profiles, a 67 ms sensor interval and 4x CPU throttling. Pass `--native` to disable throttling.

Package a committed revision:

```sh
git archive --format=zip -o ../Silk.zip HEAD index.html share.html dye-return.html skin-manifest.json src LICENSE.txt
```

</details>

## Credits and license

Silk is based on [Streamline.js 0.2.41](https://github.com/decentespresso/streamline-js/commit/6b7dec618309f62d5f95e6a7433df7800f8cf1a5).
It changes the dashboard, controls, themes and settings. History, profiles
and the editor retain Streamline's chart and data model. See the
[original manual](https://github.com/decentespresso/streamline-js/blob/6b7dec618309f62d5f95e6a7433df7800f8cf1a5/README.md)
for the stock layout.

Silk retains the Decent Espresso copyright and
[GPL-3.0-or-later notice](LICENSE.txt). See the [GNU GPL v3](https://www.gnu.org/licenses/gpl-3.0.html)
for the full terms. The [Lucide icons](src/ui/lucide/LICENSE) and
[keypress sound](src/sounds/README.md) retain their upstream notices.
