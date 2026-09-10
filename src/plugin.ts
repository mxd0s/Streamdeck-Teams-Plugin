import streamDeck from "@elgato/streamdeck";

import { CallAction } from "./actions/call";
import { CameraAction } from "./actions/camera";
import { MuteAction } from "./actions/mute";
import { RaiseHandAction } from "./actions/raise-hand";
import { axWatcher } from "./teams/ax-watcher";

streamDeck.logger.setLevel("info");

streamDeck.actions.registerAction(new MuteAction());
streamDeck.actions.registerAction(new CameraAction());
streamDeck.actions.registerAction(new RaiseHandAction());
streamDeck.actions.registerAction(new CallAction());

axWatcher.start();
for (const sig of ["SIGINT", "SIGTERM", "exit"] as const) {
	process.on(sig, () => axWatcher.stop());
}

streamDeck.connect();
