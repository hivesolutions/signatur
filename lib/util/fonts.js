const fs = require("fs/promises");
const path = require("path");
const emojis = require("./emojis");

// suffix of the display fonts made out of the uploaded ones to match
// the engraving, with a dot as it is not valid in the name of a font,
// so none can ever be uploaded under the filename of another's one
const ADJUSTED_FONT_SUFFIX = ".adjusted";

// names of the display fonts bundled with the application and the
// labels they are shown with, already declared in the style sheet
// `static/css/layout.css` and listed by the viewport, whose
// counterparts are made by the `match-f3s-fonts` skill
const BUNDLED_FONTS = new Map([
    ["coolemojis", "Cool Emojis"],
    ["coolemojisp", "Cool Emojis Pantograph"],
    ["helvetica1l", "Helvetica 1L"],
    ["helvetica4l", "Helvetica 4L"],
    ["roman4l", "Roman 4L"],
    ["script4l", "Script 4L"],
    ["script4121l", "Script 412 1L"],
    ["scriptround1l", "Script Round 1L"]
]);

// name of the directory with an empty file per hidden font, named
// after it, so fonts hidden at the same time do not undo each other
// and none of the files can be taken for a font
const HIDDEN_FONTS_DIRECTORY = "hidden";

// names of the font families that the interface is set in, as in the
// style sheets, that an uploaded font would replace on every page, as
// the case of a family name is ignored
const INTERFACE_FONTS = new Set([
    "lato",
    "arial",
    "blinkmacsystemfont",
    "consolas",
    "helvetica",
    "menlo",
    "monaco",
    "roboto",
    "sfmono-regular"
]);

// height of the capitals as a ratio of the em that the viewport
// expects from a font to draw them at the font size, the value
// that the `FONT_SIZE_SCALE` of `static/js/main.js` makes up for
const CAP_HEIGHT_RATIO = 0.7;

// difference between the em of a CFF font and the one its capitals
// ask for under which the font is used as it is, half a percent
// being 0.03 mm in a text of 6 mm
const EM_TOLERANCE = 0.005;

// limits of the units per em of a font, as set by the OpenType
// specification
const MIN_UNITS_PER_EM = 16;
const MAX_UNITS_PER_EM = 16384;

// smallest lengths of the tables that the adjustment changes, the
// ones that have every field it writes
const MIN_TABLE_LENGTHS = { head: 54, hhea: 36, "OS/2": 78 };

/**
 * Reads the table directory of a TrueType or OpenType font.
 *
 * @param {Buffer} buffer The font payload to read.
 * @returns {Object} The map of table tag to its offset, its length
 * and the offset of its directory record.
 * @throws {RangeError} If a table goes past the end of the font, as
 * in a truncated upload, or is too short for its fields.
 */
const fontTables = buffer => {
    const tables = {};
    const count = buffer.readUInt16BE(4);
    for (let index = 0; index < count; index++) {
        const record = 12 + index * 16;
        const tag = buffer.toString("latin1", record, record + 4);
        const offset = buffer.readUInt32BE(record + 8);
        const length = buffer.readUInt32BE(record + 12);
        if (offset + length > buffer.length) {
            throw new RangeError(`table ${tag} is past the end of the font`);
        }
        if (length < MIN_TABLE_LENGTHS[tag]) {
            throw new RangeError(`table ${tag} is too short`);
        }
        tables[tag] = { record: record, offset: offset, length: length };
    }
    return tables;
};

/**
 * Sums the 32 bit words of a section of a font, the checksum used
 * by its tables, the missing bytes of the last word being zero.
 *
 * @param {Buffer} buffer The font payload to read.
 * @param {Number} offset The offset of the section.
 * @param {Number} length The length of the section in bytes.
 * @returns {Number} The checksum as an unsigned 32 bit integer.
 */
const fontChecksum = (buffer, offset, length) => {
    let sum = 0;
    const end = offset + length;
    for (let index = offset; index < end; index += 4) {
        const size = Math.min(4, end - index);
        sum = (sum + buffer.readUIntBE(index, size) * 2 ** (8 * (4 - size))) % 2 ** 32;
    }
    return sum;
};

/**
 * Finds the glyph of a character through the Unicode subtable of
 * the basic plane (format 4) that the fonts in use carry, the first
 * one only, as a crafted font may list thousands of them.
 *
 * @param {Buffer} buffer The font payload to read.
 * @param {Object} tables The tables of the font.
 * @param {Number} code The code of the character.
 * @returns {Number} The index of the glyph, zero when the font does
 * not have the character.
 */
const fontGlyph = (buffer, tables, code) => {
    if (!tables.cmap) return 0;
    const cmap = tables.cmap.offset;
    const count = buffer.readUInt16BE(cmap + 2);
    for (let index = 0; index < count; index++) {
        const record = cmap + 4 + index * 8;
        const platform = buffer.readUInt16BE(record);
        const encoding = buffer.readUInt16BE(record + 2);
        const subtable = cmap + buffer.readUInt32BE(record + 4);
        if (platform !== 0 && !(platform === 3 && encoding === 1)) continue;
        if (buffer.readUInt16BE(subtable) !== 4) continue;

        // walks the four parallel arrays of the subtable (end code,
        // start code, delta and range offset) up to the first segment
        // that ends at or after the character
        const size = buffer.readUInt16BE(subtable + 6);
        for (let segment = 0; segment < size; segment += 2) {
            const end = subtable + 14 + segment;
            if (buffer.readUInt16BE(end) < code) continue;
            const start = buffer.readUInt16BE(end + size + 2);
            if (start > code) break;
            const delta = buffer.readUInt16BE(end + size * 2 + 2);
            const range = end + size * 3 + 2;
            const rangeOffset = buffer.readUInt16BE(range);
            if (rangeOffset === 0) return (code + delta) % 65536;
            const glyph = buffer.readUInt16BE(range + rangeOffset + (code - start) * 2);
            return glyph === 0 ? 0 : (glyph + delta) % 65536;
        }
        return 0;
    }
    return 0;
};

/**
 * Measures the height of the capitals of a font, the one it states
 * or else the top of its H, the same rule that the converter of the
 * engraving fonts sizes them with.
 *
 * @param {Buffer} buffer The font payload to read.
 * @param {Object} tables The tables of the font.
 * @returns {Number} The height in font units, zero when the font
 * does not tell it.
 */
const fontCapHeight = (buffer, tables) => {
    const os2 = tables["OS/2"];
    if (os2 && os2.length >= 90 && buffer.readUInt16BE(os2.offset) >= 2) {
        const height = buffer.readInt16BE(os2.offset + 88);
        if (height > 0) return height;
    }
    const glyph = fontGlyph(buffer, tables, "H".charCodeAt(0));
    if (!glyph || !tables.loca || !tables.glyf) return 0;
    const long = buffer.readInt16BE(tables.head.offset + 50) === 1;
    const location = index => {
        return long
            ? buffer.readUInt32BE(tables.loca.offset + index * 4)
            : buffer.readUInt16BE(tables.loca.offset + index * 2) * 2;
    };
    if (location(glyph) === location(glyph + 1)) return 0;
    return Math.max(buffer.readInt16BE(tables.glyf.offset + location(glyph) + 8), 0);
};

/**
 * Adjusts a font so the viewport draws it as it is engraved: the
 * capitals at the font size, by changing the em of the font and not
 * its outlines, and the line box centred on them, as the engraving
 * software centres the text.
 *
 * @param {Buffer} buffer The font payload to adjust, kept as is.
 * @returns {Buffer} The payload of the adjusted font.
 * @throws {Error} If the font is damaged or can not be adjusted.
 */
const adjustFont = buffer => {
    const adjusted = Buffer.from(buffer);
    try {
        const tables = fontTables(buffer);
        const { head, hhea } = tables;
        const os2 = tables["OS/2"];
        if (!head || !hhea) throw new Error("font has no head or hhea table");

        // a font that does not tell the height of its capitals is taken
        // as having the expected one, as the converter does
        const unitsPerEm = buffer.readUInt16BE(head.offset + 18);
        const measured = fontCapHeight(buffer, tables);
        const capHeight = measured || Math.round(unitsPerEm * CAP_HEIGHT_RATIO);
        const target = Math.round(capHeight / CAP_HEIGHT_RATIO);
        if (tables["CFF "] || tables.CFF2) {
            // the outlines of the CFF fonts have an em of their own, so the
            // one of the font can not be changed without changing them, nor
            // is their H measured when the height of the capitals is not stated
            const unknown = !measured && fontGlyph(buffer, tables, "H".charCodeAt(0)) > 0;
            if (unknown || Math.abs(target - unitsPerEm) > unitsPerEm * EM_TOLERANCE) {
                throw new Error("font must be a TTF for its capitals to be resized");
            }
        } else {
            if (target < MIN_UNITS_PER_EM || target > MAX_UNITS_PER_EM) {
                throw new Error("font has capitals of an invalid height");
            }
            adjusted.writeUInt16BE(target, head.offset + 18);
        }

        // keeps the height of the line box and moves it so the capitals
        // are at its centre, in every set of vertical metrics, as which
        // one is used depends on the browser and on the platform
        const height = Math.max(
            buffer.readInt16BE(hhea.offset + 4) - buffer.readInt16BE(hhea.offset + 6),
            capHeight
        );
        const ascent = Math.round((height + capHeight) / 2);
        const descent = ascent - capHeight;
        adjusted.writeInt16BE(ascent, hhea.offset + 4);
        adjusted.writeInt16BE(-descent, hhea.offset + 6);
        if (os2) {
            adjusted.writeInt16BE(ascent, os2.offset + 68);
            adjusted.writeInt16BE(-descent, os2.offset + 70);
            adjusted.writeUInt16BE(ascent, os2.offset + 74);
            adjusted.writeUInt16BE(descent, os2.offset + 76);

            // makes the browsers use the typographic metrics (bit 7 of the
            // selection flags, that only exists since the version 4), as in
            // the counterparts of the bundled fonts
            const version = buffer.readUInt16BE(os2.offset);
            if (version >= 2) {
                const selection = buffer.readUInt16BE(os2.offset + 62);
                adjusted.writeUInt16BE(Math.max(version, 4), os2.offset);
                adjusted.writeUInt16BE(selection | (1 << 7), os2.offset + 62);
            }
        }

        // updates the checksums of the changed tables and the one of the
        // whole font, that is computed with its own field at zero
        adjusted.writeUInt32BE(0, head.offset + 8);
        for (const table of [head, hhea, os2]) {
            if (!table) continue;
            const checksum = fontChecksum(adjusted, table.offset, table.length);
            adjusted.writeUInt32BE(checksum, table.record + 4);
        }
        const checksum = fontChecksum(adjusted, 0, adjusted.length);
        adjusted.writeUInt32BE((0xb1b0afba - checksum + 2 ** 32) % 2 ** 32, head.offset + 8);
    } catch (err) {
        if (err instanceof RangeError) throw new Error("font is damaged");
        throw err;
    }
    return adjusted;
};

/**
 * Converts the canonical name of a font into the one shown to the
 * user (eg: `poiret-one` into `Poiret One`), the bundled fonts
 * having a label of their own.
 *
 * @param {String} name The canonical name of the font.
 * @returns {String} The label of the font.
 */
const fontLabel = name => {
    if (BUNDLED_FONTS.has(name)) return BUNDLED_FONTS.get(name);
    return name
        .split("-")
        .map(part => part.charAt(0).toUpperCase() + part.slice(1))
        .join(" ");
};

/**
 * Lists the uploaded text fonts that can be engraved, the ones with
 * both halves on disk, leaving out the bundled fonts and the ones
 * of the interface.
 *
 * @param {String} directory The path of the fonts directory.
 * @returns {Promise<Array>} The fonts sorted by name, each one with
 * its name, its label and the filename of its display half.
 */
const uploadedFonts = async directory => {
    const list = async target => {
        try {
            return await fs.readdir(target);
        } catch (err) {
            // treats only the missing directory as an empty one, as the
            // engraving one is only created by the first upload
            if (err.code !== "ENOENT") throw err;
            return [];
        }
    };
    const displayFiles = new Set(await list(directory));
    const engravingFiles = await list(path.join(directory, "f3s", "fonts"));
    const emojiFiles = new Set(await list(path.join(directory, "f3s", "emoji")));
    const fonts = [];
    for (const file of engravingFiles.sort()) {
        if (!file.endsWith(".f3s")) continue;
        const name = file.slice(0, -4);
        if (!emojis.FONT_NAME_PATTERN.test(name)) continue;
        if (BUNDLED_FONTS.has(name) || INTERFACE_FONTS.has(name)) continue;
        if (!displayFiles.has(`${name}.ttf`)) continue;

        // leaves out a font uploaded with the name of an emoji before the
        // uploads refused it, as the emoji would be engraved in its place
        if (emojiFiles.has(file)) continue;

        // falls back to the font as uploaded for the ones that predate
        // the adjusted counterpart
        const adjusted = `${name}${ADJUSTED_FONT_SUFFIX}.ttf`;
        fonts.push({
            name: name,
            label: fontLabel(name),
            file: displayFiles.has(adjusted) ? adjusted : `${name}.ttf`
        });
    }
    return fonts;
};

/**
 * Lists the fonts hidden from the users, the bundled and the uploaded
 * ones alike.
 *
 * @param {String} directory The path of the fonts directory.
 * @returns {Promise<Set>} The names of the hidden fonts.
 */
const hiddenFonts = async directory => {
    try {
        return new Set(await fs.readdir(path.join(directory, HIDDEN_FONTS_DIRECTORY)));
    } catch (err) {
        // treats only the missing directory as no hidden fonts, as it
        // is only created once the first font is hidden
        if (err.code !== "ENOENT") throw err;
        return new Set();
    }
};

/**
 * Shows or hides a font, whose name has to be validated beforehand as
 * it is the one of the file that marks it as hidden.
 *
 * @param {String} directory The path of the fonts directory.
 * @param {String} name The canonical name of the font.
 * @param {Boolean} visible If the font is to be shown to the users.
 */
const setFontVisible = async (directory, name, visible) => {
    const hiddenDirectory = path.join(directory, HIDDEN_FONTS_DIRECTORY);
    const hiddenPath = path.join(hiddenDirectory, name);
    if (visible) {
        await fs.rm(hiddenPath, { force: true });
        return;
    }
    await fs.mkdir(hiddenDirectory, { recursive: true });
    await fs.writeFile(hiddenPath, "");
};

/**
 * Tells which fonts are visible out of the ones that the viewport can
 * offer, leaving out the ones that it never does (eg: the ones with a
 * single half on disk).
 *
 * @param {String} directory The path of the fonts directory.
 * @returns {Promise<Map>} The map of font name to if it is visible.
 */
const fontsVisibility = async directory => {
    const hidden = await hiddenFonts(directory);
    const uploaded = await uploadedFonts(directory);
    const names = [...BUNDLED_FONTS.keys(), ...uploaded.map(font => font.name)];
    return new Map(names.map(name => [name, !hidden.has(name)]));
};

/**
 * Builds the style sheet that declares the given fonts, under the
 * names that the text refers to them by.
 *
 * @param {Array} fonts The fonts, as returned by `uploadedFonts`.
 * @returns {String} The style sheet with a font face per font.
 */
const fontFaces = fonts => {
    return fonts
        .map(font => {
            return `@font-face {\n    font-family: "${font.name}";\n    src: url(/static/fonts/${font.file});\n}\n`;
        })
        .join("\n");
};

module.exports = {
    ADJUSTED_FONT_SUFFIX: ADJUSTED_FONT_SUFFIX,
    BUNDLED_FONTS: BUNDLED_FONTS,
    INTERFACE_FONTS: INTERFACE_FONTS,
    adjustFont: adjustFont,
    fontLabel: fontLabel,
    uploadedFonts: uploadedFonts,
    hiddenFonts: hiddenFonts,
    setFontVisible: setFontVisible,
    fontsVisibility: fontsVisibility,
    fontFaces: fontFaces
};
