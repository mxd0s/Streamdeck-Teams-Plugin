/**
 * DE/EN label patterns for Microsoft Teams meeting controls.
 * Matching is case-insensitive substring against AX title/description.
 */

export type ControlKind = "mute" | "camera" | "hand" | "accept" | "leave";

export type LabelSense =
	| { kind: "mute"; muted: boolean }
	| { kind: "camera"; cameraOn: boolean }
	| { kind: "hand"; raised: boolean }
	| { kind: "accept" }
	| { kind: "leave" };

/** Patterns that indicate the control; order matters (more specific first). */
const MUTE_MUTED = [
	"wieder aktivieren",
	"wieder einschalten",
	"stummschaltung aufheben",
	"mikrofon aktivieren",
	"mikrofon einschalten",
	"mikrofon ist stumm",
	"mikro ist stumm",
	"stummgeschaltet",
	"unmute",
	"mic muted",
	"microphone muted",
	"muted"
];

const MUTE_UNMUTED = [
	"mute mic",
	"mute microphone",
	"mikrofon stummschalten",
	"stummschalten",
	"mute"
];

const CAMERA_OFF = [
	"wieder aktivieren",
	"wieder einschalten",
	"turn camera on",
	"start video",
	"start my video",
	"kamera einschalten",
	"kamera aktivieren",
	"video starten",
	"kamera starten",
	"turn on camera"
];

const CAMERA_ON = [
	"turn camera off",
	"stop video",
	"stop my video",
	"kamera ausschalten",
	"video beenden",
	"video stoppen",
	"turn off camera",
	"camera off"
];

// New Teams labels the toolbar button just "Heben" / "Senken" (EN "Raise" / "Lower").
const HAND_RAISED = [
	"lower hand",
	"hand senken",
	"hand runter",
	"lower your hand",
	"senken",
	"lower"
];

const HAND_DOWN = [
	"raise hand",
	"hand heben",
	"raise your hand",
	"heben",
	"raise"
];

const ACCEPT = [
	"accept",
	"annehmen",
	"accept with audio",
	"mit audio annehmen",
	"accept call",
	"anruf annehmen"
];

const LEAVE = [
	"leave",
	"hang up",
	"hangup",
	"end call",
	"verlassen",
	"auflegen",
	"anruf beenden",
	"besprechung verlassen",
	"meeting verlassen",
	"leave call",
	"leave meeting"
];

function includesAny(text: string, patterns: string[]): boolean {
	return patterns.some((p) => text.includes(p));
}

export function classifyLabel(raw: string, kind?: ControlKind): LabelSense | null {
	const text = raw.toLowerCase().trim();
	if (!text) {
		return null;
	}

	const mute = !kind || kind === "mute";
	const camera = !kind || kind === "camera";
	const hand = !kind || kind === "hand";
	const call = !kind || kind === "accept" || kind === "leave";

	if (call && includesAny(text, ACCEPT) && !includesAny(text, ["decline", "ablehnen", "reject"])) {
		return { kind: "accept" };
	}

	if (mute && includesAny(text, MUTE_MUTED)) {
		return { kind: "mute", muted: true };
	}
	if (mute && includesAny(text, MUTE_UNMUTED)) {
		return { kind: "mute", muted: false };
	}

	if (camera && includesAny(text, CAMERA_OFF)) {
		return { kind: "camera", cameraOn: false };
	}
	if (camera && includesAny(text, CAMERA_ON)) {
		return { kind: "camera", cameraOn: true };
	}

	if (hand && includesAny(text, HAND_RAISED)) {
		return { kind: "hand", raised: true };
	}
	if (hand && includesAny(text, HAND_DOWN)) {
		return { kind: "hand", raised: false };
	}

	if (call && includesAny(text, LEAVE)) {
		return { kind: "leave" };
	}

	return null;
}

export const HOTKEYS: Record<ControlKind, { key: string; modifiers: string[] }> = {
	mute: { key: "m", modifiers: ["command down", "shift down"] },
	camera: { key: "o", modifiers: ["command down", "shift down"] },
	hand: { key: "k", modifiers: ["command down", "shift down"] },
	accept: { key: "s", modifiers: ["command down", "shift down"] },
	leave: { key: "h", modifiers: ["command down", "shift down"] }
};

export const TEAM_PROCESS_NAMES = [
	"MSTeams",
	"Microsoft Teams",
	"Microsoft Teams (work or school)",
	"Microsoft Teams classic",
	"Teams"
];
