const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { JSDOM } = require("jsdom");

const STATIC_PATH = path.resolve(__dirname, "..", "..", "..", "..", "static", "js");
const SCRIPTS = ["plugins/fontsmanager.js"];

// fonts listed by the server, one of each kind: an uploaded font that
// is visible, a bundled one that is hidden, the emojis, that are not
// removed from this tab, and a font that the viewport never offers
const FONTS = [
    {
        name: "poiret-one",
        label: "Poiret One",
        ttf: { size: 2048 },
        f3s: { size: 4096 },
        visible: true,
        removable: true
    },
    {
        name: "script4l",
        label: "Script 4L",
        ttf: { size: 2048 },
        f3s: null,
        visible: false,
        removable: true
    },
    {
        name: "coolemojis",
        label: "Cool Emojis",
        ttf: { size: 2048 },
        f3s: null,
        visible: true,
        removable: false
    },
    {
        name: "half",
        label: "half",
        ttf: { size: 2048 },
        f3s: null,
        visible: null,
        removable: true
    }
];

describe("FontsManager", function() {
    let window = null;
    let jQuery = null;
    let container = null;
    let requests = null;
    let respond = null;

    // waits for the pending requests of the plugin to be handled
    const settle = function() {
        return new Promise(resolve => window.setTimeout(resolve, 0));
    };

    // returns the row of the font with the given name
    const row = function(name) {
        return container.find('.fonts-row[data-name="' + name + '"]');
    };

    // returns the option that is checked on the row of the font with
    // the given name, as the admin reads it, null when there is none
    const checked = function(name) {
        const input = row(name).find(".option-chip-input:checked");
        return input.length ? input.next(".option-chip").text() : null;
    };

    // picks the option with the given text on the row of the font
    // with the given name, waiting for the server to answer
    const pick = async function(name, text) {
        const input = row(name)
            .find(".option-chip")
            .filter(function() {
                return jQuery(this).text() === text;
            })
            .prev(".option-chip-input");
        input.prop("checked", true).trigger("change");
        await settle();
    };

    beforeEach(async function() {
        const dom = new JSDOM("<!DOCTYPE html><html><body></body></html>", {
            url: "http://localhost/settings",
            runScripts: "outside-only"
        });
        window = dom.window;
        jQuery = require("jquery")(window);

        // records the requests sent to the server, listing the fonts and
        // accepting every change unless a test answers in another way
        requests = [];
        respond = () => ({ status: 200, json: () => Promise.resolve({ status: "ok" }) });
        window.fetch = function(url, options) {
            if (!options) {
                return Promise.resolve({
                    status: 200,
                    json: () => Promise.resolve({ fonts: FONTS })
                });
            }
            requests.push([options.method, url, String(options.body || "")]);
            return Promise.resolve().then(respond);
        };

        const context = dom.getInternalVMContext();
        for (const script of SCRIPTS) {
            const filePath = path.join(STATIC_PATH, script);
            const code = fs.readFileSync(filePath, "utf8");
            new vm.Script(code, { filename: filePath }).runInContext(context);
        }

        container = jQuery("<div></div>").appendTo("body");
        container.attr({
            "data-label-delete": "Delete",
            "data-label-visible": "Visible",
            "data-label-hidden": "Hidden",
            "data-label-shown": "visible to the users.",
            "data-label-concealed": "hidden from the users.",
            "data-label-network-error": "The request failed."
        });
        container.append('<div class="fonts-feedback" hidden></div>');
        container.append('<div class="fonts-list"></div>');
        container.fontsmanager();
        await settle();
    });

    afterEach(function() {
        window.close();
    });

    describe("#buildVisibility()", function() {
        it("should check the option in effect for every font", () => {
            assert.strictEqual(checked("poiret-one"), "Visible");
            assert.strictEqual(checked("script4l"), "Hidden");
            assert.strictEqual(checked("coolemojis"), "Visible");
        });

        it("should only keep the place of the options of a font that is never offered", () => {
            const options = row("half").find(".fonts-row-visibility");
            assert.strictEqual(checked("half"), null);
            assert.strictEqual(options.hasClass("fonts-row-fixed"), true);
            assert.strictEqual(options.find(".option-chip-input:enabled").length, 0);
            assert.strictEqual(row("poiret-one").find(".fonts-row-fixed").length, 0);
        });
    });

    describe("#renderFontsList()", function() {
        it("should name the fonts as the users see them", () => {
            const name = row("script4l").find(".fonts-row-name");
            assert.strictEqual(name.text(), "Script 4L");
            assert.strictEqual(name.attr("title"), "script4l");
        });

        it("should tell the hidden fonts apart", () => {
            assert.strictEqual(row("script4l").hasClass("fonts-row-hidden"), true);
            assert.strictEqual(row("poiret-one").hasClass("fonts-row-hidden"), false);
            assert.strictEqual(row("half").hasClass("fonts-row-hidden"), false);
        });

        it("should not let the emojis be removed", () => {
            const button = row("coolemojis").find(".fonts-delete");
            assert.strictEqual(button.prop("disabled"), true);
            assert.strictEqual(button.hasClass("fonts-row-fixed"), true);
            assert.strictEqual(
                row("poiret-one")
                    .find(".fonts-delete")
                    .prop("disabled"),
                false
            );
        });
    });

    describe("#visibility", function() {
        it("should hide a font as soon as the option is picked", async () => {
            await pick("poiret-one", "Hidden");
            assert.deepStrictEqual(requests, [
                ["POST", "/settings/fonts/poiret-one/visibility", "visible=0"]
            ]);
            assert.strictEqual(checked("poiret-one"), "Hidden");
            assert.strictEqual(row("poiret-one").hasClass("fonts-row-hidden"), true);
            const feedback = container.find(".fonts-feedback");
            assert.strictEqual(feedback.attr("data-status"), "success");
            assert.strictEqual(feedback.text(), "Poiret One: hidden from the users.");
        });

        it("should show a hidden font again", async () => {
            await pick("script4l", "Visible");
            assert.deepStrictEqual(requests, [
                ["POST", "/settings/fonts/script4l/visibility", "visible=1"]
            ]);
            assert.strictEqual(row("script4l").hasClass("fonts-row-hidden"), false);
            assert.strictEqual(
                container.find(".fonts-feedback").text(),
                "Script 4L: visible to the users."
            );
        });

        it("should not take another change until the server answers", async () => {
            let answer = null;
            respond = () => new Promise(resolve => (answer = resolve));
            await pick("poiret-one", "Hidden");
            const inputs = row("poiret-one").find(".option-chip-input");
            assert.strictEqual(inputs.filter(":enabled").length, 0);
            answer({ status: 200, json: () => Promise.resolve({ status: "ok" }) });
            await settle();
            assert.strictEqual(inputs.filter(":enabled").length, 2);
        });

        it("should go back to the option in effect when the server refuses", async () => {
            respond = () => ({
                status: 404,
                json: () => Promise.resolve({ error: "font not found" })
            });
            await pick("poiret-one", "Hidden");
            assert.strictEqual(checked("poiret-one"), "Visible");
            assert.strictEqual(row("poiret-one").hasClass("fonts-row-hidden"), false);
            const feedback = container.find(".fonts-feedback");
            assert.strictEqual(feedback.attr("data-status"), "error");
            assert.strictEqual(feedback.text(), "font not found");
        });

        it("should go back to the option in effect when the fonts can not be listed", async () => {
            // the list is what brings the state of the server back, so the
            // option has to be restored without it
            respond = () => ({
                status: 500,
                json: () => Promise.resolve({ error: "no space left" })
            });
            const send = window.fetch;
            window.fetch = (url, options) => {
                return options ? send(url, options) : Promise.reject(new Error("offline"));
            };
            await pick("poiret-one", "Hidden");
            assert.strictEqual(checked("poiret-one"), "Visible");
            assert.strictEqual(container.find(".fonts-feedback").text(), "no space left");
            assert.strictEqual(row("poiret-one").find(".option-chip-input:enabled").length, 2);
        });

        it("should go back to the option in effect when the request fails", async () => {
            respond = () => Promise.reject(new Error("offline"));
            await pick("script4l", "Visible");
            assert.strictEqual(checked("script4l"), "Hidden");
            assert.strictEqual(container.find(".fonts-feedback").text(), "The request failed.");
            assert.strictEqual(row("script4l").find(".option-chip-input:enabled").length, 2);
        });

        it("should tell that the request failed for an answer it can not read", async () => {
            respond = () => ({ status: 502, json: () => Promise.reject(new Error("html")) });
            await pick("poiret-one", "Hidden");
            assert.strictEqual(checked("poiret-one"), "Visible");
            assert.strictEqual(container.find(".fonts-feedback").text(), "The request failed.");
        });
    });
});
