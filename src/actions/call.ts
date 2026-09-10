import {
	action,
	KeyDownEvent,
	SingletonAction,
	WillAppearEvent,
	WillDisappearEvent
} from "@elgato/streamdeck";

import { teamsPoller } from "../state/poller";
import type { TeamsLiveState } from "../teams/accessibility";
import { performControl } from "../teams/toggle";
import { handleControlResult, inactiveLook, KEY_IMAGES, paintAll, type KeyLook } from "./shared";

const IDLE: KeyLook = { image: KEY_IMAGES.callIdle };
const ACCEPT: KeyLook = { image: KEY_IMAGES.callAccept };
const LEAVE: KeyLook = { image: KEY_IMAGES.callLeave };

/** One key: accept while a call rings, hang up while in a call, neutral otherwise. */
@action({ UUID: "com.teamslive.plugin.call" })
export class CallAction extends SingletonAction {
	#visible = 0;
	#unsub: (() => void) | null = null;

	override onWillAppear(ev: WillAppearEvent): void {
		if (!ev.action.isKey()) {
			return;
		}
		this.#visible += 1;
		this.#unsub ??= teamsPoller.subscribe((state) => {
			void this.#apply(state);
		});
		void this.#apply(teamsPoller.state);
	}

	override onWillDisappear(_ev: WillDisappearEvent): void {
		this.#visible = Math.max(0, this.#visible - 1);
		if (this.#visible === 0) {
			this.#unsub?.();
			this.#unsub = null;
		}
	}

	override async onKeyDown(ev: KeyDownEvent): Promise<void> {
		const kind = teamsPoller.state.inMeeting ? "leave" : "accept";
		const result = await performControl(kind);
		if (result.ok) {
			teamsPoller.applyLocalToggle(kind);
		}
		await handleControlResult(ev.action, result, teamsPoller.state.permissionDenied);
	}

	async #apply(state: TeamsLiveState): Promise<void> {
		const inactive = inactiveLook(state, IDLE);
		if (inactive) {
			await paintAll(this.actions, inactive);
			return;
		}
		if (state.inMeeting) {
			await paintAll(this.actions, LEAVE);
		} else if (state.incomingCall) {
			await paintAll(this.actions, ACCEPT);
		} else {
			await paintAll(this.actions, IDLE);
		}
	}
}
