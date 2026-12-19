const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const lib = require("../../../lib");

describe("Fonts", function() {
    // builds a font payload with the given tables, in the order they
    // are provided, each one aligned to 4 bytes as in a regular font
    const buildFont = function(tables) {
        const tags = Object.keys(tables);
        const header = Buffer.alloc(12 + tags.length * 16);
        header.writeUInt32BE(0x00010000, 0);
        header.writeUInt16BE(tags.length, 4);
        const parts = [header];
        let offset = header.length;
        tags.forEach((tag, index) => {
            const table = tables[tag];
            header.write(tag, 12 + index * 16, "latin1");
            header.writeUInt32BE(offset, 20 + index * 16);
            header.writeUInt32BE(table.length, 24 + index * 16);
            const padding = Buffer.alloc((4 - (table.length % 4)) % 4);
            parts.push(table, padding);
            offset += table.length + padding.length;
        });
        return Buffer.concat(parts);
    };

    // builds the tables of a font of 1000 units per em, with the
    // capitals of the given height stated by its OS/2 table, or only
    // told by the top of its H when the version of the table is 1
    const buildTables = function(capHeight, version = 3) {
        const head = Buffer.alloc(54);
        head.writeUInt16BE(1000, 18);
        const hhea = Buffer.alloc(36);
        hhea.writeInt16BE(950, 4);
        hhea.writeInt16BE(-250, 6);
        const os2 = Buffer.alloc(version >= 2 ? 96 : 86);
        os2.writeUInt16BE(version, 0);
        os2.writeUInt16BE(0x0040, 62);
        if (version >= 2) os2.writeInt16BE(capHeight, 88);

        // maps the H to the second glyph through a segment of its own,
        // followed by the one that closes every subtable
        const cmap = Buffer.alloc(12 + 32);
        cmap.writeUInt16BE(1, 2);
        cmap.writeUInt16BE(3, 4);
        cmap.writeUInt16BE(1, 6);
        cmap.writeUInt32BE(12, 8);
        [4, 32, 0, 4, 0, 0, 0, 72, 65535, 0, 72, 65535, 65536 - 71, 1, 0, 0].forEach(
            (value, index) => cmap.writeUInt16BE(value, 12 + index * 2)
        );
        const loca = Buffer.alloc(6);
        loca.writeUInt16BE(6, 4);
        const glyf = Buffer.alloc(12);
        glyf.writeInt16BE(1, 0);
        glyf.writeInt16BE(capHeight, 8);
        return { "OS/2": os2, cmap: cmap, glyf: glyf, head: head, hhea: hhea, loca: loca };
    };

    // reads the values that the adjustment changes out of a font, by
    // the offsets that its table directory has for them
    const readFont = function(buffer) {
        const offsets = {};
        for (let index = 0; index < buffer.readUInt16BE(4); index++) {
            const record = 12 + index * 16;
            offsets[buffer.toString("latin1", record, record + 4)] = buffer.readUInt32BE(
                record + 8
            );
        }
        const os2 = offsets["OS/2"];
        return {
            unitsPerEm: buffer.readUInt16BE(offsets.head + 18),
            hhea: [buffer.readInt16BE(offsets.hhea + 4), buffer.readInt16BE(offsets.hhea + 6)],
            typo: os2 ? [buffer.readInt16BE(os2 + 68), buffer.readInt16BE(os2 + 70)] : null,
            win: os2 ? [buffer.readUInt16BE(os2 + 74), buffer.readUInt16BE(os2 + 76)] : null,
            version: os2 ? buffer.readUInt16BE(os2) : null,
            selection: os2 ? buffer.readUInt16BE(os2 + 62) : null
        };
    };

    describe("#INTERFACE_FONTS", function() {
        it("should have every family of the interface that a font can be named as", () => {
            const styles = fs.readFileSync(
                path.join(__dirname, "..", "..", "..", "static", "css", "bundle.css"),
                "utf8"
            );
            const generic = ["inherit", "monospace", "sans-serif"];
            const names = new Set();
            for (const match of styles.matchAll(/font-family:([^;}]+)/g)) {
                for (const family of match[1].split(",")) {
                    names.add(family.replace(/["']/g, "").trim().toLowerCase());
                }
            }
            const valid = [...names].filter(
                name => lib.FONT_NAME_PATTERN.test(name) && !generic.includes(name)
            );
            assert.deepStrictEqual(valid.sort(), [...lib.INTERFACE_FONTS].sort());
        });
    });

    describe("#adjustFont()", function() {
        it("should set the em for the capitals to be 0.7 of it", () => {
            const font = readFont(lib.adjustFont(buildFont(buildTables(750))));
            assert.strictEqual(font.unitsPerEm, 1071);
        });

        it("should centre the line box on the capitals in every metric", () => {
            const font = readFont(lib.adjustFont(buildFont(buildTables(750))));
            assert.deepStrictEqual(font.hhea, [975, -225]);
            assert.deepStrictEqual(font.typo, [975, -225]);
            assert.deepStrictEqual(font.win, [975, 225]);
            assert.strictEqual(font.version, 4);
            assert.strictEqual(font.selection, 0x00c0);
        });

        it("should measure the H of a font that does not state its capitals", () => {
            const font = readFont(lib.adjustFont(buildFont(buildTables(650, 1))));
            assert.strictEqual(font.unitsPerEm, 929);
            assert.deepStrictEqual(font.hhea, [925, -275]);
            assert.strictEqual(font.version, 1);
            assert.strictEqual(font.selection, 0x0040);
        });

        it("should measure the H of a font with long offsets and a glyph array", () => {
            const tables = buildTables(650, 1);
            tables.head.writeInt16BE(1, 50);
            tables.loca = Buffer.alloc(12);
            tables.loca.writeUInt32BE(12, 8);
            tables.cmap = Buffer.concat([tables.cmap, Buffer.from([0, 1])]);
            tables.cmap.writeUInt16BE(0, 12 + 24);
            tables.cmap.writeUInt16BE(4, 12 + 28);
            const font = readFont(lib.adjustFont(buildFont(tables)));
            assert.strictEqual(font.unitsPerEm, 929);
        });

        it("should keep the em of a font without capitals", () => {
            const tables = buildTables(650, 1);
            delete tables.cmap;
            const font = readFont(lib.adjustFont(buildFont(tables)));
            assert.strictEqual(font.unitsPerEm, 1000);
            assert.deepStrictEqual(font.hhea, [950, -250]);
        });

        it("should keep the em of a font whose H is empty or not mapped", () => {
            const empty = buildTables(650, 1);
            empty.loca.writeUInt16BE(0, 4);
            assert.strictEqual(readFont(lib.adjustFont(buildFont(empty))).unitsPerEm, 1000);
            const unmapped = buildTables(650, 1);
            unmapped.cmap.writeUInt16BE(73, 12 + 14);
            unmapped.cmap.writeUInt16BE(73, 12 + 20);
            assert.strictEqual(readFont(lib.adjustFont(buildFont(unmapped))).unitsPerEm, 1000);
            const symbol = buildTables(650, 1);
            symbol.cmap.writeUInt16BE(0, 6);
            assert.strictEqual(readFont(lib.adjustFont(buildFont(symbol))).unitsPerEm, 1000);
        });

        it("should only look for the H in the first Unicode subtable", () => {
            // lists the subtable that has the H after one that does not, as
            // going through all of them takes seconds in a crafted font
            const tables = buildTables(650, 1);
            const subtable = tables.cmap.subarray(12);
            const header = Buffer.alloc(20);
            header.writeUInt16BE(2, 2);
            [4, 12].forEach((record, index) => {
                header.writeUInt16BE(3, record);
                header.writeUInt16BE(1, record + 2);
                header.writeUInt32BE(20 + index * subtable.length, record + 4);
            });
            const unmapped = Buffer.from(subtable);
            unmapped.writeUInt16BE(73, 14);
            unmapped.writeUInt16BE(73, 20);
            tables.cmap = Buffer.concat([header, unmapped, subtable]);
            assert.strictEqual(readFont(lib.adjustFont(buildFont(tables))).unitsPerEm, 1000);
            tables.cmap = Buffer.concat([header, subtable, unmapped]);
            assert.strictEqual(readFont(lib.adjustFont(buildFont(tables))).unitsPerEm, 929);
        });

        it("should adjust a font without an OS/2 table", () => {
            const tables = buildTables(650, 1);
            delete tables["OS/2"];
            const font = readFont(lib.adjustFont(buildFont(tables)));
            assert.strictEqual(font.unitsPerEm, 929);
            assert.deepStrictEqual(font.hhea, [925, -275]);
        });

        it("should fit the capitals in the line box of a font without one", () => {
            const tables = buildTables(700);
            tables.hhea.fill(0);
            const font = readFont(lib.adjustFont(buildFont(tables)));
            assert.deepStrictEqual(font.hhea, [700, 0]);
            assert.deepStrictEqual(font.win, [700, 0]);
        });

        it("should only change the metrics, with their checksums updated", () => {
            const buffer = fs.readFileSync(
                path.join(__dirname, "..", "..", "..", "static", "fonts", "roman4l.ttf")
            );
            const original = Buffer.from(buffer);
            const adjusted = lib.adjustFont(buffer);
            assert.ok(buffer.equals(original));
            assert.strictEqual(adjusted.length, buffer.length);

            // the sum of the words of a whole font is a constant, when the
            // checksum that its head table has for it is the right one
            const padded = Buffer.concat([adjusted, Buffer.alloc(3)]);
            let sum = 0;
            for (let index = 0; index < adjusted.length; index += 4) {
                sum = (sum + padded.readUInt32BE(index)) % 2 ** 32;
            }
            assert.strictEqual(sum, 0xb1b0afba);
        });

        it("should refuse a CFF font that does not state its capitals", () => {
            const tables = buildTables(750, 1);
            tables["CFF "] = Buffer.alloc(4);
            delete tables.glyf;
            delete tables.loca;
            assert.throws(
                () => lib.adjustFont(buildFont(tables)),
                /font must be a TTF for its capitals to be resized/
            );

            // a font without an H, such as one of symbols, has none to state
            delete tables.cmap;
            assert.strictEqual(readFont(lib.adjustFont(buildFont(tables))).unitsPerEm, 1000);
        });

        it("should only take a CFF font that needs no resizing", () => {
            const fitting = buildTables(700);
            fitting["CFF "] = Buffer.alloc(4);
            const font = readFont(lib.adjustFont(buildFont(fitting)));
            assert.strictEqual(font.unitsPerEm, 1000);
            assert.deepStrictEqual(font.hhea, [950, -250]);
            const larger = buildTables(750);
            larger["CFF "] = Buffer.alloc(4);
            assert.throws(
                () => lib.adjustFont(buildFont(larger)),
                /font must be a TTF for its capitals to be resized/
            );
        });

        it("should refuse capitals that no em can hold", () => {
            assert.throws(
                () => lib.adjustFont(buildFont(buildTables(1))),
                /font has capitals of an invalid height/
            );
            assert.throws(
                () => lib.adjustFont(buildFont(buildTables(32000))),
                /font has capitals of an invalid height/
            );
        });

        it("should refuse a font without the metrics tables", () => {
            const tables = buildTables(750);
            delete tables.hhea;
            assert.throws(
                () => lib.adjustFont(buildFont(tables)),
                /font has no head or hhea table/
            );
        });

        it("should refuse a damaged font", () => {
            const font = buildFont(buildTables(750));
            assert.throws(() => lib.adjustFont(font.subarray(0, 20)), /font is damaged/);
            assert.throws(() => lib.adjustFont(font.subarray(0, 130)), /font is damaged/);
            font.writeUInt32BE(0xffffffff, 20);
            assert.throws(() => lib.adjustFont(font), /font is damaged/);
        });

        it("should refuse tables too short for their fields", () => {
            const lengths = { head: 53, hhea: 35, "OS/2": 68 };
            for (const tag of Object.keys(lengths)) {
                const tables = buildTables(750);
                tables[tag] = tables[tag].subarray(0, lengths[tag]);
                assert.throws(() => lib.adjustFont(buildFont(tables)), /font is damaged/, tag);
            }
        });

        it("should measure the H when the table has no room for the capitals", () => {
            // follows it with a table that would be read as capitals of 750
            const tables = buildTables(650);
            const os2 = tables["OS/2"].subarray(0, 86);
            delete tables["OS/2"];
            const next = Buffer.from([0x02, 0xee, 0x00, 0x00]);
            const font = readFont(
                lib.adjustFont(buildFont(Object.assign({ "OS/2": os2, aaaa: next }, tables)))
            );
            assert.strictEqual(font.unitsPerEm, 929);
        });

        it("should refuse a truncated font that still has its metrics", () => {
            const tables = buildTables(750);
            tables.zzzz = Buffer.alloc(64);
            const font = buildFont(tables);
            assert.ok(lib.adjustFont(font).length === font.length);
            assert.throws(
                () => lib.adjustFont(font.subarray(0, font.length - 4)),
                /font is damaged/
            );
        });
    });

    describe("#fontLabel()", function() {
        it("should capitalize every segment of the name", () => {
            assert.strictEqual(lib.fontLabel("poiret-one"), "Poiret One");
            assert.strictEqual(lib.fontLabel("futura-3l"), "Futura 3l");
            assert.strictEqual(lib.fontLabel("amor"), "Amor");
        });

        it("should use the label of the bundled fonts", () => {
            assert.strictEqual(lib.fontLabel("script4121l"), "Script 412 1L");
            assert.strictEqual(lib.fontLabel("coolemojis"), "Cool Emojis");
        });
    });

    describe("#uploadedFonts()", function() {
        let directory = null;

        beforeEach(function() {
            directory = fs.mkdtempSync(path.join(os.tmpdir(), "signatur-fonts-"));
        });

        afterEach(function() {
            fs.rmSync(directory, { recursive: true });
        });

        const install = function(...files) {
            fs.mkdirSync(path.join(directory, "f3s", "fonts"), { recursive: true });
            fs.mkdirSync(path.join(directory, "f3s", "emoji"), { recursive: true });
            for (const file of files) fs.writeFileSync(path.join(directory, file), "");
        };

        it("should list the fonts with both halves by name", async () => {
            install("poiret-one.ttf", "poiret-one.adjusted.ttf", "f3s/fonts/poiret-one.f3s");
            install("amor.ttf", "f3s/fonts/amor.f3s");
            assert.deepStrictEqual(await lib.uploadedFonts(directory), [
                { name: "amor", label: "Amor", file: "amor.ttf" },
                { name: "poiret-one", label: "Poiret One", file: "poiret-one.adjusted.ttf" }
            ]);
        });

        it("should not take another font for an adjusted one", async () => {
            install("amor.ttf", "f3s/fonts/amor.f3s", "amor-f3s.ttf", "f3s/fonts/amor-f3s.f3s");
            assert.deepStrictEqual(await lib.uploadedFonts(directory), [
                { name: "amor-f3s", label: "Amor F3s", file: "amor-f3s.ttf" },
                { name: "amor", label: "Amor", file: "amor.ttf" }
            ]);
        });

        it("should leave out the fonts with a single half", async () => {
            install("display.ttf", "f3s/fonts/engraving.f3s");
            assert.deepStrictEqual(await lib.uploadedFonts(directory), []);
        });

        it("should leave out the fonts of the interface and the bundled ones", async () => {
            install("lato.ttf", "f3s/fonts/lato.f3s");
            install("helvetica4l.ttf", "f3s/fonts/helvetica4l.f3s");
            assert.deepStrictEqual(await lib.uploadedFonts(directory), []);
        });

        it("should leave out a font that shares its name with an emoji", async () => {
            install("amor.ttf", "f3s/fonts/amor.f3s", "f3s/emoji/amor.f3s");
            install("poiret-one.ttf", "f3s/fonts/poiret-one.f3s", "f3s/emoji/1101.coracao.f3s");
            const fonts = await lib.uploadedFonts(directory);
            assert.deepStrictEqual(
                fonts.map(font => font.name),
                ["poiret-one"]
            );
        });

        it("should leave out the invalid names", async () => {
            install("Not Valid.ttf", "f3s/fonts/Not Valid.f3s");
            install("notes.ttf", "f3s/fonts/notes.txt");
            assert.deepStrictEqual(await lib.uploadedFonts(directory), []);
        });

        it("should return no fonts before the first upload", async () => {
            assert.deepStrictEqual(await lib.uploadedFonts(directory), []);
        });

        it("should raise the errors other than a missing directory", async () => {
            const file = path.join(directory, "file");
            fs.writeFileSync(file, "");
            await assert.rejects(() => lib.uploadedFonts(file), { code: "ENOTDIR" });
        });
    });

    describe("#hiddenFonts()", function() {
        let directory = null;

        beforeEach(function() {
            directory = fs.mkdtempSync(path.join(os.tmpdir(), "signatur-fonts-"));
        });

        afterEach(function() {
            fs.rmSync(directory, { recursive: true });
        });

        it("should return no fonts before the first one is hidden", async () => {
            assert.deepStrictEqual(await lib.hiddenFonts(directory), new Set());
        });

        it("should raise the errors other than a missing directory", async () => {
            fs.writeFileSync(path.join(directory, "hidden"), "");
            await assert.rejects(() => lib.hiddenFonts(directory), { code: "ENOTDIR" });
        });
    });

    describe("#setFontVisible()", function() {
        let directory = null;

        beforeEach(function() {
            directory = fs.mkdtempSync(path.join(os.tmpdir(), "signatur-fonts-"));
        });

        afterEach(function() {
            fs.rmSync(directory, { recursive: true });
        });

        it("should hide a font and show it again", async () => {
            await lib.setFontVisible(directory, "amor", false);
            await lib.setFontVisible(directory, "amor", false);
            assert.deepStrictEqual(await lib.hiddenFonts(directory), new Set(["amor"]));
            await lib.setFontVisible(directory, "amor", true);
            await lib.setFontVisible(directory, "amor", true);
            assert.deepStrictEqual(await lib.hiddenFonts(directory), new Set());
        });

        it("should show a font when none was ever hidden", async () => {
            await lib.setFontVisible(directory, "amor", true);
            assert.deepStrictEqual(fs.readdirSync(directory), []);
        });

        it("should keep every font hidden at the same time", async () => {
            const names = Array.from({ length: 20 }, (_value, index) => "font-" + index);
            await Promise.all(names.map(name => lib.setFontVisible(directory, name, false)));
            assert.deepStrictEqual(await lib.hiddenFonts(directory), new Set(names));
        });

        it("should not leave a file that can be taken for a font", async () => {
            await lib.setFontVisible(directory, "amor", false);
            assert.deepStrictEqual(await lib.uploadedFonts(directory), []);
            assert.deepStrictEqual(fs.readdirSync(directory), ["hidden"]);
        });
    });

    describe("#fontsVisibility()", function() {
        let directory = null;

        beforeEach(function() {
            directory = fs.mkdtempSync(path.join(os.tmpdir(), "signatur-fonts-"));
        });

        afterEach(function() {
            fs.rmSync(directory, { recursive: true });
        });

        it("should tell the visible fonts from the hidden ones", async () => {
            fs.mkdirSync(path.join(directory, "f3s", "fonts"), { recursive: true });
            for (const file of ["amor.ttf", "half.ttf", "f3s/fonts/amor.f3s"]) {
                fs.writeFileSync(path.join(directory, file), "");
            }
            await lib.setFontVisible(directory, "script4l", false);
            await lib.setFontVisible(directory, "amor", false);
            const visibility = await lib.fontsVisibility(directory);
            assert.strictEqual(visibility.get("script4l"), false);
            assert.strictEqual(visibility.get("amor"), false);
            assert.strictEqual(visibility.get("helvetica1l"), true);
            assert.strictEqual(visibility.get("coolemojis"), true);

            // a font with a single half is never offered by the viewport
            assert.strictEqual(visibility.has("half"), false);
        });
    });

    describe("#fontFaces()", function() {
        it("should declare a font face per font", () => {
            const styles = lib.fontFaces([
                { name: "amor", label: "Amor", file: "amor.ttf" },
                { name: "poiret-one", label: "Poiret One", file: "poiret-one.adjusted.ttf" }
            ]);
            assert.strictEqual(styles.match(/@font-face/g).length, 2);
            assert.ok(styles.includes('font-family: "poiret-one";'));
            assert.ok(styles.includes("src: url(/static/fonts/poiret-one.adjusted.ttf);"));
        });

        it("should be empty without fonts", () => {
            assert.strictEqual(lib.fontFaces([]), "");
        });
    });
});
