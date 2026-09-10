import { execFile } from "node:child_process";
import { promisify } from "node:util";

import streamDeck from "@elgato/streamdeck";

const execFileAsync = promisify(execFile);

export type PermissionStatus = {
	ok: boolean;
	automationDenied: boolean;
	detail?: string;
};

export type TeamsProcessInfo = {
	pid: number;
	/** Best-effort display name for System Events */
	name: string;
	path: string;
};

let lastStatus: PermissionStatus | null = null;
let openedSettingsOnce = false;
let lastProbeAt = 0;
const PROBE_TTL_MS = 10000;

const AUTOMATION_URL =
	"x-apple.systempreferences:com.apple.preference.security?Privacy_Automation";
const ACCESSIBILITY_URL =
	"x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility";

export function getCachedPermissionStatus(): PermissionStatus | null {
	return lastStatus;
}

export function isPermissionErrorMessage(msg: string): boolean {
	return /1743|apple[- ]?events|keine berechtigung|not allowed to send|nicht erlaubt/i.test(msg);
}

export async function checkSystemEventsAccess(): Promise<PermissionStatus> {
	const now = Date.now();
	if (lastStatus && now - lastProbeAt < PROBE_TTL_MS) {
		return lastStatus;
	}

	const { runJxa } = await import("./osascript");
	const script = `
try {
  const se = Application('System Events');
  const n = se.applicationProcesses().length;
  console.log('ok:' + n);
} catch (e) {
  console.log('err:' + e);
}
`;
	const result = await runJxa(script, 5000);
	lastProbeAt = Date.now();
	const combined = `${result.stdout}\n${result.stderr}`.trim();

	if (result.stdout.startsWith("ok:") || /^ok:\d+/m.test(combined)) {
		lastStatus = { ok: true, automationDenied: false, detail: result.stdout || combined };
		return lastStatus;
	}

	const automationDenied = isPermissionErrorMessage(combined);
	lastStatus = { ok: false, automationDenied, detail: combined.slice(0, 400) };
	if (automationDenied) {
		streamDeck.logger.warn(`System Events permission denied: ${lastStatus.detail}`);
	}
	return lastStatus;
}

export function formatExecError(err: unknown): string {
	if (!err || typeof err !== "object") {
		return String(err);
	}
	const e = err as { message?: string; stderr?: string | Buffer; stdout?: string | Buffer };
	const parts = [e.message, bufferToString(e.stderr), bufferToString(e.stdout)].filter(Boolean);
	return parts.join("\n");
}

function bufferToString(v?: string | Buffer): string {
	if (!v) {
		return "";
	}
	return typeof v === "string" ? v : v.toString("utf8");
}

export async function openMacPrivacySettings(): Promise<void> {
	if (openedSettingsOnce) {
		return;
	}
	openedSettingsOnce = true;
	await openUrl(AUTOMATION_URL);
	setTimeout(() => {
		void openUrl(ACCESSIBILITY_URL);
	}, 800);
}

async function openUrl(url: string): Promise<void> {
	try {
		await streamDeck.system.openUrl(url);
	} catch {
		try {
			await execFileAsync("open", [url]);
		} catch {
			/* ignore */
		}
	}
}

export function resetSettingsPromptGate(): void {
	openedSettingsOnce = false;
}

export function clearPermissionCache(): void {
	lastStatus = null;
	lastProbeAt = 0;
}

/**
 * Find the real Teams GUI process via PID/path (not System Events names).
 */
function parseTeamsPgrepLines(stdout: string): TeamsProcessInfo[] {
	const found: TeamsProcessInfo[] = [];
	const lines = stdout.split("\n").map((l) => l.trim()).filter(Boolean);
	for (const line of lines) {
		if (/AudioDevice|driver|Updater|respawn|crashpad|notificationcenter|WebView Helper|ModuleHost|SlimCore/i.test(line)) {
			continue;
		}
		const main = line.match(
			/^(\d+)\s+(\/Applications\/Microsoft Teams(?: \(work or school\))?\.app\/Contents\/MacOS\/\S+)/
		);
		if (main) {
			const path = main[2];
			found.push({
				pid: Number(main[1]),
				name: path.endsWith("/MSTeams") ? "MSTeams" : "Microsoft Teams",
				path
			});
			continue;
		}
		const web = line.match(
			/^(\d+)\s+(\/Applications\/Microsoft Teams(?: \(work or school\))?\.app\/Contents\/Helpers\/Microsoft Teams WebView\.app\/Contents\/MacOS\/Microsoft Teams WebView)\b/
		);
		if (web) {
			found.push({
				pid: Number(web[1]),
				name: "Microsoft Teams WebView",
				path: web[2]
			});
		}
	}
	return found;
}

export async function listTeamsGuiProcesses(): Promise<TeamsProcessInfo[]> {
	try {
		const { stdout } = await execFileAsync("pgrep", ["-lf", "Microsoft Teams|MSTeams"], {
			timeout: 2500
		});
		return parseTeamsPgrepLines(stdout);
	} catch {
		return [];
	}
}

/** Prefer main MSTeams binary; fall back to WebView host. */
export async function findTeamsGuiProcess(): Promise<TeamsProcessInfo | null> {
	const all = await listTeamsGuiProcesses();
	return all.find((p) => p.name === "MSTeams" || p.name === "Microsoft Teams") ?? all[0] ?? null;
}

/** Fast running check — no `-lf` dump of every WebView helper. */
export async function teamsMainPid(): Promise<number | null> {
	try {
		const { stdout } = await execFileAsync("pgrep", ["-x", "MSTeams"], { timeout: 400 });
		const pid = Number(stdout.trim().split(/\s+/)[0]);
		return Number.isFinite(pid) && pid > 0 ? pid : null;
	} catch {
		return null;
	}
}

export async function teamsMainRunningFast(): Promise<boolean> {
	return (await teamsMainPid()) != null;
}

export async function teamsProcessAlive(): Promise<boolean> {
	return (await findTeamsGuiProcess()) !== null;
}

export async function listTeamsLikeProcesses(): Promise<string[]> {
	try {
		const { stdout } = await execFileAsync("pgrep", ["-lf", "Teams|MSTeams"], { timeout: 2000 });
		return stdout
			.split("\n")
			.map((l) => l.trim())
			.filter((l) => l && !/AudioDevice|driver/i.test(l))
			.slice(0, 12);
	} catch {
		return [];
	}
}
