import { action } from "@elgato/streamdeck";

import type { TeamsLiveState } from "../teams/accessibility";
import { LiveToggleAction } from "./live-toggle";
import { KEY_IMAGES, type KeyLook } from "./shared";

@action({ UUID: "com.teamslive.plugin.camera" })
export class CameraAction extends LiveToggleAction {
	protected readonly kind = "camera" as const;
	protected readonly idle: KeyLook = { image: KEY_IMAGES.cameraIdle };

	protected look(state: TeamsLiveState): KeyLook {
		const on = state.cameraOn ?? false;
		return on ? { image: KEY_IMAGES.cameraOn } : { image: KEY_IMAGES.cameraOff };
	}
}
