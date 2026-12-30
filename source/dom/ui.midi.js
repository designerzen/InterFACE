import { setupTabs } from './tabs.js'
import {
	cancelCMPSRMIDILearn,
	CMPSR_ACTIVITY_EVENT,
	CMPSR_BUTTON_ACTIONS,
	getCMPSRMIDILearn,
	getCMPSRSettings,
	getMIDIPortDisplayName,
	isDigitCMPSRPort,
	onCMPSRMIDILearnChanged,
	onCMPSRSettingsChanged,
	resetCMPSRSettings,
	setCMPSRSettings,
	startCMPSRMIDILearn,
} from '../hardware/digit/cmpsr.js'
import { dispatchMIDIActivity, MIDI_ACTIVITY_EVENT, sendGuardedMIDIOutput } from '../audio/midi/midi-echo-guard.js'
import { getPersonMIDIOutputs, getPersonMIDIChannel, getMIDIPortTransport } from '../audio/midi/midi-routing.js'
import { stopMIDIEyebrowsForPerson } from '../audio/midi/person-eyebrow-expression.js'
import { describeMIDIDeviceIntegration, getMIDIDeviceIntegration, INTEGRATION_MODES, INTEGRATION_MONITOR, INTEGRATION_NOTES, isMIDIDeviceConfigured, onMIDIDeviceIntegrationChanged, setMIDIDeviceIntegration } from '../audio/midi/midi-device-integration.js'
import {
	CLOCK_RECEIVE_AUTO,
	CLOCK_RECEIVE_OFF,
	getMIDIClockStatus,
	getMIDIOutputSettings,
	getMIDISyncSettings,
	midiSyncPortKey,
	onMIDIClockStatusChanged,
	onMIDISyncSettingsChanged,
	releaseExternalMIDIClock,
	setMIDIOutputSettings,
	setMIDISyncSettings,
} from '../audio/midi/midi-clock-sync.js'
import { showMIDIDeviceGuide } from './ui.midi-device-guide.js'
import { findMIDIDeviceProfile, getMIDIDeviceCatalogue, getMIDIDeviceProfileChoice, setMIDIDeviceProfileChoice, groupMIDIPortsByDevice, loadMIDIDeviceCatalogue, onMIDIDeviceCatalogueLoaded, midiDeviceAssetURL, describeMIDIControlMessage, PROFILE_AUTOMATIC, PROFILE_NONE } from '../audio/midi/midi-device-profiles.js'

const state = { people: [], outputs: [], inputs: [], statusAPI: null, clock: null, overrides: null }
const monitoredInputs = new Map()
const activityTimers = new Map()
let connectedStatusIds = new Set()
const escapeSelector = value => typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(value) : String(value ?? '').replace(/["\\]/g, '\\$&')
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[character])
const personLabel = (person, index) => person?.displayName || person?.name || `Person ${(person?.playerNumber ?? index) + 1}`
const channelLabel = channel => channel === 'all' ? 'All channels (1–16)' : `Channel ${channel}`
const portProfile = (port, direction) => findMIDIDeviceProfile(port, direction.toLowerCase()).profile
const portLabel = (port, direction, index) => portProfile(port, direction)?.name ?? getMIDIPortDisplayName(port, `MIDI ${direction} ${index + 1}`)
const connectionLabel = port => `${port.state ?? 'Connected'} · ${getMIDIPortTransport(port)}${port.connection ? ` · ${port.connection}` : ''}`
const routeOutputs = (person, outputs, index) => getPersonMIDIOutputs(person, outputs, person.playerNumber ?? index)
const routeChannel = (person, outputs, people, index) => getPersonMIDIChannel(person, outputs, people, person.playerNumber ?? index)
const optionsHTML = (choices, selected) => choices.map(([value, label]) => `<option value="${escapeHTML(value)}"${String(value) === String(selected) ? ' selected' : ''}>${escapeHTML(label)}</option>`).join('')

const presetOptions = (preset, person, index, outputs, sharedDevice) => {
	const channel = String(((person.playerNumber ?? index) % 16) + 1)
	if (preset === 'shared') return { midiDevice:sharedDevice ?? String(outputs[0]?.id ?? outputs[0]?.name), midiPort:channel }
	if (preset === 'dedicated') return { midiDevice:String(outputs[index]?.id ?? outputs[index]?.name), midiPort:'all' }
	if (preset === 'broadcast') return { midiDevice:'all', midiPort:channel }
	return { midiDevice:'auto', midiPort:'auto' }
}

const createRoutingPresets = (people, outputs) => {
	const firstSelection = people[0]?.options?.midiDevice
	const sharedDevice = outputs.find(port => String(port.id ?? port.name) === String(firstSelection)) ?? outputs[0]
	const sharedId = String(sharedDevice?.id ?? sharedDevice?.name ?? '')
	const presets = [
		['auto', 'Automatic', 'Match people to connected outputs automatically.'],
		['shared', 'Share one device', 'One output. A separate channel per person.'],
		['dedicated', 'A device each', 'One output per person. All 16 channels.'],
		['broadcast', 'Send to every device', 'Every output. A separate channel per person.'],
	]
	let active = 'Custom routing'
	const buttons = presets.map(([id, title, description]) => {
		const disabled = !people.length || !outputs.length || (id === 'dedicated' && outputs.length < people.length)
		const selected = !disabled && people.every((person, index) => Object.entries(presetOptions(id, person, index, outputs, sharedId)).every(([key, value]) => String(person.options?.[key] ?? 'auto') === value))
		if (selected) active = title
		return `<button type="button" class="midi-preset" data-midi-preset="${id}" aria-pressed="${selected}"${disabled ? ' disabled' : ''}><strong>${title}</strong><span>${description}</span>${id === 'dedicated' && disabled ? '<small>Connect at least one output per person.</small>' : ''}</button>`
	}).join('')
	return `<section class="midi-presets" aria-labelledby="midi-presets-title"><h3 id="midi-presets-title">Quick setup</h3><p>Apply a setup to everyone, then fine-tune if needed.</p><div class="midi-preset-grid">${buttons}</div>${outputs.length && active === 'Share one device' ? `<label class="midi-device-channel midi-shared-target">Shared output<select data-midi-shared-device>${optionsHTML(outputs.map((port, i) => [port.id ?? port.name, portLabel(port, 'Output', i)]), sharedId)}</select></label>` : ''}<p class="midi-preset-status" role="status">Current setup: ${people.length && outputs.length ? active : 'Waiting for people and MIDI outputs'}</p></section>`
}

// The device chosen as the clock, which can be unplugged at the moment
const getChosenClock = () => {
	const { clockReceive, clockReceiveName } = getMIDISyncSettings()
	if (clockReceive === CLOCK_RECEIVE_AUTO || clockReceive === CLOCK_RECEIVE_OFF) return null
	const index = state.inputs.findIndex(port => midiSyncPortKey(port) === clockReceive)
	return {
		key: clockReceive,
		isConnected: index >= 0,
		name: index >= 0 ? portLabel(state.inputs[index], 'Input', index) : clockReceiveName ?? clockReceive.slice(clockReceive.indexOf(':') + 1),
	}
}

const describeClockStatus = () => {
	const { externalActive, leaderName, bpm } = getMIDIClockStatus()
	const tempo = externalActive ? bpm : (Number.isFinite(state.clock?.BPM) ? Math.round(state.clock.BPM * 10) / 10 : null)
	const chosen = getChosenClock()
	const waiting = chosen ? (chosen.isConnected ? ` · waiting for ${chosen.name}` : ` · ${chosen.name} is not connected`)
		: getMIDISyncSettings().clockReceive === CLOCK_RECEIVE_AUTO && state.inputs.length ? ' · follows external clock automatically' : ''
	return {
		externalActive,
		source: externalActive ? `Synced to ${leaderName}` : `Internal clock${waiting}`,
		tempo: tempo ? ` · ${tempo} BPM` : '',
	}
}

// In place, so that following a clock never disturbs whatever is in use. Only the
// source is announced: the tempo can change several times a second.
const updateClockStatus = monitor => {
	const status = monitor.querySelector('.midi-sync-status')
	if (!status) return
	const { externalActive, source, tempo } = describeClockStatus()
	const setText = (element, text) => { if (element.textContent !== text) element.textContent = text }
	status.dataset.external = String(externalActive)
	setText(status.querySelector('[data-midi-clock-source]'), source)
	setText(status.querySelector('[data-midi-clock-tempo]'), tempo)
	const release = monitor.querySelector('[data-midi-clock-release]')
	if (!externalActive && document.activeElement === release) monitor.querySelector('[data-midi-sync-clock-receive]')?.focus()
	release.hidden = !externalActive
}

const createClockSyncSection = (inputs, outputs) => {
	const sync = getMIDISyncSettings()
	const status = describeClockStatus()
	const chosen = getChosenClock()
	const clockChoices = [
		[CLOCK_RECEIVE_AUTO, 'Automatic (follow external clock)'],
		[CLOCK_RECEIVE_OFF, 'Internal clock only'],
		...inputs.map((port, i) => [midiSyncPortKey(port), `Follow ${portLabel(port, 'Input', i)}`]),
		...(chosen && !chosen.isConnected ? [[chosen.key, `Follow ${chosen.name} (not connected)`]] : []),
	]
	const hasOutputs = outputs.length > 0
	return `<section class="midi-sync-card" aria-labelledby="midi-sync-title">
		<div class="midi-sync-header">
			<h3 id="midi-sync-title">Clock &amp; transport sync</h3>
			<div class="midi-sync-status-row">
				<span class="midi-sync-status" data-external="${status.externalActive}"><span role="status" data-midi-clock-source>${escapeHTML(status.source)}</span><span data-midi-clock-tempo>${escapeHTML(status.tempo)}</span></span>
				<button type="button" class="midi-button midi-button-secondary" data-midi-clock-release${status.externalActive ? '' : ' hidden'}>Use internal clock</button>
			</div>
		</div>
		<div class="midi-fields-grid">
			<label class="midi-device-channel">Clock input
				<select data-midi-sync-clock-receive aria-label="MIDI clock input source">${optionsHTML(clockChoices, sync.clockReceive)}</select>
			</label>
			<div class="control-settings-toggle midi-toggle-row">
				<label for="midi-sync-transport-receive">Follow external Start / Stop</label>
				<input id="midi-sync-transport-receive" class="midi-switch" type="checkbox" role="switch" data-midi-sync-transport-receive${sync.transportReceive ? ' checked' : ''}>
			</div>
			<div class="control-settings-toggle midi-toggle-row">
				<label for="midi-sync-clock-send">Send MIDI Clock</label>
				<input id="midi-sync-clock-send" class="midi-switch" type="checkbox" role="switch" data-midi-sync-clock-send${sync.clockSend ? ' checked' : ''}${hasOutputs ? '' : ' disabled'}>
			</div>
			<div class="control-settings-toggle midi-toggle-row">
				<label for="midi-sync-transport-send">Send Start / Stop</label>
				<input id="midi-sync-transport-send" class="midi-switch" type="checkbox" role="switch" data-midi-sync-transport-send${sync.transportSend ? ' checked' : ''}${hasOutputs ? '' : ' disabled'}>
			</div>
		</div>
		${hasOutputs ? '<p class="midi-field-hint">PhotoSYNTH stops sending clock while it follows another device.</p>' : ''}
	</section>`
}

// These change what every device does. Some can only be switched on by a link, so
// without this the choices below would seem not to work.
const GLOBAL_OVERRIDES = [
	['midiSympathiser', 'MIDI Sympathiser is on', 'Notes from every device that plays also set the key.'],
	['midiInputPersonRootNote', 'Notes set the key', 'Notes from every device that plays also set the key.'],
	['midiRelay', 'Notes are passed on', 'Notes from every device that plays are also sent to all your MIDI outputs.'],
]

const createOverridesSection = () => {
	const active = GLOBAL_OVERRIDES.filter(([key]) => state.overrides?.isOn(key))
	if (!active.length) return ''
	return `<section class="midi-sync-card" aria-labelledby="midi-overrides-title"><h3 id="midi-overrides-title">Changing every device</h3>${active.map(([key, title, detail]) => `<div class="midi-sync-header"><p class="midi-help"><strong>${title}</strong><br>${detail}</p><button type="button" class="midi-button midi-button-secondary" data-midi-global-override="${key}" aria-label="Turn off: ${title}">Turn off</button></div>`).join('')}</section>`
}

const createConnectionDiagram = (people, outputs, inputs) => {
	const transportLabel = port => {
		const transport = getMIDIPortTransport(port)
		return String(transport).includes('not reported') ? 'System MIDI' : transport
	}
	const portIcon = (port, direction) => {
		const icon = portProfile(port, direction)?.assets?.icon
		return icon ? `<img class="midi-map-node-icon" src="${escapeHTML(midiDeviceAssetURL(icon))}" alt="" loading="lazy" decoding="async">` : '<span class="midi-map-node-icon midi-map-icon-device" aria-hidden="true"></span>'
	}
	const node = (title, detail, kind = '', icon = '', extra = '') => `<div class="midi-map-node ${kind}">${icon}<strong>${escapeHTML(title)}</strong>${detail ? `<small>${escapeHTML(detail)}</small>` : ''}${extra}</div>`
	const wire = label => `<div class="midi-map-wire"><span>${escapeHTML(label)}</span><i aria-hidden="true"></i></div>`
	const personIcon = '<span class="midi-map-node-icon midi-map-icon-person" aria-hidden="true"></span>'
	const appIcon = '<span class="midi-map-node-icon midi-map-icon-app" aria-hidden="true"></span>'
	const incoming = inputs.map((port, i) => {
		const integration = getMIDIDeviceIntegration(port)
		const label = portLabel(port, 'Input', i)
		const inlineMode = `<select class="midi-map-mode-select" data-midi-map-integration data-midi-port-id="${escapeHTML(port.id)}" data-midi-port-name="${escapeHTML(port.name)}" aria-label="How ${escapeHTML(label)} plays">${optionsHTML(INTEGRATION_MODES.map(([mode, title]) => [mode, title]), integration.mode)}</select>`
		return `<div class="midi-map-row midi-map-input">${node(label, transportLabel(port), '', portIcon(port, 'input'))}${wire(integration.channel === 'all' ? 'All channels' : channelLabel(integration.channel))}${node('PhotoSYNTH', describeMIDIDeviceIntegration(integration, people), '', appIcon, inlineMode)}</div>`
	}).join('')
	const outgoing = people.map((person, index) => {
		const targets = routeOutputs(person, outputs, index)
		const selection = person.options?.midiDevice ?? 'auto'
		const inactive = !targets.length
		return `<div class="midi-map-row${inactive ? ' is-unrouted' : ''}" data-midi-map-person="${index}" data-midi-route-slot="${index % 4}">${node(personLabel(person, index), '', 'midi-map-person', personIcon)}${wire(inactive ? 'No MIDI sent' : channelLabel(routeChannel(person, outputs, people, index)))}<div class="midi-map-targets">${targets.length ? targets.map(port => node(portLabel(port, 'Output', outputs.indexOf(port)), transportLabel(port), '', portIcon(port, 'output'))).join('') : node(selection === 'none' ? 'MIDI output off' : selection === 'auto' || selection === 'all' ? 'No output connected' : 'Selected device disconnected', 'Choose an output below')}</div></div>`
	}).join('')
	const unused = outputs.filter(port => !people.some((person, index) => routeOutputs(person, outputs, index).includes(port)))
	return `<figure class="midi-connection-map" aria-labelledby="midi-map-title"><figcaption id="midi-map-title">Your connections</figcaption><p>People → MIDI channels → output devices</p>${incoming}${outgoing || '<p>No people active yet.</p>'}${unused.length ? `<div class="midi-map-unused"><span>Connected, not assigned</span>${unused.map(port => node(portLabel(port, 'Output', outputs.indexOf(port)), transportLabel(port), '', portIcon(port, 'output'))).join('')}</div>` : ''}</figure>`
}

export const createMIDIStatusEntries = (people = [], outputs = [], inputs = []) => {
	const entries = inputs.map((port, index) => {
		const integration = getMIDIDeviceIntegration(port)
		return {
			id: `midi-input-${port.id ?? port.name ?? index}`,
			label: portLabel(port, 'Input', index),
			detail: `${isDigitCMPSRPort(port) ? 'Available · ' : ''}Input · ${describeMIDIDeviceIntegration(integration, people)}`,
			tooltipDetails: [
				{ label: 'Port', value: 'MIDI input' },
				{ label: 'Device', value: portProfile(port, 'input')?.name ?? (isDigitCMPSRPort(port) ? 'DIGIT CMPSR' : null) },
				{ label: 'Port name', value: port.name },
				{ label: 'Port ID', value: port.id },
				{ label: 'Manufacturer', value: port.manufacturer },
				{ label: 'Connection', value: `${portLabel(port, 'Input', index)} → PhotoSYNTH · ${connectionLabel(port)}` },
				{ label: 'Channels', value: channelLabel(integration.channel) },
				{ label: 'Plays', value: describeMIDIDeviceIntegration(integration, people) },
			],
		}
	})
	outputs.forEach((port, index) => {
		const label = portLabel(port, 'Output', index)
		const assigned = people.map((person, i) => ({ person, i })).filter(({person, i}) => routeOutputs(person, outputs, i).includes(port))
		const channels = [...new Set(assigned.map(({person, i}) => channelLabel(routeChannel(person, outputs, people, i))))]
		entries.push({
			id: `midi-output-${port.id ?? port.name ?? index}`, label,
			detail: `Output · ${channels.join(', ') || 'Unassigned'} · ${assigned.length} ${assigned.length === 1 ? 'person' : 'people'}`,
			tooltipDetails: [
				{ label: 'Port', value: 'MIDI output' },
				{ label: 'Device', value: portProfile(port, 'output')?.name },
				{ label: 'Port name', value: port.name },
				{ label: 'Port ID', value: port.id },
				{ label: 'Manufacturer', value: port.manufacturer },
				{ label: 'Connection', value: `PhotoSYNTH → ${label} · ${connectionLabel(port)}` },
				{ label: 'Channels', value: channels.length ? channels : 'Unassigned' },
				...assigned.map(({person, i}) => ({ label: personLabel(person, i), value: `${personLabel(person, i)} → ${label} · ${channelLabel(routeChannel(person, outputs, people, i))}` })),
			],
		})
	})
	return entries
}

const syncStatus = () => {
	const api = state.statusAPI
	if (!api?.setDeviceStatus || !api?.clearDeviceStatus) return
	const ids = new Set()
	createMIDIStatusEntries(state.people, state.outputs, state.inputs).forEach(entry => {
		ids.add(entry.id)
		api.setDeviceStatus(entry.id, { ...entry, type:'midi', connected:true, active:false })
	})
	connectedStatusIds.forEach(id => { if (!ids.has(id)) api.clearDeviceStatus(id) })
	connectedStatusIds = ids
}

const applyRouting = () => {
	state.people.forEach((person, index) => {
		const port = routeOutputs(person, state.outputs, index)[0] ?? null
		const channel = routeChannel(person, state.outputs, state.people, index)
		if (person.midi === port && person.midiChannel === channel) return
		person.stopAllNotes?.()
		if (port) person.setMIDI?.(port, channel)
		else {
			person.midi = null
			person.midiPlayer?.connectMIDI(null)
		}
	})
}

const MATCH_LABELS = {
	choice: 'Profile chosen by you',
	id: 'Recognised by its MIDI port ID',
	name: 'Recognised by its MIDI port name',
	pattern: 'Recognised by its MIDI port name pattern',
	slug: 'Recognised by its MIDI port name',
	none: 'Marked as not in the device list',
	unmatched: 'Not recognised · choose its profile below if it is listed',
}

const listHTML = (items, className) => items?.length ? `<ul class="${className}">${items.map(item => `<li>${escapeHTML(item)}</li>`).join('')}</ul>` : ''
const sectionHTML = (title, content) => content ? `<section><h5>${escapeHTML(title)}</h5>${content}</section>` : ''
const linkHTML = (url, title) => /^https?:/.test(url ?? '') ? `<a href="${escapeHTML(url)}" target="_blank" rel="noopener">${escapeHTML(title)}</a>` : ''

const profileOptionsHTML = selected => {
	const catalogue = getMIDIDeviceCatalogue()
	const manufacturers = new Map()
	catalogue?.devices.forEach(device => manufacturers.set(device.manufacturer, [...(manufacturers.get(device.manufacturer) ?? []), device]))
	const groups = [...manufacturers].sort(([a], [b]) => a.localeCompare(b)).map(([manufacturer, devices]) => `<optgroup label="${escapeHTML(manufacturer)}">${optionsHTML(devices.map(device => [device.id, device.name]), selected)}</optgroup>`).join('')
	return optionsHTML([[PROFILE_AUTOMATIC, 'Recognise automatically'], [PROFILE_NONE, 'Not in the list']], selected) + groups
}

const createProfileDetails = profile => {
	const connections = (profile.connections ?? []).map(({ label, connector, direction, location }) => [label, connector !== label ? connector : '', direction, location].filter(Boolean).join(' · '))
	const mappings = (profile.controls ?? []).filter(control => control.message?.type)
	const mappingRows = mappings.map(control => `<tr><th scope="row">${escapeHTML(control.label)}</th><td>${escapeHTML(describeMIDIControlMessage(control.message))}</td></tr>`).join('')
	const assignable = (profile.controls ?? []).length - mappings.length
	const links = [linkHTML(profile.productUrl, 'Product page'), ...(profile.documentation ?? []).map(({ url, title }) => linkHTML(url, title))].filter(Boolean)
	const images = [['connections', 'Sockets and connections'], ['diagram', 'Controls layout']].filter(([key]) => profile.assets?.[key])
		.map(([key, caption]) => `<figure><img src="${escapeHTML(midiDeviceAssetURL(profile.assets[key]))}" alt="${escapeHTML(`${profile.name}: ${caption.toLowerCase()} diagram`)}" loading="lazy" decoding="async"><figcaption>${caption}</figcaption></figure>`).join('')
	return sectionHTML('What it can do', listHTML(profile.abilities, 'midi-device-tags')) +
		sectionHTML('Hardware controls', listHTML(profile.hardwareControls, 'midi-device-tags')) +
		sectionHTML('Sockets', listHTML(connections, 'midi-device-list')) +
		sectionHTML('MIDI messages', mappingRows || assignable ? `${mappingRows ? `<table class="midi-device-mappings"><tbody>${mappingRows}</tbody></table>` : ''}${assignable ? `<p>${assignable} assignable ${assignable === 1 ? 'control depends' : 'controls depend'} on the device preset.</p>` : ''}` : '') +
		sectionHTML('Setup notes', profile.notice ? `<p>${escapeHTML(profile.notice)}</p>` : '') +
		(images ? `<div class="midi-device-diagrams">${images}</div>` : '') +
		sectionHTML('Manuals and support', links.length ? `<ul class="midi-device-list">${links.map(link => `<li>${link}</li>`).join('')}</ul>` : '')
}

// Input devices are observed by default and only play once given a mode
const createInputIntegrationHTML = (port, people, name, partner) => {
	const integration = getMIDIDeviceIntegration(port)
	const inputChannels = [['all', 'All channels (1–16)'], ...Array.from({ length: 16 }, (_, i) => [i + 1, i + 1 === 10 ? 'Channel 10 (Drums)' : `Channel ${i + 1}`])]
	const choosers = integration.mode === INTEGRATION_MONITOR ? '' : `<fieldset class="midi-device-people"><legend>Play for</legend><div class="midi-chip-grid">${people.map((person, i) => `<label class="midi-check-chip"><input class="midi-checkbox" type="checkbox" data-midi-integration-person value="${person.playerNumber ?? i}"${integration.people.includes(person.playerNumber ?? i) ? ' checked' : ''}><span>${escapeHTML(personLabel(person, i))}</span></label>`).join('')}</div><p class="midi-field-hint">None ticked follows the active person.</p></fieldset>`
	// Only devices PhotoSYNTH can send to could bounce notes back
	const echo = partner ? `<label class="midi-check-row midi-device-echo"><input class="midi-checkbox" type="checkbox" data-midi-integration-echo${integration.echoes ? ' checked' : ''}><span class="midi-choice-copy"><strong>Loop protection (recommended)</strong><span class="midi-choice-desc">Assumes the device echoes MIDI back, so it is never sent a note it is holding. Only untick if MIDI thru and echo are off on the device.</span></span></label>` : ''
	const drums = integration.mode === INTEGRATION_MONITOR ? '' : `<label class="midi-check-row"><input class="midi-checkbox" type="checkbox" data-midi-integration-drums${integration.drums ? ' checked' : ''}><span class="midi-choice-copy"><strong>Channel 10 plays drums</strong><span class="midi-choice-desc">Drum machines and pads use channel 10. Untick to hear its notes as pitches.</span></span></label>`
	return `<p>Device → PhotoSYNTH · ${escapeHTML(describeMIDIDeviceIntegration(integration, people))}</p><div class="midi-fields-grid"><label class="midi-device-channel">Plays<select data-midi-integration aria-label="How ${name} plays">${optionsHTML(INTEGRATION_MODES.map(([mode, title]) => [mode, title]), integration.mode)}</select></label><label class="midi-device-channel">Input channel<select data-midi-integration-channel aria-label="Input channel for ${name}">${optionsHTML(inputChannels, integration.channel)}</select></label></div>${choosers}${drums}${echo}`
}

const findCardGroup = card => {
	const port = findCardPort(card)
	if (!port) return null
	return groupMIDIPortsByDevice(state.inputs, state.outputs).find(group => group[card.dataset.midiDirection] === port) ?? null
}

const createOutputOverridesHTML = (port, name) => {
	const settings = getMIDIOutputSettings(port)
	const items = [
		['percussion', 'Drums (Ch 10)'],
		['appControls', 'App CCs (Ch 16)'],
		['clock', 'Clock & Start/Stop'],
	]
	return `<fieldset class="midi-output-overrides"><legend>Also send to ${name}</legend><div class="midi-chip-grid">${items.map(([key, label]) => `<label class="midi-check-chip"><input class="midi-checkbox" type="checkbox" data-midi-output-override="${key}"${settings[key] ? ' checked' : ''}><span>${label}</span></label>`).join('')}</div></fieldset>`
}

const createDeviceCard = (port, direction, index, people, outputs, partner, openCards) => {
	const label = portLabel(port, direction, index)
	const name = escapeHTML(label)
	const key = `${direction}-${port.id ?? port.name ?? index}`
	const { profile, matchedBy } = findMIDIDeviceProfile(port, direction)
	const assignedChannels = people.map((person, i) => routeOutputs(person, outputs, i).includes(port) ? routeChannel(person, outputs, people, i) : null).filter(channel => channel !== null)
	const routes = direction === 'input' ? createInputIntegrationHTML(port, people, name, partner) :
		(people.map((person, i) => routeOutputs(person, outputs, i).includes(port) ? `<p>${escapeHTML(personLabel(person, i))} <span aria-hidden="true">→</span> ${escapeHTML(label)} · ${channelLabel(routeChannel(person, outputs, people, i))}</p>` : '').join('') || '<p>No people assigned</p>') + createOutputOverridesHTML(port, name)
	const identity = [
		['Port name', port.name],
		['Port ID', port.id],
		['Reported manufacturer', port.manufacturer],
		['Driver version', port.version],
		['Direction', direction === 'input' ? 'Input · sends MIDI to PhotoSYNTH' : 'Output · receives MIDI from PhotoSYNTH'],
		['State', [port.state, port.connection].filter(Boolean).join(' · ')],
		['Transport', getMIDIPortTransport(port)],
		['Same device as', partner ? `${partner.name ?? partner.id} (${direction === 'input' ? 'output' : 'input'})` : null],
		['Profile', profile ? `${profile.name} · ${profile.id}` : null],
	].filter(([, value]) => value !== undefined && value !== null && value !== '')
	return `<article class="midi-device-card${profile ? ' is-recognised' : ''}" data-midi-device-key="${escapeHTML(key)}" data-midi-port-id="${escapeHTML(port.id)}" data-midi-port-name="${escapeHTML(port.name)}" data-midi-direction="${direction}">
		<header>${profile?.assets?.icon ? `<img class="midi-device-icon" src="${escapeHTML(midiDeviceAssetURL(profile.assets.icon))}" alt="" loading="lazy" decoding="async">` : ''}<div class="midi-device-name"><h4>${name}</h4><p class="midi-device-manufacturer">${escapeHTML([profile?.manufacturer ?? port.manufacturer, profile && port.name !== label ? `port “${port.name}”` : ''].filter(Boolean).join(' · '))}</p></div><div class="midi-device-status"><span class="midi-device-kind">${direction}</span><div class="midi-device-activity" aria-live="off"><span>Idle</span></div></div></header>
		<p class="midi-device-connection">${escapeHTML(connectionLabel(port))}</p><div class="midi-device-routes">${routes}</div>
		<p class="midi-device-match" data-matched-by="${matchedBy}">${escapeHTML(MATCH_LABELS[matchedBy])}${profile?.description ? ` · ${escapeHTML(profile.description)}` : ''}</p>
		<div class="midi-device-actions">
			<label class="midi-device-channel">Device profile<select data-midi-profile aria-label="Device profile for ${name}"${getMIDIDeviceCatalogue() ? '' : ' disabled'}>${profileOptionsHTML(getMIDIDeviceProfileChoice(port, direction))}</select></label>
			<button class="midi-button midi-button-secondary" type="button" data-midi-guide>Setup guide</button>
			${direction === 'output' ? `<button class="midi-button midi-button-secondary" type="button" data-midi-test data-midi-test-channel="${assignedChannels.find(channel => channel !== 'all') ?? 1}" aria-label="Send a test note to ${name}">Send test note</button>` : ''}
		</div>
		<details class="midi-device-about" data-midi-card-details${openCards.has(key) ? ' open' : ''}><summary>About this ${direction}</summary>
			<dl class="midi-device-identity">${identity.map(([term, value]) => `<dt>${escapeHTML(term)}</dt><dd>${escapeHTML(value)}</dd>`).join('')}</dl>
			${profile ? createProfileDetails(profile) : '<p>No hardware profile for this port. Its controls still work; PhotoSYNTH only lacks a description of it.</p>'}
		</details>
	</article>`
}

const updateAvailability = devices => {
	const link = document.querySelector('[href="#folder-midi"]')
	if (!link) return
	const count = devices.length
	const device = devices[0]
	const name = count === 1 && (device.profile?.name ?? getMIDIPortDisplayName(device.input ?? device.output, ''))
	const summary = count === 0 ? 'No MIDI devices available'
		: count === 1 ? '1 MIDI device available' + (name ? ' · ' + name : '')
		: count + ' MIDI devices available'
	// The shared hover and keyboard tooltip reads the control's accessible label.
	const label = 'Show MIDI instruments · ' + summary
	if (link.getAttribute('aria-label') === label) return
	link.setAttribute('aria-label', label)
	const badge = link.querySelector('.midi-available-count')
	if (badge) {
		badge.hidden = !count
		badge.textContent = count ? String(count) : ''
	}
}

// Feedback already provides a polite live region and optional speech. Only report
// new devices, even when the driver adds the other half of a port pair later.
let announcementTimer
let announcedPorts = new Set()
const portKey = (port, direction) => JSON.stringify([direction, port.id || [port.manufacturer, port.name]])
const announceConnections = (inputs, outputs, feedback) => {
	clearTimeout(announcementTimer)
	announcementTimer = null
	if (!inputs.length && !outputs.length) {
		announcedPorts.clear()
		return
	}
	if (!feedback) return
	const catalogue = loadMIDIDeviceCatalogue()
	const timer = setTimeout(async () => {
		await catalogue
		if (timer !== announcementTimer) return
		const current = new Set()
		const added = groupMIDIPortsByDevice(inputs, outputs).filter(device => {
			const keys = []
			if (device.input) keys.push(portKey(device.input, 'input'))
			if (device.output) keys.push(portKey(device.output, 'output'))
			keys.forEach(key => current.add(key))
			return !keys.some(key => announcedPorts.has(key))
		})
		announcedPorts = current
		if (!added.length) return
		if (added.length > 1) {
			feedback(added.length + ' MIDI devices connected', 0, 'midi')
			return
		}
		const { profile, input, output } = added[0]
		const name = profile?.name || getMIDIPortDisplayName(input ?? output, '')
		const message = 'MIDI connected' + (name ? ' · ' + name : '') + (profile?.description ? ' — ' + profile.description : '')
		feedback(escapeHTML(message), 0, 'midi')
	}, 350)
	announcementTimer = timer
}

// Rendering replaces every control, including one in use when a device is plugged
// in, so find its replacement by what it controls
const describeControl = element => JSON.stringify([
	element.tagName,
	element.id,
	element.closest('details')?.className,
	element.closest('[data-midi-device-key]')?.dataset.midiDeviceKey,
	element.closest('[data-midi-person]')?.dataset.midiPerson,
	element.type === 'checkbox' ? element.value : '',
	{ ...element.dataset },
])
const renderKeepingFocus = (container, html) => {
	const focused = container.contains(document.activeElement) ? describeControl(document.activeElement) : null
	container.innerHTML = html
	if (!focused) return
	const replacement = [...container.querySelectorAll('select, input, button, summary, a')].find(element => describeControl(element) === focused)
	replacement?.focus({ preventScroll:true })
}

export const renderMIDIDeviceMonitor = (people = [], outputs = [], inputs = []) => {
	Object.assign(state, { people, outputs, inputs })
	const devices = groupMIDIPortsByDevice(inputs, outputs)
	updateAvailability(devices)
	const cmpsrBadge = document.getElementById('midi-cmpsr-status')
	if (cmpsrBadge) {
		const cmpsrConnected = inputs.some(isDigitCMPSRPort) || outputs.some(isDigitCMPSRPort)
		cmpsrBadge.textContent = cmpsrConnected ? 'Connected' : 'Not connected'
		cmpsrBadge.dataset.connected = String(cmpsrConnected)
	}
	const container = document.getElementById('midi-monitor-devices')
	if (!container) return
	const empty = document.getElementById('midi-monitor-empty')
	if (empty) empty.hidden = outputs.length + inputs.length > 0
	const summary = document.getElementById('midi-routing-summary')
	if (summary) summary.textContent = !outputs.length ? 'Connect a MIDI output to send music.' : outputs.length === 1 ? 'Automatic routing with one output: each person gets their own channel.' : outputs.length < people.length ? 'Automatic routing with fewer outputs than people: devices are shared using separate channels.' : 'Automatic routing with dedicated outputs: each person gets their own device, sending on all channels.'
	if (inputs.length + outputs.length && !getMIDIDeviceCatalogue()) loadMIDIDeviceCatalogue()
	const badge = document.getElementById('midi-device-count')
	if (badge) {
		const count = devices.length
		badge.textContent = `${count} ${count === 1 ? 'device' : 'devices'}`
		badge.dataset.connected = String(count > 0)
	}
	const partnerOf = (port, direction) => {
		const group = devices.find(item => item[direction] === port)
		return group?.[direction === 'input' ? 'output' : 'input'] ?? null
	}
	const openCards = new Set([...container.querySelectorAll('.midi-device-card:has([data-midi-card-details][open])')].map(card => card.dataset.midiDeviceKey))
	const cards = [...inputs.map((port, i) => createDeviceCard(port, 'input', i, people, outputs, partnerOf(port, 'input'), openCards)), ...outputs.map((port, i) => createDeviceCard(port, 'output', i, people, outputs, partnerOf(port, 'output'), openCards))]
	const routing = people.map((person, index) => {
		const device = person.options?.midiDevice ?? 'auto'
		const devices = [['auto', 'Automatic'], ['none', 'Off'], ['all', 'All output devices'], ...outputs.map((port, i) => [port.id ?? port.name, portLabel(port, 'Output', i)])]
		if (!devices.some(([value]) => String(value) === String(device))) devices.push([device, `${device} (disconnected)`])
		const channels = [['auto', `Automatic · ${channelLabel(routeChannel(person, outputs, people, index))}`], ['all', 'All channels (1–16)'], ...Array.from({length:16}, (_, i) => [i + 1, i + 1 === 10 ? 'Channel 10 (Drums)' : `Channel ${i + 1}`])]
		const name = escapeHTML(personLabel(person, index))
		return `<div class="midi-person-route" data-midi-person="${index}"><strong>${name}</strong><span aria-hidden="true">→</span><label class="midi-device-channel">Output device<select data-midi-option="midiDevice" aria-label="Output device for ${name}">${optionsHTML(devices, device)}</select></label><span aria-hidden="true">→</span><label class="midi-device-channel">Channel<select data-midi-option="midiPort" aria-label="Channel for ${name}">${optionsHTML(channels, person.options?.midiPort ?? 'auto')}</select></label></div>`
	}).join('')
	const detailsOpen = container.querySelector('[data-midi-details]')?.open ?? false
	const devicesOpen = container.querySelector('[data-midi-device-details]')?.open ?? false
	renderKeepingFocus(container, (inputs.length ? createOverridesSection() : '') + (outputs.length || inputs.length ? createClockSyncSection(inputs, outputs) : '') + (outputs.length ? createRoutingPresets(people, outputs) : '') + (outputs.length || inputs.length ? createConnectionDiagram(people, outputs, inputs) : '') + (outputs.length ? `<details class="accordion midi-person-routing" data-midi-details${detailsOpen ? ' open' : ''}><summary>Fine-tune devices and channels</summary><div class="midi-accordion-body">${routing || '<p>No people active</p>'}<button class="midi-button midi-button-secondary" type="button" data-midi-reset>Restore automatic routing</button></div></details>` : '') + (cards.length ? `<details class="accordion midi-port-details" data-midi-device-details${devicesOpen ? ' open' : ''}><summary>Device details · ${devices.length} ${devices.length === 1 ? 'device' : 'devices'} · ${inputs.length} ${inputs.length === 1 ? 'input' : 'inputs'} · ${outputs.length} ${outputs.length === 1 ? 'output' : 'outputs'}</summary><div class="midi-port-cards">${cards.join('')}</div></details>` : ''))
}

const refreshRouting = () => {
	applyRouting()
	renderMIDIDeviceMonitor(state.people, state.outputs, state.inputs)
	syncStatus()
}

const setPersonOption = (person, option, value) => {
	person.setPanelOption?.(option, value)
	if (!person.setPanelOption) { person.options ??= {}; person.options[option] = value }
	person.controls?.querySelectorAll(`[data-person-option="${option}"]`).forEach(control => { control.value = value })
}

const applyPreset = (preset, sharedDevice) => {
	if (!['auto', 'shared', 'dedicated', 'broadcast'].includes(preset)) return
	if (!state.outputs.length || (preset === 'dedicated' && state.outputs.length < state.people.length)) return
	state.people.forEach((person, index) => {
		person.stopAllNotes?.()
		Object.entries(presetOptions(preset, person, index, state.outputs, sharedDevice)).forEach(([key, value]) => setPersonOption(person, key, value))
	})
	refreshRouting()
}

const findCardPort = card => card && (card.dataset.midiDirection === 'input' ? state.inputs : state.outputs)
	.find(port => String(port.id ?? '') === card.dataset.midiPortId && String(port.name ?? '') === card.dataset.midiPortName)

// Middle C for half a second, so people can hear which device an output reaches.
const TEST_NOTE = 60
const sendTestNote = (port, channel = 1) => {
	const options = { channels:channel, attack:.8 }
	if (!port || !sendGuardedMIDIOutput(port, 'playNote', TEST_NOTE, options, 'midi-device-test')) return
	setTimeout(() => sendGuardedMIDIOutput(port, 'stopNote', TEST_NOTE, { channels:channel, release:0 }, 'midi-device-test'), 500)
}

export const setupMIDIMenu = () => {
	setupMIDIPanelFrame()
	setupCMPSRMIDIControls()
	const monitor = document.getElementById('midi-monitor-devices')
	if (!monitor || monitor.dataset.ready) return
	monitor.dataset.ready = 'true'
	onMIDIDeviceCatalogueLoaded(() => { if (monitor.isConnected) refreshRouting() })
	onMIDIDeviceIntegrationChanged(() => { if (monitor.isConnected) refreshRouting() })
	onMIDISyncSettingsChanged(() => { if (monitor.isConnected) renderMIDIDeviceMonitor(state.people, state.outputs, state.inputs) })
	onMIDIClockStatusChanged(() => { if (monitor.isConnected) updateClockStatus(monitor) })
	monitor.addEventListener('change', event => {
		if (event.target.matches('[data-midi-sync-clock-receive]')) {
			const next = event.target.value
			if (next === CLOCK_RECEIVE_OFF) releaseExternalMIDIClock(state.clock)
			const index = state.inputs.findIndex(port => midiSyncPortKey(port) === next)
			setMIDISyncSettings({ clockReceive: next, clockReceiveName: index >= 0 ? portLabel(state.inputs[index], 'Input', index) : getChosenClock()?.name })
			monitor.querySelector('[data-midi-sync-clock-receive]')?.focus()
			return
		}
		if (event.target.matches('[data-midi-sync-transport-receive]')) {
			setMIDISyncSettings({ transportReceive: event.target.checked })
			monitor.querySelector('[data-midi-sync-transport-receive]')?.focus()
			return
		}
		if (event.target.matches('[data-midi-sync-clock-send]')) {
			setMIDISyncSettings({ clockSend: event.target.checked })
			monitor.querySelector('[data-midi-sync-clock-send]')?.focus()
			return
		}
		if (event.target.matches('[data-midi-sync-transport-send]')) {
			setMIDISyncSettings({ transportSend: event.target.checked })
			monitor.querySelector('[data-midi-sync-transport-send]')?.focus()
			return
		}
		if (event.target.matches('[data-midi-map-integration]')) {
			const portId = event.target.dataset.midiPortId
			const portName = event.target.dataset.midiPortName
			const port = state.inputs.find(item => String(item.id ?? '') === portId && String(item.name ?? '') === portName)
			if (!port) return
			const integration = getMIDIDeviceIntegration(port)
			setMIDIDeviceIntegration(port, { ...integration, mode: event.target.value })
			monitor.querySelector(`[data-midi-map-integration][data-midi-port-id="${escapeSelector(portId)}"][data-midi-port-name="${escapeSelector(portName)}"]`)?.focus()
			return
		}
		if (event.target.matches('[data-midi-output-override]')) {
			const card = event.target.closest('.midi-device-card')
			const port = findCardPort(card)
			if (!port) return
			const key = event.target.dataset.midiOutputOverride
			setMIDIOutputSettings(port, { [key]: event.target.checked })
			monitor.querySelector(`.midi-device-card[data-midi-device-key="${escapeSelector(card.dataset.midiDeviceKey)}"] [data-midi-output-override="${escapeSelector(key)}"]`)?.focus()
			return
		}
		if (event.target.matches('[data-midi-profile]')) {
			const card = event.target.closest('.midi-device-card')
			const port = findCardPort(card)
			if (!port) return
			setMIDIDeviceProfileChoice(port, card.dataset.midiDirection, event.target.value)
			refreshRouting()
			monitor.querySelector(`.midi-device-card[data-midi-device-key="${escapeSelector(card.dataset.midiDeviceKey)}"] [data-midi-profile]`)?.focus()
			return
		}
		if (event.target.matches('[data-midi-integration], [data-midi-integration-channel], [data-midi-integration-person], [data-midi-integration-echo], [data-midi-integration-drums]')) {
			const card = event.target.closest('.midi-device-card')
			const port = findCardPort(card)
			if (!port) return
			const integration = getMIDIDeviceIntegration(port)
			const people = event.target.matches('[data-midi-integration-person]') ? [...card.querySelectorAll('[data-midi-integration-person]:checked')].map(box => Number(box.value)) : integration.people
			const channel = card.querySelector('[data-midi-integration-channel]')?.value ?? integration.channel
			const echoes = card.querySelector('[data-midi-integration-echo]')?.checked ?? integration.echoes
			const drums = card.querySelector('[data-midi-integration-drums]')?.checked ?? integration.drums
			const focus = event.target.matches('[data-midi-integration-person]') ? `[data-midi-integration-person][value="${event.target.value}"]` : event.target.matches('[data-midi-integration-echo]') ? '[data-midi-integration-echo]' : event.target.matches('[data-midi-integration-drums]') ? '[data-midi-integration-drums]' : event.target.matches('[data-midi-integration-channel]') ? '[data-midi-integration-channel]' : '[data-midi-integration]'
			setMIDIDeviceIntegration(port, { mode:card.querySelector('[data-midi-integration]').value, people, channel, echoes, drums })
			monitor.querySelector(`.midi-device-card[data-midi-device-key="${escapeSelector(card.dataset.midiDeviceKey)}"] ${focus}`)?.focus()
			return
		}
		if (event.target.matches('[data-midi-shared-device]')) {
			applyPreset('shared', event.target.value)
			monitor.querySelector('[data-midi-shared-device]')?.focus()
			return
		}
		const row = event.target.closest('[data-midi-person]')
		const option = event.target.dataset.midiOption
		if (!row || !['midiDevice', 'midiPort'].includes(option)) return
		const person = state.people[Number(row.dataset.midiPerson)]
		person.stopAllNotes?.()
		setPersonOption(person, option, event.target.value)
		refreshRouting()
		monitor.querySelector(`[data-midi-person="${row.dataset.midiPerson}"] [data-midi-option="${option}"]`)?.focus()
	})
	monitor.addEventListener('click', event => {
		if (event.target.closest('[data-midi-clock-release]')) {
			releaseExternalMIDIClock(state.clock)
			// Releasing alone would lock on again at the very next pulse
			setMIDISyncSettings({ clockReceive: CLOCK_RECEIVE_OFF })
			monitor.querySelector('[data-midi-sync-clock-receive]')?.focus()
			return
		}
		const override = event.target.closest('[data-midi-global-override]')
		if (override) {
			state.overrides?.turnOff(override.dataset.midiGlobalOverride)
			renderMIDIDeviceMonitor(state.people, state.outputs, state.inputs)
			;(monitor.querySelector('[data-midi-global-override]') ?? monitor.querySelector('[data-midi-sync-clock-receive]'))?.focus()
			return
		}
		const guide = event.target.closest('[data-midi-guide]')
		if (guide) {
			const group = findCardGroup(guide.closest('.midi-device-card'))
			if (group) showMIDIDeviceGuide(group, state.people)
			return
		}
		const test = event.target.closest('[data-midi-test]')
		if (test) {
			sendTestNote(findCardPort(test.closest('.midi-device-card')), Number(test.dataset.midiTestChannel))
			return
		}
		const preset = event.target.closest('[data-midi-preset]')
		if (preset && !preset.disabled) {
			applyPreset(preset.dataset.midiPreset, monitor.querySelector('[data-midi-shared-device]')?.value)
			monitor.querySelector(`[data-midi-preset="${preset.dataset.midiPreset}"]`)?.focus()
			return
		}
		if (!event.target.closest('[data-midi-reset]')) return
		state.people.forEach(person => {
			person.stopAllNotes?.()
			setPersonOption(person, 'midiDevice', 'auto')
			setPersonOption(person, 'midiPort', 'auto')
		})
		refreshRouting()
	})
	globalThis.addEventListener(MIDI_ACTIVITY_EVENT, event => {
		const detail = event.detail ?? {}
		if (!detail.port || !monitor.isConnected) return
		const direction = detail.direction === 'input' ? 'input' : 'output'
		const card = [...monitor.querySelectorAll('.midi-device-card')].find(item => item.dataset.midiDirection === direction && [item.dataset.midiPortId, item.dataset.midiPortName].includes(String(detail.port)))
		if (!card) return
		const parts = [detail.type]
		if (detail.note !== undefined) parts.push(`note ${detail.note?.number ?? detail.note}`)
		if (detail.channel !== undefined) parts.push(`ch ${detail.channel}`)
		card.dataset.activity = direction
		card.querySelector('.midi-device-activity span').textContent = parts.filter(Boolean).join(' · ')
		card.classList.add('is-active')
		clearTimeout(activityTimers.get(card.dataset.midiDeviceKey))
		activityTimers.set(card.dataset.midiDeviceKey, setTimeout(() => card.classList.remove('is-active'), 650))
	})
	document.addEventListener('change', event => {
		if (monitor.isConnected && event.target.matches('[data-person-option="midiDevice"], [data-person-option="midiPort"], [data-person-action="displayName"]')) setTimeout(refreshRouting)
	})
}

const setupMIDIPanelFrame = () => {
	const panel = document.getElementById('folder-midi')
	const tabs = panel?.querySelector('#midi-tabs')
	if (!tabs || panel.dataset.frameReady) return
	panel.dataset.frameReady = 'true'
	setupTabs(tabs)
	const folder = panel.closest('.folder-menu')
	const link = folder?.querySelector('.folder-link') ?? document.querySelector('[href="#folder-midi"]')
	const returnLink = panel.querySelector(':scope > .folder-return')
	const closeButton = tabs.querySelector('[data-midi-close]')
	const isInControlsList = () => Boolean(document.getElementById('control-panel')?.classList.contains('controls-list-open'))
	const isOpen = () => Boolean(folder && (folder.classList.contains('open') || folder.classList.contains('controls-list-folder-open') || globalThis.location?.hash === '#folder-midi'))
	const syncStepButtons = () => {
		for (const button of tabs.querySelectorAll('button[data-midi-step-target][data-midi-step]')) {
			const input = document.getElementById(button.dataset.midiStepTarget)
			button.disabled = !input || input.disabled
		}
	}
	const open = (moveFocus = false) => {
		if (!folder) return
		folder.classList.remove('midi-dismissed')
		folder.classList.add('open')
		link?.setAttribute('aria-expanded', 'true')
		requestAnimationFrame(() => {
			syncStepButtons()
			if (moveFocus) (closeButton ?? tabs.querySelector('#toggle-midi'))?.focus({ preventScroll: true })
		})
	}
	const close = () => {
		cancelCMPSRMIDILearn()
		if (isInControlsList()) {
			returnLink?.click()
			return
		}
		folder?.classList.remove('open')
		folder?.classList.add('midi-dismissed')
		link?.setAttribute('aria-expanded', 'false')
		if (globalThis.location?.hash === '#folder-midi') {
			globalThis.history?.replaceState?.(null, '', globalThis.location.pathname + globalThis.location.search)
		}
		link?.focus({ preventScroll: true })
	}
	for (const button of tabs.querySelectorAll('button[data-midi-step-target][data-midi-step]')) {
		button.addEventListener('click', () => {
			const input = document.getElementById(button.dataset.midiStepTarget)
			if (!input || input.disabled) return
			const min = input.min === '' ? -Infinity : Number(input.min)
			const max = input.max === '' ? Infinity : Number(input.max)
			const next = Math.min(max, Math.max(min, (Number(input.value) || 0) + Number(button.dataset.midiStep)))
			input.value = String(next)
			input.dispatchEvent(new Event('change', { bubbles: true }))
		})
	}
	tabs.querySelector('#midi-eyebrow-mode')?.addEventListener('change', () => queueMicrotask(syncStepButtons))
	const eyebrowCC = tabs.querySelector('#midi-eyebrow-cc')
	if (eyebrowCC && typeof MutationObserver !== 'undefined') {
		new MutationObserver(syncStepButtons).observe(eyebrowCC, { attributes: true, attributeFilter: ['disabled'] })
	}
	tabs.querySelector('[data-midi-enable-cta]')?.addEventListener('click', () => {
		const toggle = document.getElementById('toggle-midi')
		if (toggle && !toggle.checked) toggle.click()
	})
	tabs.querySelector('[data-midi-open-cc]')?.addEventListener('click', () => {
		document.getElementById('midi-cc-open')?.click()
	})
	for (const type of ['keydown', 'keyup']) {
		tabs.addEventListener(type, event => {
			if (event.target.matches('input, select') && !['Tab', 'Escape'].includes(event.key)) event.stopPropagation()
		})
	}
	link?.addEventListener('pointerdown', () => {
		if (!isInControlsList()) open(false)
	})
	link?.addEventListener('click', event => {
		if (isInControlsList()) return
		event.preventDefault()
		open(true)
	})
	panel.addEventListener('pointerdown', () => {
		if (!isInControlsList() && !folder?.classList.contains('midi-dismissed')) folder?.classList.add('open')
	}, true)
	returnLink?.addEventListener('click', event => {
		if (isInControlsList()) return
		event.preventDefault()
		close()
	})
	closeButton?.addEventListener('click', event => {
		event.preventDefault()
		close()
	})
	folder?.addEventListener('keydown', event => {
		if (event.key !== 'Escape' || isInControlsList() || event.target.closest?.('dialog[open]')) return
		event.preventDefault()
		event.stopPropagation()
		close()
	})
	globalThis.addEventListener?.('hashchange', () => {
		if (globalThis.location?.hash === '#folder-midi') open(false)
	})
	if (folder && !isOpen()) {
		folder.classList.add('midi-dismissed')
		link?.setAttribute('aria-expanded', 'false')
	}
	syncStepButtons()
}

const setupCMPSRMIDIControls = () => {
	const group = document.getElementById('midi-cmpsr-settings')
	if (!group || group.dataset.ready) return
	group.dataset.ready = 'true'

	const sustainToggle = document.getElementById('midi-cmpsr-sustain')
	const joystickTarget = document.getElementById('midi-cmpsr-joystick-target')
	const xTarget = document.getElementById('midi-cmpsr-x-target')
	const intensityRange = document.getElementById('midi-cmpsr-intensity')
	const intensityValue = document.getElementById('midi-cmpsr-intensity-value')
	const velocityRange = document.getElementById('midi-cmpsr-velocity-floor')
	const velocityValue = document.getElementById('midi-cmpsr-velocity-floor-value')
	const yellowXInput = document.getElementById('midi-cmpsr-yellow-x')
	const yellowYInput = document.getElementById('midi-cmpsr-yellow-y')
	const bindingsContainer = document.getElementById('midi-cmpsr-bindings')
	const learnStatus = document.getElementById('midi-cmpsr-learn-status')
	const addBindingButton = document.getElementById('midi-cmpsr-add-binding')
	const resetButton = document.getElementById('midi-cmpsr-reset')
	const liveDirection = document.getElementById('midi-cmpsr-live-direction')
	const liveSustain = document.getElementById('midi-cmpsr-live-sustain')
	const liveCC = document.getElementById('midi-cmpsr-live-cc')

	const renderBindings = (settings, activeLearn) => {
		if (!bindingsContainer) return
		bindingsContainer.innerHTML = settings.buttonBindings.map((binding, index) => {
			const learning = activeLearn?.target === binding.id
			const ccInputId = `midi-cmpsr-binding-cc-${escapeHTML(binding.id)}`
			const actionSelectId = `midi-cmpsr-binding-action-${escapeHTML(binding.id)}`
			const canRemove = settings.buttonBindings.length > 2 && index >= 2
			return `<div class="midi-cmpsr-binding-row" data-cmpsr-binding-id="${escapeHTML(binding.id)}">
				<span class="midi-cmpsr-binding-label">${escapeHTML(binding.label)}</span>
				<label class="midi-device-channel" for="${ccInputId}">CC
					<input id="${ccInputId}" type="number" min="0" max="119" inputmode="numeric" placeholder="Learn" value="${binding.cc ?? ''}" data-cmpsr-binding-cc aria-label="${escapeHTML(binding.label)} CC number">
				</label>
				<button type="button" class="midi-button ${learning ? 'midi-button-primary' : 'midi-button-secondary'}" data-cmpsr-learn="${escapeHTML(binding.id)}" data-cmpsr-learn-label="${escapeHTML(binding.label)}" aria-pressed="${learning}">${learning ? 'Cancel' : 'Learn'}</button>
				<label class="midi-device-channel" for="${actionSelectId}">Action
					<select id="${actionSelectId}" data-cmpsr-binding-action aria-label="${escapeHTML(binding.label)} software action">${optionsHTML(CMPSR_BUTTON_ACTIONS, binding.action)}</select>
				</label>
				${canRemove ? `<button type="button" class="midi-button midi-button-ghost" data-cmpsr-remove-binding="${escapeHTML(binding.id)}" aria-label="Remove ${escapeHTML(binding.label)}">Remove</button>` : ''}
			</div>`
		}).join('')
	}

	const syncUI = () => {
		const settings = getCMPSRSettings()
		const activeLearn = getCMPSRMIDILearn()
		if (sustainToggle) sustainToggle.checked = settings.smartSustain
		if (joystickTarget) joystickTarget.value = settings.joystickTarget
		if (xTarget) xTarget.value = settings.joystickXTarget
		if (intensityRange) intensityRange.value = String(settings.joystickIntensity)
		if (intensityValue) intensityValue.textContent = `${Math.round(settings.joystickIntensity * 100)}%`
		if (velocityRange) velocityRange.value = String(settings.velocityFloor)
		if (velocityValue) velocityValue.textContent = `${Math.round(settings.velocityFloor * 100)}%`
		if (yellowXInput) yellowXInput.value = settings.yellowXCC ?? ''
		if (yellowYInput) yellowYInput.value = settings.yellowYCC ?? ''
		for (const button of group.querySelectorAll('[data-cmpsr-learn="yellowXCC"], [data-cmpsr-learn="yellowYCC"]')) {
			const learning = activeLearn?.target === button.dataset.cmpsrLearn
			button.textContent = learning ? 'Cancel' : 'Learn'
			button.setAttribute('aria-pressed', String(learning))
		}
		if (learnStatus) {
			learnStatus.textContent = activeLearn
				? `Listening for ${activeLearn.label}… press a button or move the joystick on your DIGIT CMPSR.`
				: ''
		}
		renderBindings(settings, activeLearn)
	}

	const parseOptionalCC = value => {
		if (String(value ?? '').trim() === '') return null
		const numeric = Number(value)
		return Number.isInteger(numeric) && numeric >= 0 && numeric < 120 ? numeric : null
	}

	sustainToggle?.addEventListener('change', () => setCMPSRSettings({ smartSustain: sustainToggle.checked }))
	joystickTarget?.addEventListener('change', () => setCMPSRSettings({ joystickTarget: joystickTarget.value }))
	xTarget?.addEventListener('change', () => setCMPSRSettings({ joystickXTarget: xTarget.value }))
	intensityRange?.addEventListener('input', () => {
		const value = Number(intensityRange.value)
		if (intensityValue) intensityValue.textContent = `${Math.round(value * 100)}%`
		setCMPSRSettings({ joystickIntensity: value })
	})
	velocityRange?.addEventListener('input', () => {
		const value = Number(velocityRange.value)
		if (velocityValue) velocityValue.textContent = `${Math.round(value * 100)}%`
		setCMPSRSettings({ velocityFloor: value })
	})
	yellowXInput?.addEventListener('change', () => setCMPSRSettings({ yellowXCC: parseOptionalCC(yellowXInput.value) }))
	yellowYInput?.addEventListener('change', () => setCMPSRSettings({ yellowYCC: parseOptionalCC(yellowYInput.value) }))

	group.addEventListener('change', event => {
		const row = event.target.closest?.('[data-cmpsr-binding-id]')
		if (!row) return
		const id = row.dataset.cmpsrBindingId
		const settings = getCMPSRSettings()
		const buttonBindings = settings.buttonBindings.map(binding => {
			if (binding.id !== id) return binding
			if (event.target.matches('[data-cmpsr-binding-cc]')) {
				return { ...binding, cc: parseOptionalCC(event.target.value) }
			}
			if (event.target.matches('[data-cmpsr-binding-action]')) {
				return { ...binding, action: event.target.value }
			}
			return binding
		})
		setCMPSRSettings({ buttonBindings })
	})

	group.addEventListener('click', event => {
		const learnButton = event.target.closest?.('[data-cmpsr-learn]')
		if (learnButton) {
			const target = learnButton.dataset.cmpsrLearn
			const label = learnButton.dataset.cmpsrLearnLabel || target
			if (getCMPSRMIDILearn()?.target === target) {
				cancelCMPSRMIDILearn()
			} else {
				startCMPSRMIDILearn(target, label)
			}
			return
		}
		const removeButton = event.target.closest?.('[data-cmpsr-remove-binding]')
		if (removeButton) {
			const id = removeButton.dataset.cmpsrRemoveBinding
			const settings = getCMPSRSettings()
			setCMPSRSettings({ buttonBindings: settings.buttonBindings.filter(binding => binding.id !== id) })
		}
	})

	addBindingButton?.addEventListener('click', () => {
		const settings = getCMPSRSettings()
		const nextNumber = settings.buttonBindings.length + 1
		setCMPSRSettings({
			buttonBindings: [
				...settings.buttonBindings,
				{ id: `pad-${nextNumber}`, label: `Pad ${nextNumber}`, cc: null, action: 'none' },
			],
		})
	})

	resetButton?.addEventListener('click', () => {
		cancelCMPSRMIDILearn()
		resetCMPSRSettings()
	})

	onCMPSRSettingsChanged(() => { if (group.isConnected) syncUI() })
	onCMPSRMIDILearnChanged(() => { if (group.isConnected) syncUI() })

	globalThis.addEventListener(CMPSR_ACTIVITY_EVENT, event => {
		if (!group.isConnected) return
		const detail = event.detail ?? {}
		if (detail.kind === 'joystick' && detail.joystick && liveDirection) {
			const pct = Math.round(detail.joystick.radius * 100)
			liveDirection.textContent = `Direction: ${detail.joystick.directionLabel} (${pct}%)`
		}
		if (detail.kind === 'sustain' && liveSustain) {
			liveSustain.textContent = `Sustain: ${detail.sustained ? 'On' : 'Off'}`
		}
		if (detail.cc !== undefined && liveCC) {
			liveCC.textContent = `Last CC: CC ${detail.cc} = ${detail.value ?? 0}`
		}
		if (detail.kind === 'learned' && learnStatus) {
			learnStatus.textContent = `Assigned CC ${detail.cc}.`
		}
	})

	syncUI()
}

const monitorInputs = inputs => {
	monitoredInputs.forEach((listener, input) => {
		if (!inputs.includes(input)) { input.removeListener?.('midimessage', listener); monitoredInputs.delete(input) }
	})
	inputs.forEach(input => {
		if (monitoredInputs.has(input) || !input.addListener) return
		const listener = event => dispatchMIDIActivity({ direction:'input', type:event.message?.type ?? event.type ?? 'message', note:event.note?.number ?? event.message?.dataBytes?.[0], value:event.value ?? event.rawValue ?? event.message?.dataBytes?.[1], channel:event.message?.channel, port:input.name ?? input.id })
		input.addListener('midimessage', listener)
		monitoredInputs.set(input, listener)
	})
}

const updateDevices = (button, people, outputs, inputs, statusAPI, feedback) => {
	outputs = outputs.filter(port => port.state !== 'disconnected')
	inputs = inputs.filter(port => port.state !== 'disconnected')
	// Auto-configure newly discovered DIGIT CMPSR inputs so they play immediately.
	inputs.forEach(input => {
		if (isDigitCMPSRPort(input) && !isMIDIDeviceConfigured(input)) {
			setMIDIDeviceIntegration(input, { mode: INTEGRATION_NOTES })
		}
	})
	Object.assign(state, { people, outputs, inputs, statusAPI })
	refreshRouting()
	monitorInputs(inputs)
	announceConnections(inputs, outputs, feedback)
	const connected = outputs.length + inputs.length > 0
	const main = document.querySelector('main')
	main?.classList.toggle('midi-no-devices', !connected)
	main?.classList.toggle('midi-connected', connected)
	main?.classList.toggle('midi-available', true)
	main?.classList.toggle('midi-unavailable', false)
	const panel = document.getElementById('midi-panel')
	if (panel) panel.hidden = false
	// The monitor owns the single empty state. Legacy controls remain hidden.
	const legacy = document.getElementById('no-midi-devices')
	if (legacy) legacy.hidden = true
	;(button?.element ?? button)?.classList.toggle('connected', connected)
}

export const enableMIDI = async (button, manager, classes, people, setFeedback, statusAPI = null) => {
	const update = (outputs, inputs) => updateDevices(button, people, outputs, inputs, statusAPI, setFeedback)
	const connections = await manager.enable(classes, update)
	update(manager.outputs ?? [], manager.inputs ?? [])
	return connections
}

export const disableMIDI = async (button, manager) => {
	state.people.forEach(person => person.stopAllNotes?.())
	await manager.disable()
	updateDevices(button, state.people, [], [], state.statusAPI)
}

export const setupMIDIButton = (button, callback) => {
	let enabled = false
	button?.addEventListener('click', () => { enabled = true; callback?.(button, true) }, { once:true })
	return {
		element:button, getEnabled:() => enabled,
		setEnabled:value => { enabled = value; button?.classList.toggle('connected', value) },
		setText:text => { if (button) button.textContent = text },
		setLabel:text => button?.setAttribute('aria-label', text),
	}
}

export const createMIDIButton = async (manager, classes, people, setFeedback) => setupMIDIButton(document.getElementById('button-midi'), async button => {
	try { await enableMIDI(button, manager, classes, people, setFeedback) }
	catch (error) { setFeedback?.(`Could not enable MIDI: ${error.message}`) }
})

export const observeMIDIPortClock = port => port?.addListener('clock', event => console.info('External MIDI clock', event))
export const setupMIDIDialog = () => renderMIDIDeviceMonitor(state.people, state.outputs, state.inputs)

export const setMIDIControls = async (manager, classes, people, optionsOrFeedback, feedbackOrStatus, maybeStatus = null) => {
	const feedback = typeof optionsOrFeedback === 'function' ? optionsOrFeedback : feedbackOrStatus
	const statusAPI = typeof optionsOrFeedback === 'function' ? feedbackOrStatus : maybeStatus
	const { autoConnect = false, clock = null, overrides = null } = typeof optionsOrFeedback === 'object' && optionsOrFeedback ? optionsOrFeedback : {}
	setupMIDIMenu()
	Object.assign(state, { people, outputs:manager.outputs ?? [], inputs:manager.inputs ?? [], statusAPI, clock, overrides })
	refreshRouting()
	const toggle = document.getElementById('toggle-midi')
	let enabled = false
	let pending = false
	const update = (outputs, inputs) => updateDevices(toggle, people, outputs, inputs, statusAPI, feedback)
	const connect = async () => {
		if (pending || enabled) return
		pending = true
		if (toggle) toggle.disabled = true
		try {
			const connections = await manager.enable(classes, update)
			enabled = connections.length > 0
			update(manager.outputs ?? [], manager.inputs ?? [])
			if (!enabled) feedback?.('Could not enable MIDI. Check MIDI access and try again.')
		} catch (error) { feedback?.(`Could not enable MIDI: ${error.message}`) }
		finally { pending = false; if (toggle) { toggle.disabled = false; toggle.checked = enabled } }
	}
	if (toggle) toggle.onchange = async () => {
		if (toggle.checked) await connect()
		else {
			enabled = false
			people.forEach(stopMIDIEyebrowsForPerson)
			people.forEach(person => person.stopAllNotes?.())
			await manager.disable()
			update([], [])
		}
	}
	document.querySelector('[href="#folder-midi"]')?.addEventListener('click', connect)
	// Once MIDI access is granted, list devices that were connected before launch
	if (autoConnect) await connect()
	return enabled
}
