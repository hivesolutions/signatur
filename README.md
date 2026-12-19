# Signatur

Simple vector signature service to be used to convert signatures.

Signatures from the client-side into beautiful files ready to be downloaded.

Supported file format include:

* [SVG](https://en.wikipedia.org/wiki/Scalable_Vector_Graphics) - Scalable Vector Graphics
* [PDF](https://en.wikipedia.org/wiki/PDF) - Portable Document Format
* [HPGL](https://en.wikipedia.org/wiki/HP-GL) - Hewlett-Packard Graphics Language

## Features

* Canvas based drawing, to be used in signatures
* Viewport for drawing of text and emoji
* Uses [canvas2svg](http://gliffy.github.io/canvas2svg) for SVG output

## Configuration

| Name                  | Type   | Default                              | Description                                                                                                                                                                                                                     |
| --------------------- | ------ | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BASE_URL`            | `str`  | `http://localhost:3000`              | The base URL that is going to be used in the construction of external URLs for Signatur.                                                                                                                                        |
| `SESSION_SECRET`      | `str`  | `signatur`                           | HMAC signing key for the `signatur.sid` cookie-session. Comma separated to support rotation: the first entry signs new cookies, the rest still validate previously issued ones. Changing the key invalidates all live sessions. |
| `SESSION_MAX_AGE`     | `int`  | `15552000000`                        | Lifetime of the `signatur.sid` cookie in milliseconds; the default is ~6 months and the cookie is not rolling, so even active users are logged out once it elapses.                                                             |
| `SIGNATUR_KEY`        | `str`  | `None`                               | Secret key that should be passed in protected calls so that the server side "trusts" the client side (authentication).                                                                                                          |
| `HEADLESS_URL`        | `str`  | `https://headless.stage.hive.pt`     | The base URL to be used to access [Headless](https://github.com/hivesolutions/headless).                                                                                                                                        |
| `PRINT_URL`           | `str`  | `https://colony-print.stage.hive.pt` | Base URL of the [Colony Print](http://colony-print.hive.pt) service used for both the engraving job and the receipt printing.                                                                                                   |
| `PRINT_NODE`          | `str`  | `default`                            | Name of the Colony Print node to use when printing the report receipt.                                                                                                                                                          |
| `PRINT_PRINTER`       | `str`  | `printer`                            | Name of the printer (within the receipt node) to use when printing the report receipt.                                                                                                                                          |
| `PRINT_KEY`           | `str`  | `null`                               | Secret key used to authenticate against Colony Print; shared by both the engraving job and the receipt printing.                                                                                                                |
| `ENGRAVE_NODE`        | `str`  | value of `PRINT_NODE`                | Name of the Colony Print node to use when sending an engraving job; falls back to `PRINT_NODE` so existing single-printer deployments keep working.                                                                             |
| `ENGRAVE_PRINTER`     | `str`  | value of `PRINT_PRINTER`             | Name of the printer (within the engrave node) to use when sending an engraving job; falls back to `PRINT_PRINTER` for the same backward compat reason.                                                                          |
| `GIT_COMMIT`          | `str`  | `null`                               | Commit hash of the running build, shown shortened on the `Build` item of `/settings` as a link to the commit on GitHub and returned by `/info`; set on the Docker image from the `GIT_COMMIT` build arg.                        |
| `BUILD_DATE`          | `int`  | `null`                               | Unix timestamp of the running build, shown on the `Build Date` item of `/settings` in the locale and time zone of the browser and returned by `/info`; set on the Docker image from the `BUILD_DATE` build arg.                 |
| `FEATURE_CALLIGRAPHY` | `bool` | `false`                              | Base value of the calligraphy feature flag; when set to a truthy value (`1`, `true`, `yes`, `on`) the calligraphy mode controls render on `/viewport`. May be overridden per session through the `Features` tab on `/settings`. |
| `FEATURE_FACES`       | `bool` | `true`                               | Base value of the faces feature flag; when set to a falsy value (`0`, `false`, `no`, `off`) the double-sided front/back thumbnail switcher is hidden on `/viewport`. May be overridden per session on the `Features` tab.       |
| `FEATURE_FEEDBACK`    | `bool` | `true`                               | Base value of the feedback feature flag; when set to a falsy value (`0`, `false`, `no`, `off`) the feedback submission flow is disabled. May be overridden per session on the `Features` tab.                                   |

## Authentication

Every interactive route is gated behind a session login. The list of valid users lives in `config/users.json` (gitignored, with a `config/users.json.example` checked into the repository) as an array of `{ "username": "...", "password_hash": "$2a$...", "role": "admin" | "user" }` entries; the `role` controls whether the user can reach the admin-only surfaces (`/settings`, `/settings/diagnostics`, `/profiles/*`) or just the basic engraving flow.

New users are added through the `npm run user:add <username> <role> [password]` helper which prompts for the password twice (no echo) when the third positional argument is omitted, bcrypts the value at cost 10 and rewrites `config/users.json` in place; passing the password as the optional third argument skips the interactive prompts so the same helper can be driven from CI scripts or container entrypoints, while the running application picks every change up automatically through `fs.watch` so no restart is required. The bare `/login` and `/logout` routes, the `/info` endpoint, the static assets and the engine `/convert` endpoint (key authenticated through `SIGNATUR_KEY`) stay public.

## Query Parameters

The following query parameters are honored by the Signatur HTTP routes. Most of the session level toggles (`theme`, `locale`, `text`, `fullscreen`, etc.) are persisted to the cookie session on first sight and then read from the session on every subsequent request, so they never need to be carried around through the URL once they have been set. The viewport editor still round-trips its visual state through the URL so a `/viewport` link can be shared or bookmarked verbatim, but those keys are scoped to the viewport page and are not propagated to other sections.

### Session persistence

| Parameter       | Session-persisted | Notes                                                                                                                                                                                                                                                                                                                                     |
| --------------- | :---------------: | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `theme`         |        yes        | Written to `req.session.theme` on every page that reads it except `/console`, which reads but does not write.                                                                                                                                                                                                                             |
| `locale`        |        yes        | Written to `req.session.locale` on every page that reads it.                                                                                                                                                                                                                                                                              |
| `text`          |        yes        | Written to `req.session.config.text` on every page that reads it.                                                                                                                                                                                                                                                                         |
| `fullscreen`    |        yes        | Written to `req.session.fullscreen` on every page that reads it; the URL query is honored first as a one-shot override and otherwise the session takes over.                                                                                                                                                                              |
| `home`          |        yes        | Set via the `/settings` POST body. Controls whether `/` redirects to `/gateway` (default) or `/welcome`.                                                                                                                                                                                                                                  |
| `show_options`  |        yes        | Set via the `/settings` POST body. Controls whether the technology / elements / location selectors render on welcome and gateway.                                                                                                                                                                                                         |
| `viewport_mode` |        yes        | Set via the `/settings` POST body. Either `technical` (default) or `store` (simplified `/viewport` for store operators).                                                                                                                                                                                                                  |
| `profile`       |        no         | Stored on the session via the `/gateway` POST body (form field), then forwarded as a query string to the editor on redirect.                                                                                                                                                                                                              |
| `variant`       |        no         | Same handling as `profile`.                                                                                                                                                                                                                                                                                                               |
| editor state    |        no         | `font`, `font_size`, `font_size_mode`, `zoom`, `margins`, `rulers`, `crosshair`, `keyboard`, `guidelines`, `caret`, `overflow`, `f3s` are written to the URL by the viewport only, and only while `.viewer-container` is mounted on the page so they never leak into `/welcome`, `/gateway`, `/settings` or any other downstream section. |
| `engine`        |        no         | Read once per `/convert` POST.                                                                                                                                                                                                                                                                                                            |
| `format`        |        no         | Read once per `/convert` POST.                                                                                                                                                                                                                                                                                                            |

### Theme and locale

| Route        | `theme` | `locale` | `fullscreen` |
| ------------ | :-----: | :------: | :----------: |
| `/`          |   yes   |   yes    |     yes      |
| `/gateway`   |   yes   |   yes    |     yes      |
| `/welcome`   |   yes   |   yes    |     yes      |
| `/signature` |   yes   |    -     |     yes      |
| `/viewport`  |   yes   |    -     |     yes      |
| `/report`    |   yes   |   yes    |     yes      |
| `/console`   |   yes   |    -     |      -       |
| `/receipt`   |    -    |   yes    |      -       |
| `/image`     |    -    |   yes    |      -       |

| Name         | Type  | Default | Description                                                                                                                                    |
| ------------ | ----- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `theme`      | `str` | `""`    | Visual theme identifier applied to the body (e.g. `ldj`). Persisted on the session for subsequent requests.                                    |
| `locale`     | `str` | `""`    | Locale identifier used to pick a localized view (e.g. `pt_pt`). Persisted on the session and used to load the matching `*-${locale}.ejs`.      |
| `fullscreen` | `str` | `"0"`   | When set to `"1"`, enables the `apple-mobile-web-app-capable` meta. Persisted on the session; the URL query is honored as a one-shot override. |

### Text payload (`/viewport`, `/report`, `/text`, `/image`, `/receipt`)

| Name   | Type  | Default | Description                                                                                                                |
| ------ | ----- | ------- | -------------------------------------------------------------------------------------------------------------------------- |
| `text` | `str` | `null`  | Serialized text payload to seed the editor or render with (`font/character` pairs). Persisted on the session config field. |

### Template pre-selection (`/viewport`, `/report`)

Forwarded automatically by the gateway POST when the welcome screen is used, but they can also be passed directly to deep-link into the editor with a specific template.

| Name      | Type  | Default | Description                                                                                        |
| --------- | ----- | ------- | -------------------------------------------------------------------------------------------------- |
| `profile` | `str` | `null`  | Profile ID (matches a file under `static/profiles/*.json`) to pre-select in the profile dropdown.  |
| `variant` | `str` | `null`  | Index of the variant to pre-select within the chosen profile, applied after `profile` is restored. |

### Viewport editor state (`/viewport`)

Read by the client and written back via `history.replaceState` so the editor URL always reflects the current state and can be shared or reloaded.

| Name             | Type    | Default | Description                                                                                                                                                                                                                                                                              |
| ---------------- | ------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `font`           | `str`   | `null`  | Currently selected font name; restored by clicking the matching font element on load.                                                                                                                                                                                                    |
| `font_size`      | `float` | `null`  | Manual font size in profile units; applied to both the slider and the number input.                                                                                                                                                                                                      |
| `font_size_mode` | `str`   | `null`  | Either `manual` or `automatic` for the font size mode toggle.                                                                                                                                                                                                                            |
| `zoom`           | `int`   | `null`  | Zoom percentage applied to the viewport preview; clamped to the slider's min/max range.                                                                                                                                                                                                  |
| `margins`        | `str`   | `null`  | Four comma-separated values (`left,right,top,bottom`) overriding the profile padding, in profile units.                                                                                                                                                                                  |
| `rulers`         | `str`   | `"1"`   | When `"0"` hides the horizontal and vertical rulers; any other value (or absent) keeps them visible.                                                                                                                                                                                     |
| `crosshair`      | `str`   | `"1"`   | When `"0"` disables the hover crosshair lines on the viewport preview.                                                                                                                                                                                                                   |
| `keyboard`       | `str`   | `"1"`   | When `"0"` hides the visual keyboard panel until re-toggled.                                                                                                                                                                                                                             |
| `guidelines`     | `str`   | `"1"`   | When `"0"` hides the SVG profile bounds and safe area outlines on the preview.                                                                                                                                                                                                           |
| `caret`          | `str`   | `"1"`   | When `"0"` hides the blinking caret in the viewport preview.                                                                                                                                                                                                                             |
| `overflow`       | `str`   | `"0"`   | When `"1"` allows the lines to wrap past the engraving area; otherwise a character that would not fit its line is refused with a warning, a font size increase stops at the largest size the text still fits and the text is trimmed to fit whenever the margins or the template change. |
| `f3s`            | `str`   | `"0"`   | When `"1"` renders the text, the keyboard and the font previews with the F3S derived fonts instead of the regular ones; the font names stored in the text and sent for engraving stay the same.                                                                                          |

### `/convert`

| Name     | Type  | Default      | Description                                                                              |
| -------- | ----- | ------------ | ---------------------------------------------------------------------------------------- |
| `engine` | `str` | `"inkscape"` | Conversion engine identifier; resolved against the registered engines (e.g. `inkscape`). |
| `format` | `str` | `"hpgl"`     | Target output format honored by the inkscape engine; one of `svg`, `pdf`, or `hpgl`.     |

## Profiles

The engraving surfaces (medals, plates, rings, etc.) are described by JSON profile files under `static/profiles/`. The schema of these files (and of their companion `*.inspirations.json` files) is documented in [docs/profile-spec.md](docs/profile-spec.md). The authoritative validator lives in `lib/util/profile.js` and is the source the spec document tracks.

## Printing

Signatur drives two independent print jobs through Colony Print: the **engraving** job that is sent from the `/viewport` editor and the **receipt** job that is printed from `/report`. Both share the same Colony Print server URL and the same secret key, but each one targets its own node and printer so a single Signatur install can drive an engraver and a receipt printer that live on different physical machines without any name collision.

The configuration is resolved through a three step fallback chain so existing single printer deployments keep working without any change:

1. **Scenario specific `localStorage` keys** (browser side, highest priority).
2. **Legacy unprefixed `localStorage` keys** (`node`, `printer`) so installs that predate the engrave/receipt split still see their old configuration.
3. **Server side environment variables** rendered into the page as `data-*` fallbacks (`PRINT_URL`, `ENGRAVE_NODE`/`ENGRAVE_PRINTER` for the engrave button, `PRINT_NODE`/`PRINT_PRINTER` for the receipt button, `PRINT_KEY` for both).

The settings page exposes a `Printing` readout that shows the server side base value next to the effective resolved value for each entry, so an operator can verify at a glance which side is active.

When the engraving job is submitted, the confirm modal walks the multifont array of the print payload, rewrites every `Cool Emojis` entry into the underlying engraving glyph name through the active `coolemojis.mapping.json` and then resolves the engraving `.f3s` payload of every referenced font through a `GET /settings/fonts/resolve?names=...` call. The resulting `{ name: base64 }` map is attached to the gravo print payload as the `extra_fonts` field that colony print plumbs through to gravo pilot on a per print job basis (see [hivesolutions/colony-print#20](https://github.com/hivesolutions/colony-print/issues/20) and [hivesolutions/gravo-pilot#22](https://github.com/hivesolutions/gravo-pilot/issues/22) for the receiving end).

Every engraving job also carries the depth of the diamond tip as the `depth` field of the gravo print payload: the `machine.depth` of the selected profile, or `0.5` when the profile defines none, as the engraving software otherwise engraves with a depth of zero. The value is listed on the `Depth` row of the confirm modal and is only set on the machine by the colony print nodes that advertise the `gravo-depth` capability (a gravo pilot that supports the depth), the other nodes keep engraving with the depth of the engraving software.

An engraving job is only shown as `Concluído` (green) once its node confirms that the engraving software found the machine and sent the job to it, its chip staying on `A imprimir` while the machine is searched for. A job whose machine was not found (e.g. the machine is off or its USB cable unplugged) ends as `Não concluído` (red), with the reason on the tooltip of its chip and on the info tab of its details (`Máquina não encontrada` for the `machine_not_found` error code reported by colony print, `Erro na gravação` for any other error) and a toast asking the operator to check the machine and send the job again, the screenshots taken before the error being listed on the files tab. The machine is only waited for by the colony print nodes that advertise the `gravo-machine` capability (see [hivesolutions/colony-print](https://github.com/hivesolutions/colony-print) and [hivesolutions/gravo-pilot](https://github.com/hivesolutions/gravo-pilot)), the other nodes reporting the jobs as before.

### Configuration keys

| `localStorage` key | Scenario | Server side fallback                            | Description                                                                         |
| ------------------ | -------- | ----------------------------------------------- | ----------------------------------------------------------------------------------- |
| `url`              | shared   | `PRINT_URL`                                     | Colony Print base URL; used by both the engrave and the receipt flows.              |
| `key`              | shared   | `PRINT_KEY`                                     | Colony Print secret key; used by both the engrave and the receipt flows.            |
| `engrave_node`     | engrave  | `ENGRAVE_NODE` (defaults to `PRINT_NODE`)       | Colony Print node that receives the engrave job (`POST /nodes/<node>/print`).       |
| `engrave_printer`  | engrave  | `ENGRAVE_PRINTER` (defaults to `PRINT_PRINTER`) | Printer within the engrave node; reserved for the per-printer engrave endpoint.     |
| `receipt_node`     | receipt  | `PRINT_NODE`                                    | Colony Print node that receives the receipt (`POST /nodes/<node>/printers/print`).  |
| `receipt_printer`  | receipt  | `PRINT_PRINTER`                                 | Printer within the receipt node.                                                    |
| `node`             | legacy   | -                                               | Read as a fallback for both `engrave_node` and `receipt_node` so old installs work. |
| `printer`          | legacy   | -                                               | Read as a fallback for both `engrave_printer` and `receipt_printer`.                |

To configure both scenarios from the Browser's JavaScript console:

```javascript
// shared between both scenarios
localStorage.setItem("url", "https://colony-print.stage.hive.pt");
localStorage.setItem("key", "${server-key}");

// engraving job (the /viewport "Engrave" action)
localStorage.setItem("engrave_node", "${engrave-node}");
localStorage.setItem("engrave_printer", "${engrave-printer}");

// receipt printing (the /report "Receipt" action)
localStorage.setItem("receipt_node", "${receipt-node}");
localStorage.setItem("receipt_printer", "${receipt-printer}");
```

To read the configuration:

```javascript
console.info(localStorage.getItem("url"));
console.info(localStorage.getItem("key"));
console.info(localStorage.getItem("engrave_node"));
console.info(localStorage.getItem("engrave_printer"));
console.info(localStorage.getItem("receipt_node"));
console.info(localStorage.getItem("receipt_printer"));
```

The same configuration can also be edited through the `Configure` modal accessible from the gateway and the viewport.

## Maintenance

### Adding New Emoji

To add a new emoji to the system, sign in as an admin and use the `Emojis` tab on `/settings`:

1. Upload the replacement `coolemojis.ttf` (display) and, when the catalog of recognised characters changes, the companion `coolemojis.mapping.json`.
2. Upload the matching engraving glyph as a `.f3s` file in the `Engraving glyphs` section. The filename must match a value declared on the mapping (e.g. `1101.coracao.f3s`).
3. The next time the engraving viewport is opened the new glyphs are picked up automatically; shipping the `.f3s` payload to colony print on every print job through the `extra_fonts` field of the gravo print payload is tracked in #56.

The admin UI replaces the previous manual file drop. The on disk layout it owns is documented in [Font Management](#font-management).

### Adding New Fonts

To add a new text font (Helvetica, Roman, Script, etc.) to the system, sign in as an admin and use the `Fonts` tab on `/settings`:

1. Pick a lowercase hyphenated font name (e.g. `poiret-one`), shown to the user as `Poiret One`.
2. Upload both halves together: the display `.ttf` (browser font) and the engraving `.f3s` (engraving machine font). Both halves are required so the two surfaces stay in sync.
3. The next time the engraving viewport is opened the new font is on the font picker, for the technologies of `config/master.json` with `uploaded_fonts` set, and its `.f3s` travels along with every print job that uses it.
4. The `Fonts` tab lists every installed font with both halves status; use the per row delete button to remove stale entries.

Every font is visible to the users until it is hidden with the `Visible` and `Hidden` options of its row, the bundled fonts and the Cool Emojis included. A hidden font is not on the font picker of any user, so its keyboard is not shown either, and neither are the inspirations made with it, while a text that already uses it is still shown and engraved with it. The choice is in effect the next time the viewport is opened, and is only forgotten once an uploaded font is deleted.

The upload also makes a `<name>.adjusted.ttf` counterpart out of the display font, the one the pages draw the text with, whose capitals are at the engraved size and centred on the line, as the engraving software sets them. The spacing of the letters is the one of the `.ttf`, so the `.f3s` is expected to be made out of it; the preview of any other pair has to be matched with the `match-f3s-fonts` skill. An `.otf` is only accepted when its capitals already are 0.7 of its em, as its outlines are not resized.

## Font Management

The on disk font catalog owned by the admin UI lives under `static/fonts/`:

```text
static/fonts/
  coolemojis.ttf                  display, browser (Emojis tab)
  coolemojis.mapping.json         display to engraving bridge (Emojis tab)
  helvetica4l.ttf                 display, browser (Fonts tab)
  poiret-one.ttf                  display, as uploaded (Fonts tab)
  poiret-one.adjusted.ttf         display, adjusted to the engraving (made by the upload)
  ...
  f3s/
    emoji/                        engraving glyphs (Emojis tab)
      1101.coracao.f3s
      ...
    fonts/                        engraving text fonts (Fonts tab)
      helvetica4l.f3s
      ...
  hidden/                         an empty file per hidden font (Fonts tab)
    script4l
    ...
```

The uploads are only kept on this directory, so a deployment that replaces the container must mount `static/fonts` as a volume for them to outlive it, the emojis and the text fonts alike. The fonts bundled with a new image are then hidden by the ones of the volume, that has to be synced with them (a missing `-f3s.ttf` file fails with a 404).

Filename invariants are validated server side:

* emoji `.f3s` files match `^[a-z0-9]+(?:[-.][a-z0-9]+)*\.f3s$` so the existing `1101.coracao` dotted form keeps working alongside a hyphenated form
* text font names match `^[a-z0-9]+(?:-[a-z0-9]+)*$` so both halves land at the canonical `<name>.ttf` and `<name>.f3s` paths, and can be neither the one of a font of the interface (e.g. `lato`), which would be replaced on every page, nor the one of an installed emoji, as the `.f3s` of both is resolved by its name alone

The following HTTP endpoints back the UI. Every entry is gated by `lib.requireAdmin` except the resolver at the bottom, which is callable by any signed in user so the print confirm modal can attach the engraving payloads to the print envelope without elevating privileges:

| Method | Path                                       | Notes                                                                                         |
| ------ | ------------------------------------------ | --------------------------------------------------------------------------------------------- |
| `POST` | `/settings/emojis`                         | Replace the Cool Emojis `.ttf` and, optionally, the companion mapping JSON.                   |
| `GET`  | `/settings/emojis/f3s`                     | List installed emoji engraving glyphs as `{ fonts: [{ name, size, mtime }, ...] }`.           |
| `POST` | `/settings/emojis/f3s`                     | Upload one emoji engraving glyph; form fields are `filename` plus the `file` payload.         |
| `POST` | `/settings/emojis/f3s/:filename/delete`    | Delete one emoji engraving glyph by filename.                                                 |
| `GET`  | `/settings/fonts`                          | List installed fonts as `{ fonts: [{ name, label, ttf, f3s, visible, removable }, ...] }`.    |
| `POST` | `/settings/fonts`                          | Upload one paired text font; form fields are `name` plus the `ttf` and `f3s` file payloads.   |
| `POST` | `/settings/fonts/:name/visibility`         | Show (`visible=1`) or hide (`visible=0`) a font to the users by canonical name.               |
| `POST` | `/settings/fonts/:name/delete`             | Delete both halves of a text font by canonical name, along with its adjusted counterpart.     |
| `GET`  | `/settings/fonts/resolve?names=a,b,c`      | Resolve font names into a `{ fonts: { name: base64 } }` engraving payload map.                |

The font faces of the uploaded fonts are served by `GET /fonts.css`, a public style sheet linked by every page, so the text rendered by Headless for the receipts and the images uses them too.

## License

Signatur is currently licensed under the [Apache License, Version 2.0](http://www.apache.org/licenses/).

## Build Automation

[![Build Status](https://github.com/hivesolutions/signatur/workflows/Main%20Workflow/badge.svg)](https://github.com/hivesolutions/signatur/actions)
[![npm Status](https://img.shields.io/npm/v/signatur.svg)](https://www.npmjs.com/package/signatur)
[![License](https://img.shields.io/badge/license-Apache%202.0-blue.svg)](https://www.apache.org/licenses/)
