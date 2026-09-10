import { action } from "@elgato/streamdeck";

import type { TeamsLiveState } from "../teams/accessibility";
import { LiveToggleAction } from "./live-toggle";
import { KEY_IMAGES, type KeyLook } from "./shared";

@action({ UUID: "com.teamslive.plugin.mute" })
export class MuteAction extends LiveToggleAction {
	protected readonly kind = "mute" as const;
	protected readonly idle: KeyLook = { image: KEY_IMAGES.muteIdle };

	protected look(state: TeamsLiveState): KeyLook {
		const muted = state.muted ?? false;
		return muted ? { image: KEY_IMAGES.muteOff } : { image: KEY_IMAGES.muteOn };
	}
}
