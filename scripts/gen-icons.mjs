// Generates all plugin images (pastel / cream theme) as SVG → PNG.
// Run: npm run icons
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "com.teamslive.plugin.sdPlugin", "imgs");
const work = mkdtempSync(path.join(tmpdir(), "teams-live-icons-"));

// Palette
const CREAM = "#F4ECDD";
const CREAM_DEEP = "#E9DFCC";
const SAGE = "#A9D3B5";
const SAGE_LINE = "#6E9F7E";
const ROSE = "#EDB2A8";
const ROSE_LINE = "#C4766B";
const APRICOT = "#F5CB93";
const APRICOT_LINE = "#C98F4E";
const STONE = "#D9D0C1";
const STONE_LINE = "#A79C89";
const UI_GLYPH = "#E4E0D9"; // action-list / category icons on Stream Deck's dark UI

const tones = {
	on: { fill: SAGE, line: SAGE_LINE },
	off: { fill: ROSE, line: ROSE_LINE },
	warm: { fill: APRICOT, line: APRICOT_LINE },
	idle: { fill: STONE, line: STONE_LINE },
	ui: { fill: UI_GLYPH, line: "none" }
};

/** Shapes are drawn twice: thick outline first, fill on top → clean union silhouette.
 *  `stroke` is in the shape's local units. Material 24px paths are scaled ~3.2×, so
 *  they need ~3.1 to match the 10px outline of the native 144px glyphs. */
function shape(shapes, tone, stroke = 10, dx = 0, dy = 0, extra = "") {
	const outline = tone.line === "none" ? "" : shapes.map((s) => s(tone.line, tone.line, stroke)).join("");
	const inner = outline + shapes.map((s) => s(tone.fill, "none", 0)).join("") + extra;
	return dx || dy ? `<g transform="translate(${dx} ${dy})">${inner}</g>` : inner;
}

const rect = (x, y, w, h, rx, extra = "") => (fill, stroke, sw) =>
	`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round" ${extra}/>`;
const pathS = (d, extra = "") => (fill, stroke, sw) =>
	`<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round" ${extra}/>`;
/** Line-only element (cradle/stem): drawn as stroke in outline pass, then re-stroked in fill colour. */
const line = (d, w) => (fill, stroke, sw) =>
	`<path d="${d}" fill="none" stroke="${stroke === "none" ? fill : stroke}" stroke-width="${w + sw}" stroke-linecap="round" stroke-linejoin="round"/>`;

// Glyphs live in a 144×144 box, visually centred at (72, 72) now that keys have no titles.
const glyphs = {
	mic: [
		line("M46 54 v6 a26 26 0 0 0 52 0 v-6", 9),
		line("M72 88 v12", 9),
		line("M56 102 h32", 9),
		rect(56, 18, 32, 54, 16)
	],
	camera: [
		pathS("M96 56 L118 43 v40 L96 70 z"),
		rect(26, 40, 66, 46, 12)
	],
	hand: [
		rect(30, 60, 12, 30, 6, 'transform="rotate(-32 36 75)"'),
		rect(44, 34, 12, 42, 6),
		rect(58, 22, 12, 54, 6),
		rect(72, 18, 12, 58, 6),
		rect(86, 28, 12, 48, 6),
		rect(44, 60, 54, 38, 15)
	],
	// Material "call" / "call_end" handsets, scaled from 24 → ~90 px
	phoneUp: [
		pathS(
			"M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z",
			'transform="translate(34 22) scale(3.15)"'
		)
	],
	phoneDown: [
		pathS(
			"M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85-.18.18-.43.28-.7.28-.28 0-.53-.11-.71-.29L.29 13.08c-.18-.17-.29-.42-.29-.7 0-.28.11-.53.29-.71C3.34 8.78 7.46 7 12 7s8.66 1.78 11.71 4.67c.18.18.29.43.29.71 0 .28-.11.53-.29.71l-2.48 2.48c-.18.18-.43.29-.71.29-.27 0-.52-.11-.7-.28-.79-.74-1.69-1.36-2.67-1.85-.33-.16-.56-.5-.56-.9v-3.1C15.15 9.25 13.6 9 12 9z",
			'transform="translate(33 36) scale(3.25)"'
		)
	]
};

const background = `
  <defs>
    <radialGradient id="sheen" cx="30%" cy="20%" r="90%">
      <stop offset="0" stop-color="#FFFFFF" stop-opacity=".55"/>
      <stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="144" height="144" rx="30" fill="${CREAM}"/>
  <rect width="144" height="144" rx="30" fill="url(#sheen)"/>
  <rect x="3" y="3" width="138" height="138" rx="28" fill="none" stroke="${CREAM_DEEP}" stroke-width="3"/>`;

const slash = `
  <path d="M38 106 L106 22" stroke="${CREAM}" stroke-width="18" stroke-linecap="round"/>
  <path d="M38 106 L106 22" stroke="${ROSE_LINE}" stroke-width="9" stroke-linecap="round"/>`;

function svg(body, withBackground = true) {
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 144 144" width="144" height="144">${withBackground ? background : ""}${body}</svg>`;
}

/** Key images (72 / 144). */
const keys = {
	"actions/mute/key": svg(shape(glyphs.mic, tones.on, 10, 0, 12)),
	"actions/mute/key-off": svg(shape(glyphs.mic, tones.off, 10, 0, 12, slash)),
	"actions/mute/key-idle": svg(shape(glyphs.mic, tones.idle, 10, 0, 12)),
	"actions/camera/key": svg(shape(glyphs.camera, tones.on, 10, 0, 9)),
	"actions/camera/key-off": svg(shape(glyphs.camera, tones.off, 10, 0, 9, slash)),
	"actions/camera/key-idle": svg(shape(glyphs.camera, tones.idle, 10, 0, 9)),
	"actions/raise-hand/key": svg(shape(glyphs.hand, tones.warm, 10, 11, 14)),
	"actions/raise-hand/key-off": svg(shape(glyphs.hand, tones.idle, 10, 11, 14)),
	"actions/raise-hand/key-idle": svg(shape(glyphs.hand, tones.idle, 10, 11, 14)),
	"actions/call/key": svg(shape(glyphs.phoneUp, tones.on, 3.1)),
	"actions/call/key-off": svg(shape(glyphs.phoneDown, tones.off, 3.1)),
	"actions/call/key-idle": svg(shape(glyphs.phoneUp, tones.idle, 3.1)),
	"plugin/marketplace": svg(shape(glyphs.mic, tones.on, 10, 0, 12))
};

/** Monochrome glyphs for Stream Deck's own UI (20 / 40 and 28 / 56). */
const uiIcons = {
	"actions/mute/icon": svg(shape(glyphs.mic, tones.ui, 10, 0, 12), false),
	"actions/camera/icon": svg(shape(glyphs.camera, tones.ui, 10, 0, 9), false),
	"actions/raise-hand/icon": svg(shape(glyphs.hand, tones.ui, 10, 11, 14), false),
	"actions/call/icon": svg(shape(glyphs.phoneUp, tones.ui, 3.1), false),
	"plugin/category-icon": svg(shape(glyphs.mic, tones.ui, 10, 0, 12), false)
};

const renderer = path.join(work, "render-svg");
execFileSync("swiftc", ["-O", path.join(root, "scripts", "render-svg.swift"), "-o", renderer], { stdio: "inherit" });

function render(name, markup, sizes) {
	const svgFile = path.join(work, name.replace(/\//g, "_") + ".svg");
	writeFileSync(svgFile, markup);
	mkdirSync(path.dirname(path.join(out, name)), { recursive: true });
	for (const [suffix, size] of sizes) {
		execFileSync(renderer, [svgFile, path.join(out, `${name}${suffix}.png`), String(size)]);
	}
}

for (const [name, markup] of Object.entries(keys)) {
	const sizes = name.endsWith("marketplace") ? [["", 256], ["@2x", 512]] : [["", 72], ["@2x", 144]];
	render(name, markup, sizes);
}
for (const [name, markup] of Object.entries(uiIcons)) {
	const sizes = name.endsWith("category-icon") ? [["", 28], ["@2x", 56]] : [["", 20], ["@2x", 40]];
	render(name, markup, sizes);
}
console.log(`icons written to ${out}`);
