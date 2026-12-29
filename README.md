[![](https://img.shields.io/github/release/VitisEK/temperature-thermometer-card/all.svg?style=for-the-badge)](https://github.com/VitisEK/temperature-thermometer-card/releases)
[![hacs_badge](https://img.shields.io/badge/HACS-Default-41BDF5.svg?style=for-the-badge)](https://github.com/hacs/integration)
[![](https://img.shields.io/github/license/VitisEK/temperature-thermometer-card?style=for-the-badge)](LICENSE)
[![](https://img.shields.io/badge/MAINTAINER-%40VitisEK-red?style=for-the-badge)](https://github.com/VitisEK)
[![](https://img.shields.io/badge/GitHub%20Sponsors-SUPPORT-EA4AAA?style=for-the-badge&logo=githubsponsors&logoColor=white)](https://github.com/sponsors/VitisEK)
[![](https://img.shields.io/badge/COMMUNITY-FORUM-success?style=for-the-badge)](https://community.home-assistant.io)

# Temperature Thermometer Card (Lovelace)

![Example](images/example.png)

`temperature-thermometer-card` is a custom Lovelace card for Home Assistant that displays the current temperature as an SVG thermometer and (optionally) a min/max table for **today / month-to-date / year-to-date**.

- ✅ **Framework-free**: Pure `HTMLElement` + `SVG` (no Lit/React), safe for the HA mobile app.
- ✅ **Monthly/Yearly via LTS**: uses **Long Term Statistics (Recorder statistics)** for month/year, so it still works even when short-term history is not available.
- ✅ “Mercury” **spectrum color** with configurable optimum (default **20 °C**).
- ✅ Configurable thermometer scale (`scale_min` / `scale_max`).
- ✅ Optional debug banner.


---

## Features

- **Current value** shown as a large number next to (or below) the thermometer
- **SVG thermometer** with configurable scale range
- **Color modes**
  - `spectrum` (default): automatic spectrum color based on temperature, with a configurable optimum point (yellow)
  - `static`: fixed fill color from `theme_colors.fill`
- **Min/Max table** (optional) for:
  - Daily (today)
  - Monthly (month-to-date)
  - Yearly (year-to-date)
- **Hybrid statistics fetching**
  - Daily uses short-term history (REST) for better precision
  - Month/Year use Long Term Statistics (WebSocket) to avoid history retention limits
- **Editor support** (basic) using `ha-form`

## Supported languages

The card and visual editor follow the language selected in your Home Assistant profile. Open cards update when the language changes. Unsupported languages and missing translations fall back to English. Portuguese has separate catalogs for Portugal and Brazil.

| Language | Code |
|---|---|
| English | `en` |
| German | `de` |
| Dutch | `nl` |
| French | `fr` |
| Spanish | `es` |
| Italian | `it` |
| Polish | `pl` |
| Czech | `cs` |
| Swedish | `sv` |
| Portuguese | `pt` |
| Brazilian Portuguese | `pt-BR` |
| Norwegian Bokmål | `nb` |
| Danish | `da` |
| Finnish | `fi` |
| Slovak | `sk` |

Omit `title` to use the translated default. The card displays custom titles and units as entered and respects your Home Assistant number-format preference.

---

## Installation

### Option A: HACS (recommended)

1. In HACS, add this repository as a **Custom repository** (Category: **Lovelace**).
2. Install the card.
3. Ensure the resource is added (often automatic). If not, add it manually:
   - **Settings → Dashboards → Resources → Add Resource**
   - URL examples:
     - `/hacsfiles/temperature-thermometer-card/temperature-thermometer-card.js`
     - `/local/temperature-thermometer-card.js` (manual install)
   - Type: **JavaScript Module**
4. Reload Lovelace (or restart Home Assistant if needed).

### Option B: Manual

1. Copy `temperature-thermometer-card.js` to:
   - `/config/www/temperature-thermometer-card.js`
2. Add a Lovelace resource:
   - **Settings → Dashboards → Resources → Add Resource**
   - URL: `/local/temperature-thermometer-card.js`
   - Type: **JavaScript Module**
3. Reload Lovelace.

---

## Usage

### Basic

```yaml
type: custom:temperature-thermometer-card
entity: sensor.outdoor_temperature
title: Outdoor Temperature
```

### With min/max table (daily/monthly/yearly)
```yaml
type: custom:temperature-thermometer-card
entity: sensor.outdoor_temperature
title: Outdoor Temperature
show_table: true
sections:
  - daily
  - monthly
  - yearly
```

### Place value below the thermometer
```yaml
type: custom:temperature-thermometer-card
entity: sensor.outdoor_temperature
title: Outdoor Temperature
value_position: below
```

### Custom thermometer scale
```yaml
type: custom:temperature-thermometer-card
entity: sensor.outdoor_temperature
title: Outdoor Temperature
scale_min: -30
scale_max: 50

type: custom:temperature-thermometer-card
entity: sensor.outdoor_temperature
title: Outdoor Temperature
color_mode: static
theme_colors:
  fill: "#ff0000"
```

### Spectrum with custom optimum
```yaml
type: custom:temperature-thermometer-card
entity: sensor.outdoor_temperature
title: Outdoor Temperature
optimum: 22
color_mode: spectrum
```

### Font sizes
```yaml
type: custom:temperature-thermometer-card
entity: sensor.outdoor_temperature
title: Outdoor Temperature
font_sizes:
  value_rem: 1.8
  table_rem: 1.0
  title_rem: 1.0
```

### Debug banner
```yaml
type: custom:temperature-thermometer-card
entity: sensor.outdoor_temperature
title: Outdoor Temperature
debug_banner: true
```

## Configuration

### Required

| Key | Type | Description |
|---|---|---|
| `entity` | string | Entity whose state is a numeric temperature (typically `sensor.*`). |

### Optional

| Key | Type | Default | Description |
|---|---:|---:|---|
| `title` | string | Localized “Temperature” | Card header/title. |
| `unit` | string | auto | Overrides the unit (otherwise uses `unit_of_measurement`). |
| `precision` | number | `1` | Number of decimal places for displayed values. |
| `show_table` | boolean | `true` | Show/hide the min/max table. |
| `sections` | array | `['daily','monthly','yearly']` | Which rows to display in the table (order matters). |
| `stats_interval` | number | `300` | Refresh interval (seconds) for min/max calculations. |
| `debug_banner` | boolean | `false` | Shows a small banner with version + entity (top-right). |
| `font_sizes` | object | `{ value_rem:1.6, table_rem:1.0, title_rem:1.0 }` | Font sizes in `rem`. |
| `value_position` | string | `left` | Value placement: `left` or `below`. |
| `scale_min` | number | `-20` | Minimum value for thermometer scale. |
| `scale_max` | number | `40` | Maximum value for thermometer scale. |
| `optimum` | number | `20` | “Optimum” point for the spectrum (yellow at this temperature). |
| `color_mode` | string | `spectrum` | `spectrum` or `static` (uses `theme_colors.fill`). |
| `theme_colors` | object | `{}` | Optional color overrides. |

### `font_sizes`

Font sizes are in `rem`.

```yaml
font_sizes:
  value_rem: 1.6
  table_rem: 1.0
  title_rem: 1.0
```

### `theme_colors`

Optional color overrides.

Supported keys:
- `tube`: thermometer tube stroke color
- `fill`: thermometer “mercury” fill color (used only when `color_mode: static`)

Example:

```yaml
theme_colors:
  tube: "var(--secondary-text-color)"
  fill: "#ff0000"
```

Supported keys:
- `tube`
- `fill`

Example:

```yaml
type: custom:temperature-thermometer-card
entity: sensor.outdoor_temperature
title: Outdoor Temperature
color_mode: static
theme_colors:
  tube: "var(--secondary-text-color)"
  fill: "#ff0000"
```
## How min/max is computed

The card uses a **hybrid approach**:

### Daily (today)
Uses short-term History (REST API) for better precision during the day:

- Endpoint: `history/period/<start>?filter_entity_id=<entity>&end_time=<end>&minimal_response=1&no_attributes=1`

### Monthly / Yearly (month-to-date, year-to-date)
Uses **Long Term Statistics** via WebSocket for ranges older than 48 hours. Newer ranges use History.

- WebSocket: `recorder/statistics_during_period`
- `types`: `min`, `max`

When the browser and Home Assistant use the same time zone, longer Recorder ranges share one daily summary for completed days and one hourly query for the current day. The card uses hourly results for short Recorder ranges, different time zones, or when it cannot use the daily buckets for the requested boundaries.

> Note: For LTS to work, the entity must have Recorder statistics available (typical for numeric `sensor` entities).

## Troubleshooting

### Monthly/Yearly min/max show `—`
This usually means no Long Term Statistics are available for your entity.

Check:
1. **Developer Tools → Statistics**: verify the entity appears and has data.
2. Ensure the entity state is numeric (not `unknown` / `unavailable`).
3. Make sure Recorder is enabled and keeping statistics (default HA setup typically does).

### Daily min/max show `—`
Possible causes:
- The entity produced no numeric states today (e.g., `unknown`/`unavailable`)
- The history endpoint returned an empty series (retention, or the entity was created recently)

### I see an error message in the card
The card surfaces fetch errors in the UI. Open the browser console for details:
- In HA web: open DevTools console
- Look for logs starting with `[TT-Card]`

### Colors don’t look right
- If `color_mode: static`, ensure you set `theme_colors.fill`.
- If using `spectrum`, ensure `scale_min < scale_max`, and set `optimum` within that range for best results.

### Value is not updating
- Verify the `entity` exists and updates in HA.
- If your sensor updates rarely, the UI will only change when HA receives a new state.

## Versioning

Current version: **2.3.0**

### 2.3.0

- Localized the card and editor in 15 languages, with live switching and English fallback.
- Reduced the data transferred for monthly and yearly statistics by sharing daily summaries and an hourly query for the current day.
- Fixed duplicate statistics requests, stale results after changing the sensor, and requests for a hidden table.
- Added accessible statistics headers and corrected the thermometer layout, unavailable state, and editor focus.
- Added translation and regression checks to CI.

### 2.2.0

- Fixed month/year min/max using **Long Term Statistics (LTS)**
- Added:
  - `debug_banner`
  - `font_sizes`
  - `scale_min` / `scale_max`
  - `value_position`
  - spectrum optimum control (`optimum`, default 20 °C)

---

## License

Licensed under the [GNU General Public License, version 3 only](LICENSE) (`GPL-3.0-only`).

---

## Notes

- The card expects the entity state to be numeric (parseable as `Number(state)`).
- For best monthly/yearly results, use entities that participate in Recorder statistics.

## Translation development

Edit the JSON catalogs in [`translations/`](translations/). Each catalog uses the keys and placeholders defined in `en.json`. Build with Node.js 24 and commit the regenerated `temperature-thermometer-card.js`, which includes all catalogs for HACS and manual installations.

```sh
npm ci
npm run check:translations
npm run build
npm run check:dist
npm test
```
