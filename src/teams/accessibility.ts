import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import streamDeck from "@elgato/streamdeck";

import { axWatcher, type AxButton, type AxSnapshot } from "./ax-watcher";
import { classifyLabel, type LabelSense } from "./labels";
import { detectCallMedia } from "./media";
import { teamsMainRunningFast } from "./permissions";

export type TeamsLiveState = {
	running: boolean;
	inMeeting: boolean;
	incomingCall: boolean;
	muted: boolean | null;
	cameraOn: boolean | null;
	handRaised: boolean | null;
	permissionDenied: boolean;
	windowTitles?: string[];
	error?: string;
	/** True when Teams has a capture pipeline; used only if AX/optimistic camera is unknown. */
	cameraHint?: boolean;
	/** True when the AX helper currently sees the meeting toolbar. */
	axLive?: boolean;
	/** True when a fresh, trusted AX snapshot was available (toolbar or not). */
	axSeen?: boolean;
};

export const EMPTY_STATE: TeamsLiveState = {
	running: false,
	inMeeting: false,
	incomingCall: false,
	muted: null,
	cameraOn: null,
	handRaised: null,
	permissionDenied: false
};

function pluginDir(): string {
	return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
}

let lastDumpAt = 0;
async function dumpAx(payload: unknown): Promise<void> {
	const now = Date.now();
	if (now - lastDumpAt < 2000) return;
	lastDumpAt = now;
	try {
		const file = path.join(pluginDir(), "logs", "ax-dump.json");
		await writeFile(file, JSON.stringify(payload, null, 2), "utf8");
	} catch {
		/* ignore */
	}
}

let lastMediaAt = 0;
let lastMedia = { inCall: false, cameraLikelyOn: false };

export async function readTeamsState(): Promise<TeamsLiveState> {
	const snap = axWatcher.fresh;
	const running = snap ? snap.running : await teamsMainRunningFast();
	if (!running) {
		return { ...EMPTY_STATE };
	}

	// SlimCore/VideoCapture process hints are slow-ish (pgrep); refresh at most every 3s.
	if (Date.now() - lastMediaAt > 3000) {
		lastMedia = await detectCallMedia();
		lastMediaAt = Date.now();
	}
	const media = lastMedia;

	const state: TeamsLiveState = { ...EMPTY_STATE, running: true };

	if (snap && !snap.trusted) {
		state.permissionDenied = true;
		state.error = "Bedienungshilfen für Stream Deck fehlen";
		return state;
	}

	if (snap) {
		state.axSeen = true;
		applySnapshot(state, snap);
	} else {
		// Helper missing/stale: SlimCore + VideoCapture processes are the only (weak) hints.
		state.inMeeting = media.inCall;
		state.cameraHint = media.inCall && media.cameraLikelyOn;
	}

	await dumpAx({
		at: new Date().toISOString(),
		helper: snap ? "live" : axWatcher.available ? "stale" : "missing",
		windows: snap?.windows ?? [],
		buttons: snap?.buttons ?? [],
		scan: snap?.scan,
		media,
		derived: {
			muted: state.muted,
			cameraOn: state.cameraOn,
			handRaised: state.handRaised,
			inMeeting: state.inMeeting,
			incomingCall: state.incomingCall
		}
	});
	return state;
}

/** Fold an AX snapshot into the state. Exported so the poller can react to helper pushes. */
export function applySnapshot(state: TeamsLiveState, snap: AxSnapshot): void {
	state.windowTitles = snap.windows;
	const titleBlob = snap.windows.join(" | ").toLowerCase();
	if (/incoming|eingehend|anruf von|incoming call|ruft an/.test(titleBlob)) {
		state.incomingCall = true;
	}

	for (const btn of snap.buttons) {
		const sense = senseFromButton(btn);
		if (!sense) continue;
		state.axLive = true;
		switch (sense.kind) {
			case "mute":
				state.muted = sense.muted;
				state.inMeeting = true;
				break;
			case "camera":
				state.cameraOn = sense.cameraOn;
				state.inMeeting = true;
				break;
			case "hand":
				state.handRaised = sense.raised;
				state.inMeeting = true;
				break;
			case "accept":
				state.incomingCall = true;
				break;
			case "leave":
				state.inMeeting = true;
				break;
		}
	}
	if (state.axLive) {
		streamDeck.logger.info(
			`AX live muted=${state.muted} cam=${state.cameraOn} hand=${state.handRaised} ` +
				snap.buttons
					.map((b) => `${b.kind}[${b.dom}]=${b.desc || b.title}|v=${b.value}|s=${b.selected ?? ""}`)
					.join(" ")
		);
	}
}

/**
 * Teams toggles the accessible label with state:
 *   unmuted → "Mikro stummschalten" / "Mute mic"; muted → "Stummschaltung aufheben" / "Unmute mic".
 *   camera on → "Kamera ausschalten" / "Turn camera off"; off → "Kamera einschalten" / "Turn camera on".
 * Some builds expose aria-pressed as AXValue 0/1 instead; handle both.
 */
function senseFromButton(btn: AxButton): LabelSense | null {
	const label = [btn.title, btn.desc, btn.help, btn.roleDesc, btn.classes, btn.extra]
		.filter(Boolean)
		.join(" | ");
	const byLabel = classifyLabel(label, btn.kind);
	const toggleRole = /checkbox|toggle|switch|radio/i.test(`${btn.role} ${btn.roleDesc ?? ""}`);
	const pressed = isOn(btn.value) || (toggleRole && isOn(btn.selected ?? ""));
	const released = isOff(btn.value) || (toggleRole && isOff(btn.selected ?? ""));

	switch (btn.kind) {
		case "mute": {
			if (byLabel?.kind === "mute") return byLabel;
			if (pressed) return { kind: "mute", muted: true };
			if (released) return { kind: "mute", muted: false };
			return null;
		}
		case "camera": {
			if (byLabel?.kind === "camera") return byLabel;
			if (pressed) return { kind: "camera", cameraOn: true };
			if (released) return { kind: "camera", cameraOn: false };
			return null;
		}
		case "hand": {
			if (byLabel?.kind === "hand") return byLabel;
			if (pressed) return { kind: "hand", raised: true };
			if (released) return { kind: "hand", raised: false };
			return { kind: "hand", raised: false };
		}
		case "leave":
			return { kind: "leave" };
		case "accept":
			return { kind: "accept" };
		default:
			return null;
	}
}

function isOn(v: string): boolean {
	return v === "1" || /^(true|on|yes)$/i.test(v);
}

function isOff(v: string): boolean {
	return v === "0" || /^(false|off|no)$/i.test(v);
}
