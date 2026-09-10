import {
	KeyDownEvent,
	SingletonAction,
	WillAppearEvent,
	WillDisappearEvent
} from "@elgato/streamdeck";

import { teamsPoller } from "../state/poller";
import type { TeamsLiveState } from "../teams/accessibility";
import type { ControlKind } from "../teams/labels";
import { performControl } from "../teams/toggle";
import { handleControlResult, inactiveLook, paint, paintAll, type KeyLook } from "./shared";

/**
 * Base for Mute / Camera / Hand: one Teams control, painted from the live state,
 * flipped optimistically on key press and corrected by Accessibility within ~200 ms.
 */
export abstract class LiveToggleAction extends SingletonAction {
	#visible = 0;
	#unsub: (() => void) | null = null;

	protected abstract readonly kind: ControlKind;
	protected abstract readonly idle: KeyLook;
	protected abstract look(state: TeamsLiveState): KeyLook;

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
		// Outside a meeting (as confirmed by Accessibility) there is nothing to flip visually;
		// still forward the shortcut in case the toolbar simply wasn't recognised.
		const optimistic = teamsPoller.state.inMeeting || !teamsPoller.state.axSeen;
		if (optimistic) {
			teamsPoller.applyLocalToggle(this.kind);
			await paint(ev.action, this.look(teamsPoller.state));
		}
		const result = await performControl(this.kind);
		if (!result.ok && optimistic) {
			teamsPoller.applyLocalToggle(this.kind);
			await paint(ev.action, this.look(teamsPoller.state));
		}
		await handleControlResult(ev.action, result, teamsPoller.state.permissionDenied);
	}

	async #apply(state: TeamsLiveState): Promise<void> {
		const inactive = inactiveLook(state, this.idle);
		if (inactive) {
			await paintAll(this.actions, inactive);
			return;
		}
		if (!state.inMeeting) {
			await paintAll(this.actions, this.idle);
			return;
		}
		await paintAll(this.actions, this.look(state));
	}
}
