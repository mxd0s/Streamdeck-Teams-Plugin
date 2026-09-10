import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export type CallMedia = {
	inCall: boolean;
	cameraLikelyOn: boolean;
};

async function pgrepLf(pattern: string): Promise<string> {
	try {
		const { stdout } = await execFileAsync("pgrep", ["-lf", pattern], { timeout: 600 });
		return stdout;
	} catch {
		return "";
	}
}

/**
 * New Teams starts SlimCore (ModuleHost) for an active call/meeting.
 * VideoCaptureService is started when the camera pipeline is up.
 */
export async function detectCallMedia(): Promise<CallMedia> {
	const [moduleHost, webHelpers] = await Promise.all([
		pgrepLf("Microsoft Teams ModuleHost"),
		pgrepLf("Microsoft Teams WebView Helper")
	]);
	return {
		inCall: /SlimCore/.test(moduleHost),
		cameraLikelyOn: /video_capture\.mojom\.VideoCaptureService/.test(webHelpers)
	};
}
