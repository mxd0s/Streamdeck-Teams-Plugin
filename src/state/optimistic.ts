import type { TeamsLiveState } from "../teams/accessibility";
import type { ControlKind } from "../teams/labels";

let muted: boolean | null = null;
let cameraOn: boolean | null = null;
let handRaised: boolean | null = null;
let inMeeting = false;

/** After a key press, ignore AX readings for this control briefly so a stale snapshot can't flip it back. */
const lastToggleAt: Partial<Record<ControlKind, number>> = {};
const TOGGLE_GRACE_MS = 800;

/** Consecutive AX snapshots without a meeting toolbar before we declare the call over. */
let noToolbarStreak = 0;
const NO_TOOLBAR_STREAK = 2;

function reset(): void {
	muted = null;
	cameraOn = null;
	handRaised = null;
	inMeeting = false;
	noToolbarStreak = 0;
}

export function applyOptimisticToggle(kind: ControlKind): void {
	const now = Date.now();
	switch (kind) {
		case "mute":
			muted = !(muted ?? false);
			inMeeting = true;
			lastToggleAt.mute = now;
			break;
		case "camera":
			cameraOn = !(cameraOn ?? false);
			inMeeting = true;
			lastToggleAt.camera = now;
			break;
		case "hand":
			handRaised = !(handRaised ?? false);
			inMeeting = true;
			lastToggleAt.hand = now;
			break;
		case "accept":
			inMeeting = true;
			break;
		case "leave":
			reset();
			break;
		default:
			break;
	}
}

function recentlyToggled(kind: ControlKind): boolean {
	return Date.now() - (lastToggleAt[kind] ?? 0) < TOGGLE_GRACE_MS;
}

export function mergeOptimistic(state: TeamsLiveState): TeamsLiveState {
	if (!state.running) {
		reset();
		return state;
	}

	if (state.axLive) {
		// Toolbar visible: Accessibility is authoritative.
		noToolbarStreak = 0;
		inMeeting = true;
		if (state.muted !== null && !recentlyToggled("mute")) muted = state.muted;
		if (state.cameraOn !== null && !recentlyToggled("camera")) cameraOn = state.cameraOn;
		if (state.handRaised !== null && !recentlyToggled("hand")) handRaised = state.handRaised;
	} else if (state.axSeen) {
		// Helper is healthy but sees no meeting controls → not in a call (with hysteresis).
		noToolbarStreak += 1;
		if (noToolbarStreak >= NO_TOOLBAR_STREAK) {
			muted = null;
			cameraOn = null;
			handRaised = null;
			inMeeting = false;
		}
	} else {
		// No AX at all: fall back to process hints + optimistic memory.
		if (state.inMeeting) inMeeting = true;
		if (cameraOn === null && state.cameraHint) cameraOn = true;
	}

	return {
		...state,
		inMeeting,
		muted,
		cameraOn,
		handRaised
	};
}
