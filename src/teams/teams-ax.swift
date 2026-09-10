// teams-ax — long-running Accessibility helper for Microsoft Teams (new Teams, WebView2).
//
// Usage:
//   teams-ax --watch          emit one JSON line per tick with meeting control state
//   teams-ax --once           single scan, JSON line, exit
//   stdin commands (watch):   press <mute|camera|hand|leave|accept>, rescan, quit
//
// Why a daemon: Chromium only builds its accessibility tree after an AX client
// shows up and keeps asking. Short-lived scans see an empty AXWebArea.

import AppKit
import ApplicationServices
import Foundation

setvbuf(stdout, nil, _IOLBF, 0)

let args = CommandLine.arguments
let watchMode = args.contains("--watch")
let teamsBundleIds: Set<String> = ["com.microsoft.teams2", "com.microsoft.teams"]
let webViewBinary = "Microsoft Teams WebView"

// MARK: - AX helpers

func copyAttr(_ el: AXUIElement, _ name: String) -> AnyObject? {
	var value: AnyObject?
	let err = AXUIElementCopyAttributeValue(el, name as CFString, &value)
	return err == .success ? value : nil
}

func attrString(_ el: AXUIElement, _ name: String) -> String {
	guard let v = copyAttr(el, name) else { return "" }
	if let s = v as? String { return s.replacingOccurrences(of: "\n", with: " ") }
	if let n = v as? NSNumber { return n.stringValue }
	if let b = v as? Bool { return b ? "1" : "0" }
	return ""
}

func attrBool(_ el: AXUIElement, _ name: String) -> Bool? {
	guard let v = copyAttr(el, name) else { return nil }
	if let b = v as? Bool { return b }
	if let n = v as? NSNumber { return n.boolValue }
	return nil
}

func children(_ el: AXUIElement, max: Int) -> [AXUIElement] {
	var arr: CFArray?
	let err = AXUIElementCopyAttributeValues(el, kAXChildrenAttribute as CFString, 0, max, &arr)
	guard err == .success, let list = arr as? [AXUIElement] else { return [] }
	return list
}

func roleOf(_ el: AXUIElement) -> String? {
	var value: AnyObject?
	let err = AXUIElementCopyAttributeValue(el, kAXRoleAttribute as CFString, &value)
	if err != .success { return nil }
	return value as? String ?? ""
}

func nowMs() -> Double {
	Date().timeIntervalSince1970 * 1000
}

// MARK: - Classification

enum Kind: String {
	case mute, camera, hand, leave, accept
}

let interactiveRoles: Set<String> = [
	"AXButton", "AXCheckBox", "AXToggle", "AXMenuButton", "AXPopUpButton", "AXRadioButton", "AXSwitch"
]

struct Control {
	let kind: Kind
	let element: AXUIElement
	var title: String
	var desc: String
	var help: String
	var value: String
	var role: String
	var roleDesc: String
	var dom: String
	var classes: String
	var selected: String
	var extra: String
	var enabled: Bool

	/// Prefer real toolbar widgets (DOM id) over incidental chat buttons.
	var score: Int {
		var s = 0
		if !dom.isEmpty { s += 8 }
		if dom.contains("microphone") || dom.contains("video-button") || dom.contains("raisehand")
			|| dom.contains("hangup") { s += 8 }
		if !desc.isEmpty { s += 2 }
		if !value.isEmpty || !selected.isEmpty { s += 1 }
		return s
	}

	func json() -> [String: Any] {
		[
			"kind": kind.rawValue,
			"title": title,
			"desc": desc,
			"help": help,
			"value": value,
			"selected": selected,
			"role": role,
			"roleDesc": roleDesc,
			"dom": dom,
			"classes": classes,
			"extra": extra,
			"enabled": enabled
		]
	}
}

func classify(dom: String, label: String) -> Kind? {
	let d = dom.lowercased()
	let l = label.lowercased()
	if l.contains("option") || l.contains("weitere") || l.contains("more ") || d.contains("split") {
		// dropdown chevrons next to the real button
		if !d.hasSuffix("-button") { return nil }
	}
	if d.contains("microphone") || d.contains("mute") { return .mute }
	if d.contains("video-button") || d.contains("camera") { return .camera }
	if d.contains("raise-hand") || d.contains("raisehand") { return .hand }
	if d.contains("hangup") || d.contains("hang-up") || d.contains("leave") { return .leave }
	if d.contains("accept") || d.contains("answer") { return .accept }

	if l.range(of: #"\b(mikro|mikrofon|stumm|mute|unmute|microphone|mic)\b"#, options: .regularExpression) != nil {
		if l.contains("kamera") || l.contains("camera") { return nil }
		return .mute
	}
	if l.range(of: #"\b(kamera|camera|video)\b"#, options: .regularExpression) != nil {
		if l.contains("hintergrund") || l.contains("background") || l.contains("effekt") { return nil }
		return .camera
	}
	if l.contains("hand heben") || l.contains("hand senken") || l.contains("raise hand") || l.contains("lower hand")
		|| l.contains("raise your hand") || l.contains("lower your hand") {
		return .hand
	}
	if l.range(of: #"\b(verlassen|auflegen|leave|hang up|hangup|end call|anruf beenden)\b"#, options: .regularExpression) != nil {
		return .leave
	}
	if l.range(of: #"\b(annehmen|accept)\b"#, options: .regularExpression) != nil {
		if l.contains("ablehnen") || l.contains("decline") { return nil }
		return .accept
	}
	return nil
}

func readControl(_ el: AXUIElement, kind: Kind?) -> Control? {
	guard let role = roleOf(el) else { return nil }
	let title = attrString(el, kAXTitleAttribute as String)
	let desc = attrString(el, kAXDescriptionAttribute as String)
	let help = attrString(el, kAXHelpAttribute as String)
	let value = attrString(el, kAXValueAttribute as String)
	let selected = attrString(el, kAXSelectedAttribute as String)
	let roleDesc = attrString(el, kAXRoleDescriptionAttribute as String)
	let dom = attrString(el, "AXDOMIdentifier")
	let classes = attrString(el, "AXDOMClassList")
	var extraBits: [String] = []
	for key in ["AXPressed", "AXARIAPressed", "AXChecked", "AXARIAChecked", "AXValueDescription", "AXIdentifier"] {
		let v = attrString(el, key)
		if !v.isEmpty { extraBits.append("\(key)=\(v)") }
	}
	let extra = extraBits.joined(separator: " ")
	let label = "\(title) \(desc) \(help) \(roleDesc) \(classes) \(extra)"
	let k = kind ?? classify(dom: dom, label: label)
	guard let kind = k else { return nil }
	return Control(
		kind: kind, element: el, title: title, desc: desc, help: help, value: value, role: role,
		roleDesc: roleDesc, dom: dom, classes: classes, selected: selected, extra: extra,
		enabled: attrBool(el, kAXEnabledAttribute as String) ?? true
	)
}

func isChatLike(_ title: String) -> Bool {
	let t = title.lowercased()
	if t.contains("besprechung") || t.contains("meeting") || t.contains("kompakt") { return false }
	return t.hasPrefix("chat |") || t.contains("kalender") || t.contains("calendar")
}

// MARK: - Scanner

final class Scanner {
	var teamsPid: pid_t = 0
	var webPids: [pid_t] = []
	var apps: [pid_t: AXUIElement] = [:]
	var cache: [Kind: Control] = [:]
	var lastFullScan: Double = 0
	var lastWindowKey = ""
	var emptyWebAreaTicks = 0
	var trusted = AXIsProcessTrusted()

	func refreshProcesses() -> Bool {
		let running = NSWorkspace.shared.runningApplications
		let teams = running.first { app in
			guard let id = app.bundleIdentifier else { return false }
			return teamsBundleIds.contains(id) && !app.isTerminated
		}
		guard let teams else {
			teamsPid = 0
			apps.removeAll()
			cache.removeAll()
			return false
		}
		if teams.processIdentifier != teamsPid {
			teamsPid = teams.processIdentifier
			apps.removeAll()
			cache.removeAll()
		}
		let web = running
			.filter { ($0.executableURL?.lastPathComponent ?? "") == webViewBinary }
			.map { $0.processIdentifier }
		if web != webPids {
			webPids = web
		}
		for pid in [teamsPid] + webPids where apps[pid] == nil {
			let app = AXUIElementCreateApplication(pid)
			AXUIElementSetMessagingTimeout(app, 0.35)
			// Chromium only refreshes aria-label / toggle state when a screen reader is "on".
			AXUIElementSetAttributeValue(app, "AXManualAccessibility" as CFString, kCFBooleanTrue)
			AXUIElementSetAttributeValue(app, "AXEnhancedUserInterface" as CFString, kCFBooleanTrue)
			apps[pid] = app
		}
		return true
	}

	func windows() -> [(AXUIElement, String)] {
		var out: [(AXUIElement, String)] = []
		var seen = Set<String>()
		func add(from app: AXUIElement) {
			var list: [AXUIElement] = []
			if let v = copyAttr(app, kAXWindowsAttribute as String) as? [AXUIElement] {
				list = v
			}
			if list.isEmpty {
				list = children(app, max: 24).filter { (roleOf($0) ?? "") == "AXWindow" }
			}
			for w in list {
				let title = attrString(w, kAXTitleAttribute as String)
				let key = "\(title)#\(out.count)"
				if seen.insert(key).inserted {
					out.append((w, title))
				}
			}
		}
		if let app = apps[teamsPid] { add(from: app) }
		for pid in webPids {
			if let app = apps[pid] { add(from: app) }
		}
		out.sort { a, b in
			let ac = isChatLike(a.1)
			let bc = isChatLike(b.1)
			if ac != bc { return !ac && bc }
			return a.1 < b.1
		}
		return out
	}

	/// Bounded breadth-first search over all Teams windows.
	func fullScan(roots: [AXUIElement], nodeBudget: Int, msBudget: Double) -> (found: [Kind: Control], nodes: Int, sample: [String], webAreaKids: Int) {
		var found: [Kind: Control] = [:]
		var queue: [(AXUIElement, Int)] = roots.map { ($0, 0) }
		var index = 0
		var nodes = 0
		var sample: [String] = []
		var webAreaKids = -1
		var interactive = 0
		var maxDepth = 0
		let start = nowMs()

		while index < queue.count, nodes < nodeBudget, nowMs() - start < msBudget {
			let (el, depth) = queue[index]
			index += 1
			nodes += 1
			maxDepth = max(maxDepth, depth)
			guard let role = roleOf(el) else { continue }

			if interactiveRoles.contains(role) {
				interactive += 1
				if let c = readControl(el, kind: nil) {
					if let prev = found[c.kind] {
						if c.score > prev.score { found[c.kind] = c }
					} else {
						found[c.kind] = c
					}
				} else if sample.count < 40 {
					let d = attrString(el, kAXDescriptionAttribute as String)
					let t = attrString(el, kAXTitleAttribute as String)
					let dom = attrString(el, "AXDOMIdentifier")
					sample.append("btn@\(depth) \(role) '\(t.prefix(30))' '\(d.prefix(40))' #\(dom.prefix(30))")
				}
				// Keep walking: chat chrome must not starve the meeting toolbar.
				continue
			}
			if role == "AXStaticText" || role == "AXImage" || role == "AXMenuBar" || role == "AXScrollBar"
				|| role == "AXHeading" || role == "AXLink" {
				continue
			}
			if depth > 80 { continue }

			let kids = children(el, max: 200)
			if role == "AXWebArea" {
				webAreaKids = max(webAreaKids, kids.count)
			}
			for kid in kids {
				queue.append((kid, depth + 1))
			}
		}
		sample.insert("nodes=\(nodes) interactive=\(interactive) maxDepth=\(maxDepth) queued=\(queue.count) ms=\(Int(nowMs() - start))", at: 0)
		return (found, nodes, sample, webAreaKids)
	}

	func refreshCache() -> Bool {
		var ok = true
		for (kind, old) in cache {
			if let fresh = readControl(old.element, kind: kind) {
				cache[kind] = fresh
			} else {
				cache.removeValue(forKey: kind)
				ok = false
			}
		}
		return ok
	}

	func tick(force: Bool) -> [String: Any] {
		trusted = AXIsProcessTrusted()
		var out: [String: Any] = ["type": "state", "t": Int(nowMs()), "trusted": trusted]
		guard refreshProcesses() else {
			out["running"] = false
			return out
		}
		out["running"] = true
		out["pid"] = Int(teamsPid)
		guard trusted else { return out }

		let started = nowMs()
		let wins = windows()
		out["windows"] = wins.map { $0.1 }

		let cacheHealthy = refreshCache()
		let windowKey = wins.map { $0.1 }.joined(separator: "\u{1}") + "#\(wins.count)"
		let windowsChanged = windowKey != lastWindowKey
		lastWindowKey = windowKey
		let sinceFull = nowMs() - lastFullScan
		let cacheComplete = cache[.mute] != nil && cache[.camera] != nil
		// In a call: rescan often so aria-label / pressed state tracks Teams, not a stale node.
		let needFull = force || !cacheHealthy || windowsChanged
			|| (!cacheComplete && sinceFull > 1500)
			|| (cacheComplete && sinceFull > 900)
		var scanInfo: [String: Any] = ["full": needFull]
		if needFull {
			let roots = wins.map { $0.0 }
			let result = fullScan(roots: roots, nodeBudget: 6000, msBudget: 900)
			lastFullScan = nowMs()
			if result.found[.mute] != nil || result.found[.leave] != nil || result.found[.camera] != nil {
				cache = result.found
			} else if !result.found.isEmpty {
				for (k, c) in result.found { cache[k] = c }
			} else if windowsChanged {
				cache.removeAll()
			}
			scanInfo["nodes"] = result.nodes
			scanInfo["webAreaKids"] = result.webAreaKids
			if result.found.count < 2 {
				scanInfo["sample"] = result.sample
			}
			if result.webAreaKids == 0 {
				emptyWebAreaTicks += 1
			} else if result.webAreaKids > 0 {
				emptyWebAreaTicks = 0
			}
		}
		scanInfo["ms"] = Int(nowMs() - started)
		out["scan"] = scanInfo
		out["buttons"] = cache.values.sorted { $0.kind.rawValue < $1.kind.rawValue }.map { $0.json() }
		return out
	}

	func press(_ kind: Kind) -> [String: Any] {
		var out: [String: Any] = ["type": "press", "kind": kind.rawValue]
		if cache[kind] == nil {
			_ = tick(force: true)
		}
		guard let c = cache[kind] else {
			out["ok"] = false
			out["detail"] = "not-found"
			return out
		}
		let err = AXUIElementPerformAction(c.element, kAXPressAction as CFString)
		out["ok"] = err == .success
		out["detail"] = "ax:\(err.rawValue)"
		return out
	}
}

// MARK: - Output

func emit(_ obj: [String: Any]) {
	guard let data = try? JSONSerialization.data(withJSONObject: obj, options: [.sortedKeys]),
	      let s = String(data: data, encoding: .utf8)
	else { return }
	print(s)
}

// MARK: - Main

let scanner = Scanner()

if !watchMode {
	emit(scanner.tick(force: true))
	exit(0)
}

let commandLock = NSLock()
var pendingCommands: [String] = []

let reader = Thread {
	while let line = readLine(strippingNewline: true) {
		commandLock.lock()
		pendingCommands.append(line)
		commandLock.unlock()
	}
	// stdin closed: parent is gone
	exit(0)
}
reader.start()

var lastEmitted = ""
var lastEmitAt: Double = 0
var lastStateHadCall = false

while true {
	commandLock.lock()
	let cmds = pendingCommands
	pendingCommands.removeAll()
	commandLock.unlock()

	var forceScan = false
	for cmd in cmds {
		let parts = cmd.split(separator: " ").map(String.init)
		guard let verb = parts.first else { continue }
		switch verb {
		case "press":
			if parts.count > 1, let kind = Kind(rawValue: parts[1]) {
				emit(scanner.press(kind))
				// Teams flips aria-label shortly after; re-read quickly.
				usleep(120_000)
				forceScan = true
			} else {
				emit(["type": "press", "ok": false, "detail": "bad-kind"])
			}
		case "rescan":
			forceScan = true
		case "quit":
			exit(0)
		default:
			emit(["type": "error", "detail": "unknown command \(verb)"])
		}
	}

	let state = scanner.tick(force: forceScan)
	var comparable = state
	comparable["t"] = nil
	comparable["scan"] = nil
	let key = (try? JSONSerialization.data(withJSONObject: comparable, options: [.sortedKeys]))
		.flatMap { String(data: $0, encoding: .utf8) } ?? ""
	let now = nowMs()
	if key != lastEmitted || now - lastEmitAt > 2500 {
		emit(state)
		lastEmitted = key
		lastEmitAt = now
	}

	let running = (state["running"] as? Bool) ?? false
	let buttons = (state["buttons"] as? [[String: Any]]) ?? []
	lastStateHadCall = !buttons.isEmpty
	let interval: UInt32 = !running ? 2_000_000 : (lastStateHadCall ? 350_000 : 900_000)
	usleep(interval)
}
