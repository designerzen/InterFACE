import { loadEnsembleInstrumentPresets } from "../people/person.ensemble-presets.js"
import { getGeneralMIDIInstrumentData } from "../audio/general-midi-instruments.data.js"

const PANEL_SELECTOR = ".ensemble-preset-panel"
const TOGGLE_SELECTOR = ".ensemble-preset-toggle"
const CONTROLS_SELECTOR = ".ensemble-preset-controls"
const PRESET_INPUT_CLASS = "ensemble-preset-input"
const ACTIVE_CLASS = "expanded"
const DRAGGING_CLASS = "dragging"

const PRESET_ICONS = Object.freeze({
	"four-choirs":"🎶",
	"all-strings":"🎻",
	"synth-pop":"🎹",
	"brass-band":"🎺",
	"dream-pads":"☁️",
	"orchestra":"🎼",
	"rock-band":"🎸",
	"ambient":"🌫️",
	"samba":"🪘",
	"techno":"⚙️",
	"jungle":"🌴",
	"sound-fx":"🔊",
	"hip-hop":"🎤",
	"reggae":"🌞",
	"jazz-club":"🎷",
	"chiptune":"👾",
	"k-pop":"✨",
	"outer-space":"🚀",
	"spooky":"👻",
	"disco":"🪩",
	"cyberpunk":"🌃",
	"medieval":"🏰",
	"underwater":"🌊",
	"cartoon-chase":"💨"
})

const escapeAttribute = (value="") => String(value)
	.replaceAll("&", "&amp;")
	.replaceAll("\"", "&quot;")
	.replaceAll("<", "&lt;")
	.replaceAll(">", "&gt;")

const getPresetInstruments = (preset, quantityOfPeople=1) => {
	const voicing = preset.voicings?.[quantityOfPeople]
	if (voicing)
	{
		return voicing
	}
	const availableCounts = Object.keys(preset.voicings ?? {})
		.map(count => Number.parseInt(count, 10))
		.filter(Number.isFinite)
		.sort((a,b) => a - b)
	const nearestCount = availableCounts.find(count => count >= quantityOfPeople) ?? availableCounts.at(-1)
	return preset.voicings?.[nearestCount] ?? preset.instruments ?? []
}

const getPresetInstrument = (preset, index, quantityOfPeople) => {
	const instruments = getPresetInstruments(preset, quantityOfPeople)
	return instruments[index % instruments.length]
}

const createPresetLineup = (preset, quantityOfPeople) => getPresetInstruments(preset, quantityOfPeople)
	.map(instrument => instrument.replaceAll("_", " "))
	.join(" / ")

const createPresetSettings = preset => {
	const {tempo, harmony, percussion} = preset
	const scale = harmony?.scale?.replace(/_SCALE$/, "").replaceAll("_", " ").toLowerCase()
	return [
		Number.isFinite(tempo?.bpm) ? `${tempo.bpm} BPM` : null,
		tempo?.feel ?? (Number.isFinite(tempo?.swing) ? `${Math.round(tempo.swing * 100)}% swing` : null),
		harmony?.mode === "free-range" ? "Free range" : [harmony?.key, scale].filter(Boolean).join(" "),
		percussion?.enabled && percussion.meter ? percussion.meter.join("/") : null,
	].filter(Boolean).join(" · ")
}

const createPresetHTML = (preset, index, quantityOfPeople) => `
	<li class="ensemble-preset">
		<label for="ensemble-preset-${escapeAttribute(preset.id)}" title="${escapeAttribute(preset.description ?? preset.title)}">
			<span class="ensemble-preset-icon" aria-hidden="true">${escapeAttribute(preset.icon ?? PRESET_ICONS[preset.style] ?? PRESET_ICONS[preset.id] ?? "🎵")}</span>
			<strong>${escapeAttribute(preset.title)}</strong>
			<small class="ensemble-preset-settings">${escapeAttribute(createPresetSettings(preset))}</small>
			<small>${escapeAttribute(createPresetLineup(preset, quantityOfPeople))}</small>
			<input
				class="${PRESET_INPUT_CLASS}"
				id="ensemble-preset-${escapeAttribute(preset.id)}"
				name="ensemble-preset"
				type="radio"
				value="${index}"
			/>
		</label>
	</li>`

const setPanelState = (panel, open) => {
	panel.classList.toggle(ACTIVE_CLASS, open)
	panel.setAttribute("style", open ? "--y:999;" : "--y:0;")
	panel.querySelector(TOGGLE_SELECTOR)?.setAttribute("aria-expanded", String(open))
	document.documentElement.classList.toggle("ensemble-preset-panel-showing", open)
}

// Ensembles made for the active celebration (Christmas, Easter...) come first
export const featureCelebrationPresets = (presets, celebration="") => celebration ?
	[
		...presets.filter(preset => preset.celebration === celebration),
		...presets.filter(preset => preset.celebration !== celebration)
	] :
	presets

const resolvePresetForPerson = async (person, requestedPreset) => {
	const activeInstrument = person.activeInstrument
	if (!activeInstrument)
	{
		return requestedPreset
	}

	const availablePresets = await activeInstrument.getPresets()
	if (!Array.isArray(availablePresets) || !availablePresets.length)
	{
		return requestedPreset
	}

	if (availablePresets.includes(requestedPreset))
	{
		return requestedPreset
	}

	const normalisePreset = value => String(value).toLowerCase().replace(/-mp3$/, "").replace(/[^a-z0-9]/g, "")
	const instrument = getGeneralMIDIInstrumentData(requestedPreset)
	const aliases = new Set([requestedPreset,instrument?.name,instrument?.title,instrument?.location].filter(Boolean).map(normalisePreset))
	const readableIndex = availablePresets.findIndex(preset => {
		return aliases.has(normalisePreset(preset))
	})

	return readableIndex > -1 ? availablePresets[readableIndex] : requestedPreset
}

const applyEnsemblePreset = async (people, preset) => {
	const playablePeople = people.filter(person => person?.activeInstrument)
	const results = playablePeople.map(async (person, index) => {
		const requestedPreset = getPresetInstrument(preset, index, playablePeople.length)
		const resolvedPreset = await resolvePresetForPerson(person, requestedPreset)
		return person.loadPreset(resolvedPreset)
	})

	const settled = await Promise.allSettled(results)
	const failures = settled.filter(result => result.status === "rejected")
	if (failures.length) throw new AggregateError(failures.map(result => result.reason), `Could not load all instruments for ${preset.title}`)
	return preset
}

const populateEnsemblePresetPanel = (controls, presets, quantityOfPeople=1) => {
	controls.innerHTML = `
		<h4>Ensemble</h4>
		<legend>Band presets for ${quantityOfPeople} ${quantityOfPeople === 1 ? "person" : "people"}</legend>
		<ul>${presets.map((preset, index) => createPresetHTML(preset, index, quantityOfPeople)).join("")}</ul>
	`
}

const addVerticalDrawerInteractivity = (panel, controls) => {
	const toggle = panel.querySelector(TOGGLE_SELECTOR)
	let isOpen = panel.classList.contains(ACTIVE_CLASS)
	let bypass = false

	const getDragY = (event) => {
		const point = event.changedTouches?.[0] ?? event.touches?.[0] ?? event
		return Math.max(0, point.clientY)
	}

	const setOpen = (open) => {
		isOpen = open
		setPanelState(panel, isOpen)
	}

	const onDragMove = (event) => {
		if (event.preventDefault)
		{
			event.preventDefault()
		}

		if (bypass)
		{
			return
		}

		const y = getDragY(event)
		panel.setAttribute("style", `--y:${y};`)
		panel.classList.toggle(ACTIVE_CLASS, false)
		panel.classList.toggle(DRAGGING_CLASS, true)
	}

	const onDragEnd = (event) => {
		if (bypass)
		{
			return
		}

		if (event.preventDefault)
		{
			event.preventDefault()
		}

		document.removeEventListener("mousemove", onDragMove)
		document.removeEventListener("mouseup", onDragEnd)
		document.removeEventListener("touchmove", onDragMove)
		document.removeEventListener("touchend", onDragEnd)
		document.removeEventListener("touchcancel", onDragEnd)
		panel.classList.toggle(DRAGGING_CLASS, false)

		const y = getDragY(event)
		const panelHeight = controls.clientHeight || panel.clientHeight || 25
		setOpen(y >= panelHeight * 0.35)
	}

	panel.addEventListener("mousedown", event => {
		if (!event.target.closest(TOGGLE_SELECTOR) && !event.target.closest(PANEL_SELECTOR))
		{
			return
		}

		if (event.target.closest("label, input, summary"))
		{
			return
		}

		if (event.preventDefault)
		{
			event.preventDefault()
		}

		panel.classList.toggle(DRAGGING_CLASS, true)
		document.addEventListener("mousemove", onDragMove)
		document.addEventListener("mouseup", onDragEnd)
	})

	panel.addEventListener("touchstart", event => {
		if (!event.target.closest(TOGGLE_SELECTOR) && !event.target.closest(PANEL_SELECTOR))
		{
			return
		}

		if (event.target.closest("label, input, summary"))
		{
			return
		}

		if (event.preventDefault)
		{
			event.preventDefault()
		}

		panel.classList.toggle(DRAGGING_CLASS, true)
		document.addEventListener("touchmove", onDragMove, {passive:false})
		document.addEventListener("touchend", onDragEnd)
		document.addEventListener("touchcancel", onDragEnd)
	}, {passive:false})

	const onToggleComplete = event => {
		isOpen = panel.classList.contains(ACTIVE_CLASS)

		if (event.preventDefault)
		{
			event.preventDefault()
		}

		setOpen(!isOpen)
		document.removeEventListener("mouseleave", onToggleComplete)
		document.removeEventListener("mouseup", onToggleComplete)
		document.removeEventListener("touchend", onToggleComplete)
		document.removeEventListener("touchcancel", onToggleComplete)
		panel.classList.toggle(DRAGGING_CLASS, false)
		bypass = false
	}

	toggle.addEventListener("mousedown", event => {
		if (event.preventDefault)
		{
			event.preventDefault()
			event.stopPropagation()
		}

		bypass = true
		document.addEventListener("mouseleave", onToggleComplete)
		document.addEventListener("mouseup", onToggleComplete)
	})

	toggle.addEventListener("click", event => {
		if (event.detail !== 0) return
		setOpen(!isOpen)
	})

	toggle.addEventListener("touchstart", event => {
		if (event.preventDefault)
		{
			event.preventDefault()
			event.stopPropagation()
		}

		bypass = true
		document.addEventListener("touchend", onToggleComplete)
		document.addEventListener("touchcancel", onToggleComplete)
	}, {passive:false})

	panel.addEventListener("dblclick", event => {
		if (event.preventDefault)
		{
			event.preventDefault()
		}
		setOpen(!isOpen)
	})
}

export const setupEnsemblePresetPanel = async (people, optionsOrOnApplied) => {
	const options = typeof optionsOrOnApplied === "function" ?
		{ onApplied:optionsOrOnApplied } :
		(optionsOrOnApplied ?? {})
	const panel = document.querySelector(PANEL_SELECTOR)
	if (!panel)
	{
		return null
	}

	const controls = panel.querySelector(CONTROLS_SELECTOR)
	if (!controls)
	{
		throw Error("The ensemble preset panel is missing the required menu element")
	}

	const presets = featureCelebrationPresets(await loadEnsembleInstrumentPresets(options.url), options.celebration)
	populateEnsemblePresetPanel(controls, presets, people.length)
	addVerticalDrawerInteractivity(panel, controls)

	// Serialize instrument changes so a slow earlier load cannot overwrite the
	// latest choice. Superseded pending choices need not load at all.
	let pending = Promise.resolve()
	let selection = 0
	const selectPreset = (preset, context={}) => {
		const revision = ++selection
		const apply = async () => {
			if (revision !== selection) return null
			controls.setAttribute("aria-busy", "true")
			try {
				await options.applyOptions?.(preset, context)
				await applyEnsemblePreset(people, preset)
				if (revision === selection) {
					options.onSelected?.(preset)
					options.onApplied?.(preset)
					for (const input of controls.querySelectorAll(`input.${PRESET_INPUT_CLASS}`)) {
						input.checked = presets[Number(input.value)] === preset
					}
				}
				return preset
			} finally { controls.removeAttribute("aria-busy") }
		}
		const result = pending.then(apply)
		pending = result.catch(() => {})
		return result
	}

	controls.addEventListener("change", event => {
		if (!event.target.matches(`input.${PRESET_INPUT_CLASS}`))
		{
			return
		}

		const preset = presets[Number.parseInt(event.target.value, 10)]
		if (!preset)
		{
			return
		}

		selectPreset(preset).catch(error => {
			console.error("Failed to apply ensemble preset", error)
		})
		setPanelState(panel, false)
	})

	panel.hidden = false
	setPanelState(panel, false)

	return {
		panel,
		presets,
		// restore:true reloads a saved ensemble without overriding saved settings
		applyPresetById:(id, context) => {
			const preset = presets.find(item => item.id === id)
			if (!preset)
			{
				return Promise.resolve(null)
			}
			return selectPreset(preset, context)
		}
	}
}
