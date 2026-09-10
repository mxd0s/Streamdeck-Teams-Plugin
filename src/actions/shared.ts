import streamDeck from "@elgato/streamdeck";

import type { TeamsLiveState } from "../teams/accessibility";
import { openMacPrivacySettings, resetSettingsPromptGate } from "../teams/permissions";
import type { ToggleResult } from "../teams/toggle";

export type KeyLike = {
	isKey(): boolean;
	setTitle(title: string): Promise<void>;
	setImage?(image?: string): Promise<void>;
};

export const KEY_IMAGES = {
	muteOn: "imgs/actions/mute/key",
	muteOff: "imgs/actions/mute/key-off",
	muteIdle: "imgs/actions/mute/key-idle",
	cameraOn: "imgs/actions/camera/key",
	cameraOff: "imgs/actions/camera/key-off",
	cameraIdle: "imgs/actions/camera/key-idle",
	handUp: "imgs/actions/raise-hand/key",
	handDown: "imgs/actions/raise-hand/key-off",
	handIdle: "imgs/actions/raise-hand/key-idle",
	callAccept: "imgs/actions/call/key",
	callLeave: "imgs/actions/call/key-off",
	callIdle: "imgs/actions/call/key-idle"
} as const;

export type KeyLook = { image: string; title?: string };

export async function paint(action: KeyLike, look: KeyLook): Promise<void> {
	if (!action.isKey()) return;
	await action.setImage?.(look.image);
	await action.setTitle("");
}

export async function paintAll(actions: Iterable<KeyLike>, look: KeyLook): Promise<void> {
	for (const a of actions) {
		await paint(a, look);
	}
}

/**
 * Shared "not usable right now" looks. Returns the look to paint, or null when the
 * action should render its live state.
 */
export function inactiveLook(state: TeamsLiveState, idle: KeyLook): KeyLook | null {
	if (state.permissionDenied) {
		return { image: idle.image };
	}
	if (!state.running) {
		return { image: idle.image };
	}
	return null;
}

export async function handleControlResult(
	action: { showAlert(): Promise<void>; setTitle(title: string): Promise<void> },
	result: ToggleResult,
	permissionDenied: boolean
): Promise<void> {
	if (result.ok) {
		return;
	}
	const notRunning = /teams-not-running|nicht gefunden/i.test(result.detail ?? "");
	const permission = /1743|apple[- ]?events|keine berechtigung|not allowed to send/i.test(result.detail ?? "");
	if (!permissionDenied && !notRunning && !permission) {
		streamDeck.logger.warn(`Control failed: ${result.method} ${result.detail ?? ""}`);
		return;
	}
	await action.showAlert();
	if (permissionDenied || permission) {
		streamDeck.logger.warn(`Control blocked: ${result.detail}`);
		resetSettingsPromptGate();
		await openMacPrivacySettings();
	} else {
		streamDeck.logger.warn(`Control failed: ${result.method} ${result.detail ?? ""}`);
	}
}
