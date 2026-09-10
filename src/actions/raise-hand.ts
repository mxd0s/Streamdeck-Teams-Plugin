import { action } from "@elgato/streamdeck";

import type { TeamsLiveState } from "../teams/accessibility";
import { LiveToggleAction } from "./live-toggle";
import { KEY_IMAGES, type KeyLook } from "./shared";

@action({ UUID: "com.teamslive.plugin.raise-hand" })
export class RaiseHandAction extends LiveToggleAction {
	protected readonly kind = "hand" as const;
	protected readonly idle: KeyLook = { image: KEY_IMAGES.handIdle };

	protected look(state: TeamsLiveState): KeyLook {
		const up = state.handRaised ?? false;
		return up ? { image: KEY_IMAGES.handUp } : { image: KEY_IMAGES.handDown };
	}
}
