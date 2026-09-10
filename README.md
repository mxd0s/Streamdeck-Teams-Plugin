# Teams Live

Unofficial [Elgato Stream Deck](https://www.elgato.com/stream-deck) plugin for **macOS** that controls the new Microsoft Teams client. Keys show live mute, camera, raised-hand, and in-call status — Microsoft’s third-party Teams API is not used (it was retired).

![Mute key](com.teamslive.plugin.sdPlugin/imgs/actions/mute/key.png) ![Camera key](com.teamslive.plugin.sdPlugin/imgs/actions/camera/key.png) ![Raise-hand key](com.teamslive.plugin.sdPlugin/imgs/actions/raise-hand/key.png) ![Hang-up key](com.teamslive.plugin.sdPlugin/imgs/actions/call/key-off.png)

This project is not affiliated with Microsoft or Corsair / Elgato.

## What the keys do

Icons only; there is no title under the glyph. Sage = on, rose + slash = off, stone = idle (Teams not in a meeting).

| Action | Idle / in a meeting | Press |
| --- | --- | --- |
| Mute | Mic on or muted | Toggles the Teams microphone button |
| Camera | Camera on or off | Toggles the Teams camera button |
| Raise hand | Hand down or up | Raises or lowers your hand |
| Call | Neutral, ringing, or in a call | Accepts a ringing call, or hangs up |

Works while Teams is in the background. The plugin presses the real toolbar buttons through the macOS Accessibility API. Keyboard shortcuts (⌘⇧M, ⌘⇧O, ⌘⇧K, ⌘⇧S, ⌘⇧H) are only a fallback when the toolbar is not visible.

## Requirements

- macOS 12+
- [Stream Deck software](https://www.elgato.com/downloads) 6.9+
- New Microsoft Teams (`Microsoft Teams.app`, process `MSTeams`)
- [Xcode Command Line Tools](https://developer.apple.com/xcode/) (`xcode-select --install`) to build from source

## Install from source

```bash
npm install
npm run pack
```

From a clone of this repository: double-click `com.teamslive.plugin.streamDeckPlugin`, then add the **Teams Live** actions to your Stream Deck.

### macOS permissions

1. **System Settings → Privacy & Security → Accessibility**: enable **Elgato Stream Deck**.
2. If macOS asks whether Stream Deck may control **System Events**, allow it (shortcut fallback).
3. Quit Stream Deck fully (**Cmd+Q**) and reopen it.

`scripts/grant-macos-permissions.command` opens the relevant settings panes.

Without Accessibility access the keys flash an alert instead of toggling Teams.

## Develop

```bash
npm install
npm run build      # Swift helper + plugin bundle
npm run link       # symlink into the Stream Deck Plugins folder
npm run watch      # rebuild and restart the plugin on change
npm run icons      # regenerate PNG keys from scripts/gen-icons.mjs
npm run validate   # Elgato manifest / layout checks
```

Plugin UUID: `com.teamslive.plugin`. Category in Stream Deck: **Teams Live**.

Debug dumps from the Accessibility helper are written under `com.teamslive.plugin.sdPlugin/logs/` (gitignored).

## How status is read

`bin/teams-ax` is a small Swift helper the plugin keeps running. It watches the meeting toolbar of the new Teams client (WebView) through Accessibility — including German and English button labels such as *Mikrofon stummschalten* / *Unmute*, *Kamera ausschalten* / *Turn camera on*, *Heben* / *Lower*, *Verlassen* / *Leave* — and pushes changes to the plugin in well under a second.

If no meeting toolbar is visible, the keys switch to the idle look. The plugin does not guess from running processes.

If Microsoft renames toolbar buttons, update `src/teams/labels.ts` (labels) or `classify()` in `src/teams/teams-ax.swift` (DOM ids such as `microphone-button`, `video-button`, `raisehands-button`, `hangup-button`). Incoming calls are detected from window titles; accepting uses the ⌘⇧S shortcut.

## License

[MIT](LICENSE)
