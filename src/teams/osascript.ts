import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import streamDeck from "@elgato/streamdeck";

import { formatExecError } from "./permissions";

const execFileAsync = promisify(execFile);

class OsascriptQueue {
	#chain: Promise<void> = Promise.resolve();

	enqueue<T>(run: () => Promise<T>): Promise<T> {
		const result = this.#chain.then(run, run);
		this.#chain = result.then(
			() => undefined,
			() => undefined
		);
		return result;
	}
}

/** Keypresses must not wait behind the status poller. */
const controlQueue = new OsascriptQueue();
const scanQueue = new OsascriptQueue();

export type OsascriptResult = {
	ok: boolean;
	stdout: string;
	stderr: string;
	code: number | null;
};

async function execScript(script: string, timeoutMs: number): Promise<OsascriptResult> {
	const file = path.join(tmpdir(), `teams-live-${randomBytes(8).toString("hex")}.applescript`);
	await writeFile(file, script, "utf8");
	try {
		const { stdout, stderr } = await execFileAsync("osascript", [file], {
			timeout: timeoutMs,
			maxBuffer: 1024 * 1024
		});
		return { ok: true, stdout: stdout.trim(), stderr: (stderr || "").trim(), code: 0 };
	} catch (err: unknown) {
		const e = err as {
			code?: number | string;
			killed?: boolean;
			signal?: string;
			stdout?: string | Buffer;
			stderr?: string | Buffer;
		};
		const stdout = typeof e.stdout === "string" ? e.stdout : e.stdout?.toString("utf8") || "";
		const stderr = typeof e.stderr === "string" ? e.stderr : e.stderr?.toString("utf8") || "";
		const timeout = Boolean(e.killed) || e.signal === "SIGTERM" || e.code === "ETIMEDOUT";
		const detail = timeout
			? `timeout ${timeoutMs}ms killed=${e.killed} signal=${e.signal ?? ""} code=${String(e.code ?? "")}`
			: formatExecError(err);
		streamDeck.logger.warn(`osascript failed: ${detail.slice(0, 220)}`);
		return {
			ok: false,
			stdout: stdout.trim(),
			stderr: (stderr.trim() || detail).slice(0, 800),
			code: typeof e.code === "number" ? e.code : null
		};
	} finally {
		await unlink(file).catch(() => undefined);
	}
}

export async function runJxa(script: string, timeoutMs = 10000): Promise<OsascriptResult> {
	return scanQueue.enqueue(async () => {
		try {
			const { stdout, stderr } = await execFileAsync("osascript", ["-l", "JavaScript", "-e", script], {
				timeout: timeoutMs,
				maxBuffer: 1024 * 1024
			});
			return { ok: true, stdout: stdout.trim(), stderr: (stderr || "").trim(), code: 0 };
		} catch (err: unknown) {
			const e = err as {
				code?: number;
				stdout?: string | Buffer;
				stderr?: string | Buffer;
			};
			const stdout = typeof e.stdout === "string" ? e.stdout : e.stdout?.toString("utf8") || "";
			const stderr = typeof e.stderr === "string" ? e.stderr : e.stderr?.toString("utf8") || "";
			const detail = formatExecError(err);
			streamDeck.logger.warn(`osascript failed: ${detail.slice(0, 200)}`);
			return {
				ok: false,
				stdout: stdout.trim(),
				stderr: stderr.trim() || detail,
				code: typeof e.code === "number" ? e.code : null
			};
		}
	});
}

export async function runAppleScript(script: string, timeoutMs = 10000): Promise<OsascriptResult> {
	return scanQueue.enqueue(() => execScript(script, timeoutMs));
}

export async function runControlAppleScript(script: string, timeoutMs = 5000): Promise<OsascriptResult> {
	return controlQueue.enqueue(() => execScript(script, timeoutMs));
}

/** Tiny hotkey scripts: no temp file, not blocked by the status scanner. */
export async function runControlLines(lines: string[], timeoutMs = 2000): Promise<OsascriptResult> {
	return controlQueue.enqueue(async () => {
		try {
			const args = lines.flatMap((line) => ["-e", line]);
			const { stdout, stderr } = await execFileAsync("osascript", args, {
				timeout: timeoutMs,
				maxBuffer: 64 * 1024
			});
			return { ok: true, stdout: stdout.trim(), stderr: (stderr || "").trim(), code: 0 };
		} catch (err: unknown) {
			const e = err as {
				code?: number;
				stdout?: string | Buffer;
				stderr?: string | Buffer;
			};
			const stdout = typeof e.stdout === "string" ? e.stdout : e.stdout?.toString("utf8") || "";
			const stderr = typeof e.stderr === "string" ? e.stderr : e.stderr?.toString("utf8") || "";
			const detail = formatExecError(err);
			streamDeck.logger.warn(`osascript failed: ${detail.slice(0, 220)}`);
			return {
				ok: false,
				stdout: stdout.trim(),
				stderr: stderr.trim() || detail,
				code: typeof e.code === "number" ? e.code : null
			};
		}
	});
}

let lastProcessName: string | null = null;
let lastPid: number | null = null;

export function getCachedTeamsProcessName(): string | null {
	return lastProcessName;
}

export function setCachedTeamsProcessName(name: string | null): void {
	lastProcessName = name;
}

export function getCachedTeamsPid(): number | null {
	return lastPid;
}

export function setCachedTeamsPid(pid: number | null): void {
	lastPid = pid;
}
