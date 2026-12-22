import { OPERATIONAL_SHORTCUTS } from '../hardware/keyboard/keyboard-shortcuts.js'
import { openSettingsScreen } from './ui.settings.js'
import { registerAppHotkey } from '../hardware/keyboard/app-hotkeys.js'

const CONTROL_ACTIONS = [
	["Beats", "button-percussion", ["percussion", "drums", "backing track"]],
	["Quantise", "button-quantise", ["timing", "rhythm"]],
	["Mouth repeats", "button-mouth-repeat-rate", ["repeat", "retrigger", "speed", "mouth"]],
	["Metronome", "button-metronome", ["click", "tempo"]],
	["MTV mode", "button-disco", ["disco", "visuals", "psychedelic"]],
	["V.U. display", "button-spectrogram", ["spectrogram", "visualiser"]],
	["Mute", "button-mute", ["sound", "volume", "audio"]],
	["Fullscreen", "button-fullscreen", ["screen", "display"]],
	["Performance HUD", "button-stats", ["fps", "stats", "profiler", "performance", "diagnostics"]],
]

const normalise = value => value.toLocaleLowerCase().replace(/[^a-z0-9]+/g, " ").trim()

const matchesQuery = (command, query) => {
	const words = normalise(query).split(" ").filter(Boolean)
	const searchable = normalise([command.label, command.description, ...(command.keywords || [])].join(" "))
	return words.every(word => searchable.includes(word))
}

const setControlState = (document, id, checked) => {
	const control = document.getElementById(id)
	if (!control || control.disabled || control.checked === checked) return false
	control.click()
	return true
}

const closeSettingsDialog = document => {
	document.getElementById("settings-dialog")?.settingsScreen?.close()
}

const isControlsListOpen = document => {
	const panel = document.getElementById("control-panel")
	return Boolean(panel?.controlsList?.isOpen || panel?.classList.contains("controls-list-open"))
}

const focusElement = (document, id) => {
	const control = document.getElementById(id)
	if (!control) return false
	const focus = () => {
		control.scrollIntoView?.({ block: "center", behavior: "auto" })
		control.focus({ preventScroll: true })
	}
	document.defaultView?.requestAnimationFrame ? document.defaultView.requestAnimationFrame(focus) : focus()
	return true
}

const focusControl = (document, id, hash, openSettings = false) => {
	closeSettingsDialog(document)
	if (openSettings) setControlState(document, "button-settings", true)
	if (hash && document.defaultView) document.defaultView.location.hash = hash
	return focusElement(document, id)
}

const openFolderControl = (document, id, folderId) => {
	closeSettingsDialog(document)
	const panel = document.getElementById("control-panel")
	if (isControlsListOpen(document) && panel?.controlsList?.openFolder?.(folderId)) {
		return focusElement(document, id)
	}
	const content = document.getElementById(folderId)
	const folder = content?.closest(".folder-menu")
	if (folder) {
		if (folder.closest("#settings")) setControlState(document, "button-settings", true)
		for (const other of panel?.querySelectorAll(".folder-menu.open") ?? []) {
			if (other !== folder) {
				other.classList.remove("open")
				other.querySelector(".folder-link")?.setAttribute("aria-expanded", "false")
			}
		}
		for (const name of [...folder.classList]) {
			if (name.endsWith("-dismissed")) folder.classList.remove(name)
		}
		folder.classList.add("open")
		folder.querySelector(".folder-link")?.setAttribute("aria-expanded", "true")
	}
	return focusControl(document, id, folderId)
}

const createCommands = document => {
	const commands = [
		{ group: "Go to", label: "Open Help", description: "Show instructions and troubleshooting", keywords: ["support"], run: () => document.getElementById("help")?.showModal() },
		{ group: "Go to", label: "Open Settings", description: "Every setting on one full screen, arranged in tabs", keywords: ["preferences", "configure", "all settings"], run: () => openSettingsScreen(undefined, document) },
		{ group: "Go to", label: "View controls as a list", description: "Show every control in one grouped list", keywords: ["list", "all controls", "menu"], isDisabled: () => !document.getElementById("control-panel")?.controlsList || isControlsListOpen(document), run: () => {
			closeSettingsDialog(document)
			document.getElementById("control-panel")?.controlsList?.open()
			return true
		} },
		{ group: "Go to", label: "View controls as a grid", description: "Return to the compact control bar", keywords: ["grid", "compact", "bar"], isDisabled: () => !isControlsListOpen(document), run: () => {
			closeSettingsDialog(document)
			document.getElementById("control-panel")?.controlsList?.close()
			return true
		} },
		{ group: "Go to", label: "Open Options", description: "Show the quick options panel", keywords: ["controls", "panel"], run: () => {
			closeSettingsDialog(document)
			if (isControlsListOpen(document)) document.getElementById("control-panel")?.controlsList?.close()
			return focusControl(document, "select-camera", "settings", true)
		} },
		{ group: "Go to", label: "Open Beats and Drumkit", description: "Choose percussion and its sound", keywords: ["percussion", "drums", "backing track"], run: () => {
			closeSettingsDialog(document)
			if (isControlsListOpen(document)) {
				document.getElementById("control-panel")?.controlsList?.closeFolder?.(false)
				setControlState(document, "button-percussion", true)
				return focusElement(document, "select-percussion-preset")
			}
			setControlState(document, "button-settings", false)
			setControlState(document, "button-percussion", true)
			return focusControl(document, "select-percussion-preset", "percussion-settings")
		} },
		{ group: "Go to", label: "Open Volume controls", description: "Adjust volume or mute audio", keywords: ["sound", "audio"], run: () => openFolderControl(document, "mixer-master-volume", "folder-volume") },
		{ group: "Go to", label: "Open Tempo controls", description: "Adjust BPM, swing, or tap tempo", keywords: ["timing", "rhythm"], run: () => openFolderControl(document, "tempo-input-text", "folder-tempo") },
		{ group: "Go to", label: "Open Engine settings", description: "Choose the voice engine and its effects", keywords: ["sound", "reverb", "synth"], run: () => openFolderControl(document, "select-voice-engine", "folder-engine") },
		{ group: "Go to", label: "Open Mouth dynamics", description: "Shape how mouth opening sets loudness", keywords: ["volume", "curve", "quiet", "lips", "gate"], run: () => openFolderControl(document, "select-mouth-dynamics", "folder-mouth") },
		{ group: "Go to", label: "Open Head movement", description: "Set head lean and nod ranges and the neutral height", keywords: ["tracking", "octave", "angle", "tilt", "face"], run: () => openFolderControl(document, "head-note-range", "folder-head") },
		// Recording controls are temporarily hidden until the panel is ready.
		// { group: "Go to", label: "Open Recording controls", description: "Record audio or video", keywords: ["save", "capture"], run: () => openFolderControl(document, "button-record-audio", "folder-record") },
		{ group: "Go to", label: "Open MIDI controls", description: "Connect or configure MIDI", keywords: ["device", "instrument"], run: () => openFolderControl(document, "toggle-midi", "folder-midi") },
		{ group: "Go to", label: "Open Player instruments", description: "Choose instruments for each player", keywords: ["people", "sounds"], run: () => {
			closeSettingsDialog(document)
			if (isControlsListOpen(document)) document.getElementById("control-panel")?.controlsList?.close()
			return focusControl(document, "face-buttons", "control-panel")
		} },
	]

	for (const [label, id, keywords] of CONTROL_ACTIONS) {
		for (const [verb, checked] of [["Turn on", true], ["Turn off", false]]) {
			commands.push({
				group: "Actions",
				controlId: id,
				label: `${verb} ${label}`,
				description: `${checked ? "Enable" : "Disable"} ${label.toLocaleLowerCase()}`,
				keywords,
				isDisabled: () => {
					const control = document.getElementById(id)
					return !control || control.disabled || control.checked === checked
				},
				run: () => setControlState(document, id, checked),
			})
		}
	}

	return commands
}

export const setupCommandPalette = (document = globalThis.document) => {
	const dialog = document?.getElementById("command-palette")
	const launcher = document?.getElementById("button-command-palette")
	const input = document?.getElementById("command-palette-search")
	const results = document?.getElementById("command-palette-results")
	const empty = dialog?.querySelector(".command-palette-empty")
	if (!dialog || !launcher || !input || !results || dialog.dataset.ready) return null

	dialog.dataset.ready = "true"
	launcher.setAttribute("aria-keyshortcuts", "Control+k Meta+k")
	const shortcutLabel = launcher.querySelector("kbd")
	if (shortcutLabel && /mac|iphone|ipad/i.test(globalThis.navigator?.platform || "")) shortcutLabel.textContent = "⌘ K"
	const commands = createCommands(document)
	let visibleCommands = []
	let activeIndex = 0

	const selectActive = index => {
		if (!visibleCommands.length) {
			input.removeAttribute("aria-activedescendant")
			return
		}
		activeIndex = (index + visibleCommands.length) % visibleCommands.length
		results.querySelectorAll('[role="option"]').forEach((option, optionIndex) => {
			const selected = optionIndex === activeIndex
			option.setAttribute("aria-selected", String(selected))
			if (selected) {
				input.setAttribute("aria-activedescendant", option.id)
				option.scrollIntoView?.({ block: "nearest" })
			}
		})
	}

	let executedCommand = false
	let lastFocus = null

	const runCommand = command => {
		if (!command || command.isDisabled?.()) return
		executedCommand = true
		dialog.close()
		command.run()
	}

	const render = () => {
		visibleCommands = commands.filter(command => matchesQuery(command, input.value))
		results.replaceChildren()
		let currentGroup = ""
		visibleCommands.forEach((command, index) => {
			if (command.group !== currentGroup) {
				currentGroup = command.group
				const heading = document.createElement("div")
				heading.className = "command-palette-group"
				heading.textContent = currentGroup
				heading.setAttribute("role", "presentation")
				results.append(heading)
			}
			const option = document.createElement("button")
			option.type = "button"
			option.tabIndex = -1
			option.id = `command-palette-option-${index}`
			option.className = "command-palette-option"
			option.setAttribute("role", "option")
			option.setAttribute("aria-selected", "false")
			const disabled = command.isDisabled?.() || false
			option.setAttribute("aria-disabled", String(disabled))
			const label = document.createElement("span")
			label.textContent = command.label
			const description = document.createElement("small")
			description.textContent = command.description
			option.append(label, description)
			const shortcut = OPERATIONAL_SHORTCUTS.find(item => item.controlId === command.controlId)
			if (shortcut) {
				const hint = document.createElement('kbd')
				hint.textContent = `${shortcut.display} · F1 mode (toggle)`
				option.append(hint)
			}
			// pointermove fires continuously; only react when the highlighted option changes.
			option.addEventListener("pointermove", () => { if (index !== activeIndex) selectActive(index) })
			option.addEventListener("click", () => runCommand(command))
			results.append(option)
		})
		empty.hidden = visibleCommands.length > 0
		selectActive(0)
	}

	const open = () => {
		if (dialog.open) return
		lastFocus = document.activeElement
		input.value = ""
		render()
		dialog.removeAttribute("inert")
		dialog.showModal()
		input.focus()
	}

	launcher.addEventListener("click", open)
	const disposeHotkey = registerAppHotkey('Mod+K', () => {
		dialog.open ? dialog.close() : open()
	}, { document, owner: dialog })
	input.addEventListener("input", render)
	input.addEventListener("keydown", event => {
		if (event.isComposing || event.keyCode === 229) return
		if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			event.preventDefault()
			selectActive(activeIndex + (event.key === "ArrowDown" ? 1 : -1))
		} else if (event.key === "Enter") {
			event.preventDefault()
			runCommand(visibleCommands[activeIndex])
		}
	})
	dialog.addEventListener("close", () => {
		input.value = ""
		if (executedCommand) {
			executedCommand = false
			return
		}
		if (!launcher.hidden && !launcher.closest("[hidden], [inert]")) launcher.focus()
		else if (lastFocus?.isConnected && typeof lastFocus.focus === "function") lastFocus.focus()
	})

	return { open, render, commands, disposeHotkey }
}
