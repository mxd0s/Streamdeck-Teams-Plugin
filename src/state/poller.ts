import streamDeck from "@elgato/streamdeck";

import { applyOptimisticToggle, mergeOptimistic } from "./optimistic";
import { EMPTY_STATE, readTeamsState, type TeamsLiveState } from "../teams/accessibility";
import { axWatcher } from "../teams/ax-watcher";
import type { ControlKind } from "../teams/labels";

export type StateListener = (state: TeamsLiveState) => void;

/** Safety-net poll; real updates are pushed by the AX helper. */
const POLL_MS = 2000;

class TeamsStatePoller {
	#listeners = new Set<StateListener>();
	#timer: NodeJS.Timeout | null = null;
	#unsubAx: (() => void) | null = null;
	#state: TeamsLiveState = { ...EMPTY_STATE };
	#polling = false;
	#rerun = false;

	get state(): TeamsLiveState {
		return this.#state;
	}

	subscribe(listener: StateListener): () => void {
		this.#listeners.add(listener);
		listener(this.#state);
		this.#ensureRunning();
		return () => {
			this.#listeners.delete(listener);
			if (this.#listeners.size === 0) {
				this.#stop();
			}
		};
	}

	async refresh(): Promise<TeamsLiveState> {
		await this.#tick();
		return this.#state;
	}

	/** Update titles immediately after a shortcut/press, without waiting for AX. */
	applyLocalToggle(kind: ControlKind): void {
		applyOptimisticToggle(kind);
		this.#emit(mergeOptimistic({ ...this.#state, running: true }));
	}

	#ensureRunning(): void {
		if (this.#timer) {
			return;
		}
		axWatcher.start();
		this.#unsubAx ??= axWatcher.subscribe(() => {
			void this.#tick();
		});
		void this.#tick();
		this.#timer = setInterval(() => {
			void this.#tick();
		}, POLL_MS);
	}

	#stop(): void {
		if (this.#timer) {
			clearInterval(this.#timer);
			this.#timer = null;
		}
		this.#unsubAx?.();
		this.#unsubAx = null;
	}

	async #tick(): Promise<void> {
		if (this.#polling) {
			this.#rerun = true;
			return;
		}
		this.#polling = true;
		try {
			const next = mergeOptimistic(await readTeamsState());
			if (!statesEqual(this.#state, next)) {
				this.#emit(next);
			} else {
				this.#state = next;
			}
		} catch (err) {
			streamDeck.logger.error("Teams state poll failed", err);
		} finally {
			this.#polling = false;
			if (this.#rerun) {
				this.#rerun = false;
				void this.#tick();
			}
		}
	}

	#emit(next: TeamsLiveState): void {
		this.#state = next;
		for (const listener of this.#listeners) {
			try {
				listener(next);
			} catch (err) {
				streamDeck.logger.error("State listener failed", err);
			}
		}
	}
}

function statesEqual(a: TeamsLiveState, b: TeamsLiveState): boolean {
	return (
		a.running === b.running &&
		a.inMeeting === b.inMeeting &&
		a.incomingCall === b.incomingCall &&
		a.muted === b.muted &&
		a.cameraOn === b.cameraOn &&
		a.handRaised === b.handRaised &&
		a.permissionDenied === b.permissionDenied &&
		a.error === b.error
	);
}

export const teamsPoller = new TeamsStatePoller();
