import streamDeck from "@elgato/streamdeck";

import { teamsPoller } from "../state/poller";
import { axWatcher } from "./ax-watcher";
import { HOTKEYS, type ControlKind } from "./labels";
import { runControlLines } from "./osascript";
import { openMacPrivacySettings, teamsMainRunningFast } from "./permissions";

export type ToggleResult = {
	ok: boolean;
	method: "ax-press" | "hotkey" | "none";
	detail?: string;
};

/**
 * Prefer pressing the real Teams toolbar button through Accessibility: works while
 * Teams is in the background and never steals focus. Fall back to the Teams shortcut.
 */
export async function performControl(kind: ControlKind): Promise<ToggleResult> {
	const running = teamsPoller.state.running || (await teamsMainRunningFast());
	if (!running) {
		return { ok: false, method: "none", detail: "teams-not-running" };
	}

	const hasButton = axWatcher.fresh?.buttons.some((b) => b.kind === kind) ?? false;
	if (hasButton) {
		const pressed = await axWatcher.press(kind);
		if (pressed.ok) {
			return { ok: true, method: "ax-press", detail: pressed.detail };
		}
		streamDeck.logger.warn(`AX press ${kind} failed: ${pressed.detail}; using hotkey`);
	}

	const hotkeyOk = await sendHotkey(kind);
	if (hotkeyOk) {
		return { ok: true, method: "hotkey" };
	}
	return { ok: false, method: "none", detail: "hotkey-failed" };
}

async function sendHotkey(kind: ControlKind): Promise<boolean> {
	const hk = HOTKEYS[kind];
	const mods = hk.modifiers.join(", ");
	const result = await runControlLines(
		[
			`tell application "System Events"`,
			`  set wasFront to false`,
			`  try`,
			`    set wasFront to frontmost of process "MSTeams"`,
			`  end try`,
			`  if wasFront is false then`,
			`    try`,
			`      set frontmost of process "MSTeams" to true`,
			`    end try`,
			`    delay 0.05`,
			`  end if`,
			`  keystroke "${hk.key}" using {${mods}}`,
			`end tell`
		],
		2000
	);
	const ok = result.ok;
	if (!ok && /1743|keine berechtigung|not allowed to send/i.test(result.stderr + result.stdout)) {
		await openMacPrivacySettings();
	}
	if (!ok) {
		streamDeck.logger.warn(
			`Hotkey ${kind} failed out=${result.stdout.slice(0, 80)} err=${result.stderr.slice(0, 120)}`
		);
	}
	return ok;
}
