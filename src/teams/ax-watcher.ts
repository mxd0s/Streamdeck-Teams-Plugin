import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

import streamDeck from "@elgato/streamdeck";

import type { ControlKind } from "./labels";

export type AxButton = {
	kind: ControlKind;
	title: string;
	desc: string;
	help: string;
	value: string;
	selected?: string;
	role: string;
	roleDesc?: string;
	dom: string;
	classes?: string;
	extra?: string;
	enabled: boolean;
};

export type AxSnapshot = {
	at: number;
	running: boolean;
	trusted: boolean;
	pid?: number;
	windows: string[];
	buttons: AxButton[];
	scan?: Record<string, unknown>;
};

type PressResult = { ok: boolean; detail?: string };

function binPath(): string {
	const pluginDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
	return path.join(pluginDir, "bin", "teams-ax");
}

/**
 * Keeps `teams-ax --watch` alive and exposes its latest snapshot.
 * Snapshots arrive event-driven (sub-second) instead of on a slow poll.
 */
class AxWatcher {
	#child: ChildProcessWithoutNullStreams | null = null;
	#latest: AxSnapshot | null = null;
	#listeners = new Set<(s: AxSnapshot) => void>();
	#pendingPress: ((r: PressResult) => void)[] = [];
	#restartDelay = 1000;
	#stopped = false;

	get latest(): AxSnapshot | null {
		return this.#latest;
	}

	get available(): boolean {
		return existsSync(binPath());
	}

	/** Fresh enough to trust over process heuristics. */
	get fresh(): AxSnapshot | null {
		if (!this.#latest) return null;
		return Date.now() - this.#latest.at < 5000 ? this.#latest : null;
	}

	start(): void {
		this.#stopped = false;
		if (this.#child) return;
		if (!this.available) {
			streamDeck.logger.warn("teams-ax binary missing; AX status disabled");
			return;
		}
		const child = spawn(binPath(), ["--watch"], { stdio: ["pipe", "pipe", "pipe"] });
		this.#child = child;
		streamDeck.logger.info(`teams-ax started pid=${child.pid}`);

		const rl = createInterface({ input: child.stdout });
		rl.on("line", (line) => this.#onLine(line));
		child.stderr.on("data", (d: Buffer) => {
			streamDeck.logger.warn(`teams-ax stderr: ${d.toString("utf8").slice(0, 300)}`);
		});
		child.on("exit", (code, signal) => {
			streamDeck.logger.warn(`teams-ax exited code=${code} signal=${signal}`);
			this.#child = null;
			for (const resolve of this.#pendingPress.splice(0)) {
				resolve({ ok: false, detail: "helper-exited" });
			}
			if (!this.#stopped) {
				setTimeout(() => this.start(), this.#restartDelay);
				this.#restartDelay = Math.min(this.#restartDelay * 2, 15000);
			}
		});
		child.on("error", (err) => {
			streamDeck.logger.error("teams-ax spawn failed", err);
		});
	}

	stop(): void {
		this.#stopped = true;
		this.#child?.stdin.write("quit\n");
		this.#child?.kill();
		this.#child = null;
	}

	subscribe(listener: (s: AxSnapshot) => void): () => void {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	}

	/** AXPress the cached Teams button. Resolves false when the helper cannot see it. */
	press(kind: ControlKind, timeoutMs = 1500): Promise<PressResult> {
		const child = this.#child;
		if (!child) {
			return Promise.resolve({ ok: false, detail: "helper-down" });
		}
		return new Promise((resolve) => {
			let done = false;
			const finish = (r: PressResult) => {
				if (done) return;
				done = true;
				resolve(r);
			};
			this.#pendingPress.push(finish);
			setTimeout(() => {
				const i = this.#pendingPress.indexOf(finish);
				if (i >= 0) this.#pendingPress.splice(i, 1);
				finish({ ok: false, detail: "press-timeout" });
			}, timeoutMs);
			child.stdin.write(`press ${kind}\n`);
		});
	}

	rescan(): void {
		this.#child?.stdin.write("rescan\n");
	}

	#onLine(line: string): void {
		let msg: Record<string, unknown>;
		try {
			msg = JSON.parse(line) as Record<string, unknown>;
		} catch {
			streamDeck.logger.warn(`teams-ax bad line: ${line.slice(0, 200)}`);
			return;
		}
		this.#restartDelay = 1000;
		switch (msg.type) {
			case "state": {
				const snap: AxSnapshot = {
					at: Date.now(),
					running: Boolean(msg.running),
					trusted: msg.trusted !== false,
					pid: typeof msg.pid === "number" ? msg.pid : undefined,
					windows: Array.isArray(msg.windows) ? (msg.windows as string[]) : [],
					buttons: Array.isArray(msg.buttons) ? (msg.buttons as AxButton[]) : [],
					scan: (msg.scan as Record<string, unknown> | undefined) ?? undefined
				};
				this.#latest = snap;
				for (const l of this.#listeners) {
					try {
						l(snap);
					} catch (err) {
						streamDeck.logger.error("AX listener failed", err);
					}
				}
				break;
			}
			case "press": {
				const resolve = this.#pendingPress.shift();
				resolve?.({ ok: Boolean(msg.ok), detail: String(msg.detail ?? "") });
				break;
			}
			default:
				streamDeck.logger.warn(`teams-ax: ${line.slice(0, 200)}`);
		}
	}
}

export const axWatcher = new AxWatcher();
