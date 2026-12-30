import { recordMIDIOutput } from '../../storage/session-midi-output.js'
import { findMIDIDeviceProfile } from './midi-device-profiles.js'
import { getMIDIDeviceIntegration } from './midi-device-integration.js'
const MIDI_ECHO_GUARD_TTL = 150
// How long after a device releases a note it still may not be sent that note
const MIDI_SOURCE_GUARD_TTL = 250
const MIDI_OUTPUT_LOOP_WINDOW = 250
const MIDI_OUTPUT_LOOP_LIMIT = 24
const MIDI_PANIC_LOOP_LIMIT = 2
const MIDI_DEBUG_ENABLED_STORAGE_KEY = 'photosynth-midi-debug-enabled'
const MIDI_DEBUG_STORAGE_KEY = 'photosynth-midi-debug-log'
const MIDI_DEBUG_STORAGE_LIMIT = 80
export const MIDI_ACTIVITY_EVENT = 'photosynth-midi-activity'

export const dispatchMIDIActivity = detail => {
	globalThis.dispatchEvent?.(new CustomEvent(MIDI_ACTIVITY_EVENT, { detail:{ at:performance.now(), ...detail } }))
}

export const isMIDIDebugEnabled = () => {
	if (globalThis.__photosynthMIDIDebugEnabled === true)
	{
		return true
	}

	try{
		return globalThis.localStorage?.getItem(MIDI_DEBUG_ENABLED_STORAGE_KEY) === 'true'
	}catch(error){
		return false
	}
}

const getMIDIDebugState = () => {
	const debugState = globalThis.__photosynthMIDIDebug ?? {
		inputs: new Map(),
		outputs: new Map(),
		loops: new Map(),
		recentOutputs: new Map(),
		activeNotes: new Map(),
		totals: {
			input: 0,
			output: 0,
			suppressed: 0,
			loopWarnings: 0
		},
		lastSummaryAt: 0,
		startedAt: performance.now()
	}

	debugState.inputs ??= new Map()
	debugState.outputs ??= new Map()
	debugState.loops ??= new Map()
	debugState.recentOutputs ??= new Map()
	debugState.activeNotes ??= new Map()
	debugState.totals ??= {}
	debugState.totals.input ??= 0
	debugState.totals.output ??= 0
	debugState.totals.suppressed ??= 0
	debugState.totals.loopWarnings ??= 0

	globalThis.__photosynthMIDIDebug = debugState
	return debugState
}

const getMIDIDebugPanel = () => {
	if (!globalThis.document?.body)
	{
		return null
	}

	let panel = document.getElementById('photosynth-midi-debug')
	if (!panel)
	{
		panel = document.createElement('pre')
		panel.id = 'photosynth-midi-debug'
		panel.style.cssText = [
			'position:fixed',
			'z-index:2147483647',
			'left:0',
			'right:0',
			'bottom:0',
			'max-height:35vh',
			'overflow:auto',
			'margin:0',
			'padding:8px',
			'background:rgba(0,0,0,0.88)',
			'color:#9cff9c',
			'font:12px/1.35 monospace',
			'white-space:pre-wrap',
			'pointer-events:none'
		].join(';')
		document.body.appendChild(panel)
	}
	return panel
}

export const logMIDIDebug = (message, detail = {}, level = 'warn') => {
	if (!isMIDIDebugEnabled())
	{
		return false
	}

	const entry = {
		at: Math.round(performance.now()),
		message,
		detail
	}

	try{
		const previous = JSON.parse(localStorage.getItem(MIDI_DEBUG_STORAGE_KEY) || '[]')
		previous.push(entry)
		localStorage.setItem(MIDI_DEBUG_STORAGE_KEY, JSON.stringify(previous.slice(-MIDI_DEBUG_STORAGE_LIMIT)))
	}catch(error){
		// Storage can fail in private mode or during shutdown; console/panel logging still helps.
	}

	const panel = getMIDIDebugPanel()
	if (panel)
	{
		const line = `[${entry.at}ms] ${message} ${JSON.stringify(detail)}`
		panel.textContent = `${line}\n${panel.textContent}`.slice(0, 12000)
	}

	console[level]?.(message, detail)
	return true
}

const getPortId = port => {
	const output = port?.output ?? port?.port
	const id = port?.id ?? output?.id ?? port?.name ?? output?.name ?? 'unknown-midi-port'
	const channel = port?.number ?? port?.channel ?? port?.channelNumber
	return channel === undefined ? id : `${id}:channel-${channel}`
}

const normalizeMIDIPortName = value => String(value ?? '').trim().toLowerCase()

const NOTE_NAME_OFFSETS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
const parseNoteNameToNumber = value => {
	if (typeof value !== 'string') return null
	const match = /^([A-Ga-g])([#b]?)(-?\d+)$/.exec(value.trim())
	if (!match) return null
	const base = NOTE_NAME_OFFSETS[match[1].toUpperCase()]
	const accidental = match[2] === '#' ? 1 : match[2] === 'b' ? -1 : 0
	const number = (Number(match[3]) + 1) * 12 + base + accidental
	return number >= 0 && number <= 127 ? number : null
}

const isSameMIDIDevice = (input, recentOutput) => {
	if (!input || !recentOutput)
	{
		return true
	}

	const inputId = normalizeMIDIPortName(input.id)
	const inputName = normalizeMIDIPortName(input.name)
	const outputId = normalizeMIDIPortName(recentOutput.portId)
	const outputName = normalizeMIDIPortName(recentOutput.outputName)

	return Boolean(
		inputId && (inputId === outputId || inputId === outputName) ||
		inputName && (inputName === outputId || inputName === outputName) ||
		isSameMIDIHardware(input, {
			id: recentOutput.portId,
			name: recentOutput.outputName,
			manufacturer: recentOutput.manufacturer
		})
	)
}

// Every outbound message resolves its note keys several times (MIDI clock does
// so 24 times a beat per port) so the keys of plain notes are built only once
const NO_NOTE_KEYS = Object.freeze(['none'])
const NOTE_KEY_CACHE_LIMIT = 512
const noteKeyCache = new Map()

const addNoteKey = (keys, key) => {
	if (!keys.includes(key)) keys.push(key)
}

const addNamedNoteKeys = (keys, value) => {
	addNoteKey(keys, String(value))
	const parsed = parseNoteNameToNumber(value)
	if (parsed !== null) addNoteKey(keys, String(parsed))
}

// The returned array is shared between calls: copy it before adding to it
const getNoteKeys = note => {
	if (note === undefined || note === null)
	{
		return NO_NOTE_KEYS
	}

	if (typeof note === 'object')
	{
		const keys = []
		if (note.noteNumber !== undefined)
		{
			addNoteKey(keys, String(note.noteNumber))
		}
		if (note.number !== undefined)
		{
			addNoteKey(keys, String(note.number))
		}
		if (note.identifier)
		{
			addNamedNoteKeys(keys, note.identifier)
		}
		if (note.name)
		{
			addNamedNoteKeys(keys, note.name)
		}
		if (!keys.length) keys.push(String(note))
		return keys
	}

	let keys = noteKeyCache.get(note)
	if (!keys)
	{
		keys = []
		addNamedNoteKeys(keys, note)
		if (noteKeyCache.size >= NOTE_KEY_CACHE_LIMIT) noteKeyCache.clear()
		noteKeyCache.set(note, Object.freeze(keys))
	}
	return keys
}

const getEventNoteKeys = event => {
	const keys = getNoteKeys(event?.note)
	const dataByte = event?.message?.dataBytes?.[0]
	if (dataByte === undefined || keys.includes(String(dataByte)))
	{
		return keys
	}
	return [...keys, String(dataByte)]
}

const getActiveNoteKey = (output, note, options) => {
	const rawChannels = options?.channels ?? options?.channel
	const optionChannels = Array.isArray(rawChannels) ? rawChannels.join(',') : rawChannels
	const channelKey = optionChannels === undefined ? 'channels-default' : `channels-${optionChannels}`
	return `${getPortId(output)}|${channelKey}|${getNoteKeys(note)[0]}`
}

const ECHO_TYPES = new Map([
	['playNote', ['playNote', 'noteon']],
	['stopNote', ['stopNote', 'noteoff']],
	['noteon', ['noteon', 'playNote']],
	['noteoff', ['noteoff', 'stopNote']],
	['sendAllNotesOff', ['sendAllNotesOff', 'allnotesoff']],
	['allnotesoff', ['allnotesoff', 'sendAllNotesOff']],
	['sendAllSoundOff', ['sendAllSoundOff', 'allnotesoff']],
	['turnSoundOff', ['turnSoundOff', 'allnotesoff']],
	['turnNotesOff', ['turnNotesOff', 'allnotesoff']],
])

const getEchoTypes = type => ECHO_TYPES.get(type) ?? [type]

// Notes each input device is playing. A device must never be sent a note it
// played: devices that echo (MIDI thru) would bounce it straight back and
// feedback loops break the system. Values are release times, null while held.
const inputDeviceNotes = new Map()

// Windows and some drivers name the two halves "Device IN" and "Device OUT"
const getHardwareName = port => normalizeMIDIPortName(port?.name)
	.replace(/^\d+-\s*/, '')
	.replace(/\b(in|out|input|output|midiin\d*|midiout\d*)\b/g, '')
	.replace(/[\s()[\]-]+/g, ' ')
	.trim()

export const isSameMIDIHardware = (input, output) => {
	if (!input || !output)
	{
		return false
	}
	if (input === output || (input.id && input.id === output.id))
	{
		return true
	}
	const inputProfile = findMIDIDeviceProfile(input, 'input').profile
	const outputProfile = findMIDIDeviceProfile(output, 'output').profile
	if (inputProfile && outputProfile)
	{
		return inputProfile.id === outputProfile.id
	}
	const name = getHardwareName(input)
	if (!name || name !== getHardwareName(output))
	{
		return false
	}
	const inputManufacturer = normalizeMIDIPortName(input.manufacturer)
	const outputManufacturer = normalizeMIDIPortName(output.manufacturer)
	return !inputManufacturer || !outputManufacturer || inputManufacturer === outputManufacturer
}

/**
 * Remember a note an input device played so it is never sent back to it
 * @param {Object} input MIDI input port
 * @param {Number|Object} note
 * @param {Boolean} isNoteOn
 */
export const recordMIDIInputNote = (input, note, isNoteOn) => {
	if (!input)
	{
		return
	}
	const notes = inputDeviceNotes.get(input) ?? new Map()
	const releasedAt = isNoteOn ? null : performance.now()
	getNoteKeys(note).forEach(noteKey => notes.set(noteKey, releasedAt))
	inputDeviceNotes.set(input, notes)
}

export const forgetMIDIInputNotes = input => inputDeviceNotes.delete(input)

const getSourceOfNote = (output, note) => {
	// Nothing has come in from any device, which is the usual case
	if (!inputDeviceNotes.size)
	{
		return null
	}
	const now = performance.now()
	const noteKeys = getNoteKeys(note)
	for (const [input, notes] of inputDeviceNotes)
	{
		for (const noteKey of noteKeys)
		{
			if (!notes.has(noteKey))
			{
				continue
			}
			const releasedAt = notes.get(noteKey)
			if (releasedAt !== null && now - releasedAt > MIDI_SOURCE_GUARD_TTL)
			{
				notes.delete(noteKey)
				continue
			}
			// A held note is safe to send to a device that does not echo; just
			// after release it could arrive late and start a note nobody holds
			if (releasedAt === null && !getMIDIDeviceIntegration(input).echoes)
			{
				continue
			}
			if (isSameMIDIHardware(input, output))
			{
				return input
			}
		}
	}
	return null
}

export const isNoteHeldByMIDIInput = (output, note) => Boolean(getSourceOfNote(output, note))

/**
 * Comb out any notes currently held (or just released) by a MIDI input on the
 * same hardware as `output`, so outbound chords/notes never loop back into it.
 * @param {Object} output MIDI output port
 * @param {Array} notes
 * @returns {Array}
 */
export const combMIDIOutputNotes = (output, notes = []) => {
	if (!Array.isArray(notes))
	{
		return isNoteHeldByMIDIInput(output, notes) ? [] : [notes]
	}
	return notes.filter(note => !isNoteHeldByMIDIInput(output, note))
}

export const recordMIDIOutputForEchoGuard = (output, type, note, source = 'unknown') => {
	const debugState = getMIDIDebugState()
	const now = performance.now()
	const portId = getPortId(output)
	const noteKeys = getNoteKeys(note)

	for (const echoType of getEchoTypes(type))
	{
		for (const noteKey of noteKeys)
		{
			const key = `${echoType}|${noteKey}`
			// The same note often goes to several devices, any of which can echo it
			const byPort = debugState.recentOutputs.get(key) ?? new Map()
			byPort.set(portId, {
				type: echoType,
				note: noteKey,
				portId,
				outputName: output?.name,
				manufacturer: output?.manufacturer,
				source,
				at: now
			})
			debugState.recentOutputs.set(key, byPort)
		}
	}
}

export const isRecentMIDIOutputEcho = (event, type, input = null) => {
	const debugState = getMIDIDebugState()
	const now = performance.now()
	for (const echoType of getEchoTypes(type))
	{
		for (const noteKey of getEventNoteKeys(event))
		{
			for (const recentOutput of debugState.recentOutputs.get(`${echoType}|${noteKey}`)?.values() ?? [])
			{
				if (now - recentOutput.at <= MIDI_ECHO_GUARD_TTL && isSameMIDIDevice(input, recentOutput))
				{
					return recentOutput
				}
			}
		}
	}
	return null
}

const MIDI_REAL_TIME_OUTPUT_METHODS = new Set(['sendClock', 'sendStart', 'sendContinue', 'sendStop'])

export const shouldSuppressMIDIOutput = (output, type, note, source = 'unknown') => {
	// MIDI real-time clock runs 24 times per beat (96+ Hz at 240 BPM); never treat it as a loop.
	// Its echoes are recognised by their timing instead, in midi-clock-sync.js
	if (MIDI_REAL_TIME_OUTPUT_METHODS.has(type))
	{
		return false
	}
	const debugState = getMIDIDebugState()
	const now = performance.now()
	const portId = getPortId(output)
	const noteKeys = getNoteKeys(note)
	const noteKey = noteKeys.length === 1 ? noteKeys[0] : noteKeys.join('/')
	const key = `output|${portId}|${type}|${noteKey}`
	const loopLimit = type === 'sendAllNotesOff' || type === 'sendAllSoundOff' || type === 'turnSoundOff' || type === 'turnNotesOff' ?
		MIDI_PANIC_LOOP_LIMIT :
		MIDI_OUTPUT_LOOP_LIMIT
	const loopStats = debugState.loops.get(key) ?? {
		key,
		phase: 'output',
		type,
		note: noteKey,
		portId,
		source,
		count: 0,
		windowStartedAt: now,
		warned: false,
		suppressed: 0
	}

	if (now - loopStats.windowStartedAt > MIDI_OUTPUT_LOOP_WINDOW)
	{
		loopStats.count = 0
		loopStats.windowStartedAt = now
		loopStats.warned = false
	}

	loopStats.count++
	debugState.loops.set(key, loopStats)

	if (loopStats.count < loopLimit)
	{
		recordMIDIOutputForEchoGuard(output, type, note, source)
		return false
	}

	loopStats.suppressed++
	debugState.totals.suppressed++
	if (!loopStats.warned)
	{
		loopStats.warned = true
		debugState.totals.loopWarnings++
		logMIDIDebug("MIDI:Suppressing repeated outbound MIDI", {
			output: {
				id: portId,
				name: output?.name,
				manufacturer: output?.manufacturer
			},
			type,
			note,
			source,
			loopStats
		}, 'error')
	}

	return true
}

export const sendGuardedMIDIOutput = (output, method, note, options, source = 'unknown') => {
	if (!output?.[method])
	{
		return false
	}

	if (Array.isArray(note) && (method === 'playNote' || method === 'stopNote'))
	{
		const combed = method === 'playNote' ? combMIDIOutputNotes(output, note) : note
		if (!combed.length)
		{
			return false
		}
		let sentAny = false
		for (const entry of combed)
		{
			if (sendGuardedMIDIOutput(output, method, entry, options, source))
			{
				sentAny = true
			}
		}
		return sentAny
	}

	const debugState = getMIDIDebugState()
	const activeNoteKey = method === 'playNote' || method === 'stopNote' ?
		getActiveNoteKey(output, note, options) :
		null

	if (method === 'playNote')
	{
		const heldBy = getSourceOfNote(output, note)
		if (heldBy)
		{
			debugState.totals.suppressed++
			logMIDIDebug("MIDI:Note not sent back to the device that played it", {
				input: heldBy.name,
				output: output?.name,
				note
			}, 'info')
			return false
		}
	}

	if (method === 'stopNote')
	{
		const heldBy = getSourceOfNote(output, note)
		if (heldBy)
		{
			debugState.activeNotes.delete(activeNoteKey)
			debugState.totals.suppressed++
			logMIDIDebug("MIDI:Note-off not sent back to the device holding it", {
				input: heldBy.name,
				output: output?.name,
				note
			}, 'info')
			return false
		}
	}

	if (method === 'playNote' && debugState.activeNotes.has(activeNoteKey))
	{
		debugState.totals.suppressed++
		return false
	}

	if (method === 'stopNote' && !debugState.activeNotes.has(activeNoteKey))
	{
		debugState.totals.suppressed++
		return false
	}

	if (shouldSuppressMIDIOutput(output, method, note, source))
	{
		return false
	}
	dispatchMIDIActivity({ direction:'app', type:method, note, options, source })

	if (MIDI_REAL_TIME_OUTPUT_METHODS.has(method))
	{
		output[method](options)
	}else if (note === undefined && options === undefined){
		output[method]()
	}else if (options === undefined){
		output[method](note)
	}else{
		output[method](note, options)
	}
	dispatchMIDIActivity({ direction:'output', type:method, note, options, source, port:output?.name ?? output?.id })
	recordMIDIOutput(output,method,note,options)

	if (method === 'playNote')
	{
		debugState.activeNotes.set(activeNoteKey, {
			output,
			note,
			options,
			source,
			at: performance.now()
		})
	}else if (method === 'stopNote'){
		debugState.activeNotes.delete(activeNoteKey)
	}
	return true
}

export const stopActiveMIDIOutputNotes = (output, source = 'unknown', options = { release: 0 }) => {
	const debugState = getMIDIDebugState()
	const portId = getPortId(output)
	let stopped = 0

	for (const [activeNoteKey, activeNote] of Array.from(debugState.activeNotes.entries()))
	{
		if (!activeNoteKey.startsWith(`${portId}|`))
		{
			continue
		}

		const activeChannelOptions = activeNote.options?.channels === undefined ?
			(activeNote.options?.channel === undefined ? {} : { channel: activeNote.options.channel }) :
			{ channels: activeNote.options.channels }
		const stopOptions = { ...activeChannelOptions, ...options }
		if (sendGuardedMIDIOutput(output, 'stopNote', activeNote.note, stopOptions, source))
		{
			stopped++
		}
	}

	return stopped
}

export const stopAllActiveMIDIOutputNotes = (source = 'unknown', options = { release: 0 }) => {
	const debugState = getMIDIDebugState()
	const activeOutputs = new Set(
		Array.from(debugState.activeNotes.values())
			.map(activeNote => activeNote.output)
			.filter(Boolean)
	)
	let stopped = 0

	activeOutputs.forEach(output => {
		stopped += stopActiveMIDIOutputNotes(output, source, options)
	})

	return stopped
}
