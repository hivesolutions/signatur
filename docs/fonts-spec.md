# Fonts Specification

This document describes the on disk layout, the filename rules and the wire format of the font catalog owned by the admin UI under `/settings`. The authoritative validator lives in `lib/util/emojis.js` and the handling of the uploaded text fonts in `lib/util/fonts.js`; this document tracks them.

## On disk layout

Fonts live under `static/fonts/` with the following structure:

```text
static/fonts/
  coolemojis.ttf                  Cool Emojis display font (browser)
  coolemojis.mapping.json         Cool Emojis display to engraving bridge
  helvetica4l.ttf                 text font display half (browser)
  poiret-one.ttf                  uploaded text font display half, as uploaded
  poiret-one.adjusted.ttf         uploaded text font display half, adjusted to the engraving
  ...
  f3s/
    emoji/                        Cool Emojis engraving glyphs (one per char)
      1101.coracao.f3s
      1102.estrela.f3s
      ...
    fonts/                        text fonts engraving halves
      helvetica4l.f3s
      ...
  hidden/                         an empty file per hidden font
    script4l
    ...
```

For Cool Emojis the display side ships a single `.ttf` covering every character used in the catalog (A-Z, a-z by default) while the engraving side ships one `.f3s` file per emoji glyph. The `coolemojis.mapping.json` payload bridges the two surfaces, mapping each displayed character to the engraving glyph that should be rendered for it. For regular text fonts the display and engraving halves are one to one and share the same canonical `<name>` stem.

## Filename rules

Filenames are validated server side so that arbitrary paths cannot be crafted through the URL or the form fields when reading, writing, or deleting on disk.

| Surface         | Pattern                                  | Notes                                                                                                |
| --------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| emoji `.f3s`    | `^[a-z0-9]+(?:[-.][a-z0-9]+)*\.f3s$`     | Lowercase alphanumeric segments separated by hyphens or dots so `1101.coracao` keeps working.        |
| text font name  | `^[a-z0-9]+(?:-[a-z0-9]+)*$`             | Lowercase alphanumeric segments separated by hyphens, no leading or trailing hyphen. The names of the fonts of the interface and of the installed emojis are refused, and a font that already has one is not listed. |

## Uploaded text fonts

A text font is available on the viewport once both its halves are installed, after the bundled text fonts and only for the technologies with `uploaded_fonts` set on `config/master.json`. The text refers to it by its canonical name, the one its `.f3s` is resolved and engraved with, the label shown to the user being made out of it (`Poiret One` for `poiret-one`).

The viewport draws a font with its em at 1/0.7 of the font size, so the capitals are only drawn at the size they are engraved with when they are 0.7 of the em, and centres the text by its line box. `adjustFont(buffer)` in `lib/util/fonts.js` makes the `<name>.adjusted.ttf` counterpart of an upload follow both rules, changing only the metrics of the font:

- the units per em are the height of the capitals over 0.7, the height being the one stated by the OS/2 table (`sCapHeight`) or else the top of the `H`, the same rule the capitals of a converted `.f3s` are sized by
- the ascent and the descent keep their sum and differ by the height of the capitals, on the hhea, the typographic and the Windows metrics

The outlines and the spacing are the ones of the upload. A CFF font (`.otf`) whose capitals are not 0.7 of its em, or that has an `H` and does not state its height, is rejected, as its outlines have an em of their own, and so is a damaged font. The counterpart is used whatever the `f3s` mode of the viewport, that only switches the bundled fonts, as the text would otherwise not be drawn at its size. An uploaded font without a counterpart is drawn as it is, and no counterpart is made for the name of a bundled font, which has its own.

## Hidden fonts

A font is hidden by an empty file named after it on `static/fonts/hidden/`, and visible when there is none, so a font is visible as soon as it is uploaded. Being a file per font, the fonts hidden at the same time do not undo each other, and having no extension none of them can be taken for a font. The names are the canonical ones, `coolemojis` and `coolemojisp` for the Cool Emojis.

- A hidden font is left out of the font picker of the viewport, on top of the fonts that each technology has on `config/master.json`, and so are the inspirations with any character on a font that is not on the picker
- The `default_font` of a profile is not selected when it is hidden, as when the technology does not have it
- The font faces, the report, the receipt and the engraving payload ignore it, so a text that already uses the font is not changed
- Uploading the font again keeps it hidden, deleting it removes the file, but for a bundled font, that stays on the font picker and so is listed, and can be hidden, even without its halves

Only the fonts that the viewport can offer are shown or hidden, the `visible` of any other entry of the catalog (eg: a font with a single half) being `null`.

## Mapping JSON

The optional `coolemojis.mapping.json` payload is a flat object mapping each displayed character to the engraving glyph slug. Every value must be a string; arrays, nested objects and non string values are rejected.

```json
{
    "A": "1101.coracao",
    "B": "1102.estrela",
    "C": "1103.infinito"
}
```

## Validation

- `validateEmojisFont(buffer)` in `lib/util/emojis.js` checks the leading four bytes of the uploaded font payload against the TrueType `00 01 00 00` and OpenType `OTTO` magic byte signatures and rejects anything else.
- `validateEmojisMapping(text)` parses the mapping payload, ensures it is a plain object, and validates that every entry value is a string.
- `EMOJI_F3S_FILENAME_PATTERN` and `FONT_NAME_PATTERN` are exported from the same module and used by the route guards.
- `.f3s` payloads themselves are not validated content wise, per the scoping discussion across the signatur, colony print and gravo pilot repositories. The bytes flow straight from the admin upload to the engraving machine.

## Admin endpoints

Every admin endpoint below is gated by `lib.requireAdmin`. The resolver at the bottom of the table is callable by any signed in user so the print confirm modal can attach the engraving payloads to the print envelope without elevating privileges.

| Method | Path                                       | Notes                                                                                       |
| ------ | ------------------------------------------ | ------------------------------------------------------------------------------------------- |
| `POST` | `/settings/emojis`                         | Replace the Cool Emojis `.ttf` and, optionally, the companion mapping JSON.                 |
| `GET`  | `/settings/emojis/f3s`                     | List installed emoji engraving glyphs as `{ fonts: [{ name, size, mtime }, ...] }`.         |
| `POST` | `/settings/emojis/f3s`                     | Upload one emoji engraving glyph; form fields are `filename` plus the `file` payload.       |
| `POST` | `/settings/emojis/f3s/:filename/delete`    | Delete one emoji engraving glyph by filename.                                               |
| `GET`  | `/settings/fonts`                          | List installed fonts as `{ fonts: [{ name, label, ttf, f3s, visible, removable }, ...] }`.  |
| `POST` | `/settings/fonts`                          | Upload one paired text font; form fields are `name` plus the `ttf` and `f3s` file payloads. |
| `POST` | `/settings/fonts/:name/visibility`         | Show (`visible=1`) or hide (`visible=0`) a font to the users by canonical name.             |
| `POST` | `/settings/fonts/:name/delete`             | Delete both halves of a text font by canonical name, along with its adjusted counterpart.   |
| `GET`  | `/settings/fonts/resolve?names=a,b,c`      | Resolve font names into a `{ fonts: { name: base64 } }` engraving payload map.              |

## Wire format with colony print

The engraving payloads uploaded through the admin UI are hosted under `/static/fonts/...` and consumed in the viewport. On every print job the confirm modal walks the multifont array, rewrites the `Cool Emojis` entries into their underlying engraving glyph names through `coolemojis.mapping.json` and then calls `GET /settings/fonts/resolve` to fetch the matching `.f3s` bytes. The resulting `{ name: base64 }` map travels inline on the gravo print payload as the `extra_fonts` envelope. See the [Gravo Print Payload](https://github.com/hivesolutions/colony-print/blob/master/README.md#gravo-print-payload) section in colony print's README for the field shape, and the gravo pilot [Extra Fonts](https://github.com/hivesolutions/gravo-pilot/blob/master/README.md#extra-fonts) section for the per print job install behaviour.
