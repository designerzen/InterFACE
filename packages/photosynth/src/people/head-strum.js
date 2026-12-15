import { clamp } from "../maths/maths.js"
import {
	chooseNoteNameUsingPercentage,
	convertNoteNameToMIDINoteNumber,
	getFriendlyNoteName,
	MIDI_NOTE_FRIENDLY_NAMES,
	MIDI_NOTE_NAMES,
	NOTES_BLACK,
	NOTES_WHITE
} from "../audio/tuning/notes.js"
import { getMusicalDetailsFromEmoji } from "../models/emoji-to-music.js"
import {
	normaliseHeadPitchForRange,
	normaliseHeadRollForRange,
	normaliseHeadYawForRange,
	resolveHeadNoteRangeDegrees,
	resolveHeadVerticalRangeDegrees
} from "./head-note-range.js"

export const STRUM_STRING_COUNT_AUTO = "auto"
export const MIN_STRUM_STRINGS = 6
export const MAX_STRUM_STRINGS = 12
export const DEFAULT_STRUM_STRINGS = STRUM_STRING_COUNT_AUTO

export const DEFAULT_STRUM_ROOT_CONTROLLER = "tonic"
export const STRUM_ROOT_CONTROLLER_OPTIONS = Object.freeze([
	Object.freeze(["tonic", "Fixed key"]),
	Object.freeze(["roll", "Head tilt (roll)"]),
	Object.freeze(["yaw", "Head turn (pan)"]),
	Object.freeze(["eyesHorizontal", "Eye position (left/right)"]),
	Object.freeze(["eyebrows", "Eyebrows"])
])

const STRUM_ROOT_CONTROLLER_VALUES = new Set(STRUM_ROOT_CONTROLLER_OPTIONS.map(([value]) => value))

export const STRUM_STRING_OPTIONS = Object.freeze([
	Object.freeze([STRUM_STRING_COUNT_AUTO, "Auto (match voices, 6–12)"]),
	...Array.from({ length: MAX_STRUM_STRINGS - MIN_STRUM_STRINGS + 1 }, (_, offset) => {
		const count = MIN_STRUM_STRINGS + offset
		return Object.freeze([count, `${count} strings`])
	})
])

const STRUM_CROSS_HYSTERESIS = 0.14
const STRUM_COOLDOWN_MS = 55
const STRUM_MIN_VELOCITY_RATIO = 0.32
const STRUM_SPEED_VELOCITY_GAIN = 0.16
const STRUM_PLUCK_DECAY_MS = 380

export const normaliseStrumRootController = value =>
	STRUM_ROOT_CONTROLLER_VALUES.has(value) ? value : DEFAULT_STRUM_ROOT_CONTROLLER

export const normaliseStrumStringsOption = value => {
	if (value === undefined || value === null || value === "" || value === STRUM_STRING_COUNT_AUTO)
	{
		return STRUM_STRING_COUNT_AUTO
	}
	const parsed = Number.parseInt(value, 10)
	if (!Number.isFinite(parsed))
	{
		return STRUM_STRING_COUNT_AUTO
	}
	return clamp(parsed, MIN_STRUM_STRINGS, MAX_STRUM_STRINGS)
}

export const resolveStrumStringCount = (optionValue = STRUM_STRING_COUNT_AUTO, voiceCount = 3) => {
	const normalised = normaliseStrumStringsOption(optionValue)
	if (normalised !== STRUM_STRING_COUNT_AUTO)
	{
		return normalised
	}
	const safeVoices = Number.isFinite(Number(voiceCount)) && Number(voiceCount) > 0 ? Number(voiceCount) : 3
	return clamp(Math.round(safeVoices * 2), MIN_STRUM_STRINGS, MAX_STRUM_STRINGS)
}

export const createHeadStrumState = () => ({
	previousCursor: null,
	cursor: 0.5,
	activeStringIndex: -1,
	lastDirection: 0,
	lastTime: null,
	lastPluckedAt: new Map(),
	ringingNotes: new Map(),
	pendingPlucks: [],
	strings: [],
	rootNoteNumber: 60
})

export const resetHeadStrumState = state => {
	if (!state) return createHeadStrumState()
	state.previousCursor = null
	state.cursor = 0.5
	state.activeStringIndex = -1
	state.lastDirection = 0
	state.lastTime = null
	state.lastPluckedAt.clear()
	state.ringingNotes.clear()
	state.pendingPlucks.length = 0
	return state
}

const readRootControllerAxis = (prediction = {}, controller = DEFAULT_STRUM_ROOT_CONTROLLER, options = {}) => {
	switch (controller)
	{
		case "roll":
			return normaliseHeadRollForRange(
				prediction,
				resolveHeadNoteRangeDegrees(options.headNoteRangeDegrees, options.headNoteRangeOverride)
			)
		case "yaw":
			return normaliseHeadYawForRange(
				prediction,
				resolveHeadNoteRangeDegrees(options.headNoteRangeDegrees, options.headNoteRangeOverride)
			)
		case "eyesHorizontal":
			return clamp((Number(prediction.eyesHorizontal ?? prediction.eyeDirection) || 0) * 1.4, -1, 1)
		case "eyebrows":
			return clamp(Number(prediction.eyebrows) || 0, -1, 1)
		default:
			return 0
	}
}

export const resolveStrumRootNoteNumber = ({
	prediction = {},
	options = {},
	leftFacingKeys = NOTES_BLACK,
	rightFacingKeys = NOTES_WHITE,
	midiRootNoteOverride = null
} = {}) => {
	if (Number.isFinite(midiRootNoteOverride))
	{
		return clamp(Math.round(midiRootNoteOverride), 0, 127)
	}
	const lowOctave = Math.min(Number(options.octaveLow ?? 2), Number(options.octaveHigh ?? 6))
	const highOctave = Math.max(Number(options.octaveLow ?? 2), Number(options.octaveHigh ?? 6))
	const baseOctave = clamp(Math.floor((lowOctave + highOctave) * 0.5) - 1, 0, 7)
	const controller = normaliseStrumRootController(options.strumRootController)

	if (controller === "tonic")
	{
		const tonicPitchClass = ((Math.round(Number(options.tonic) || 0) % 12) + 12) % 12
		return clamp((baseOctave + 1) * 12 + tonicPitchClass, 0, 127)
	}

	const axis = readRootControllerAxis(prediction, controller, options)
	const percentage = clamp((axis + 1) * 0.5, 0, 1)
	const isSharp = Boolean(prediction[options.sharpController ?? "isFacingRight"])
	const noteName = chooseNoteNameUsingPercentage(
		percentage,
		clamp(baseOctave, lowOctave, highOctave),
		isSharp,
		leftFacingKeys?.length ? leftFacingKeys : NOTES_BLACK,
		rightFacingKeys?.length ? rightFacingKeys : NOTES_WHITE
	)
	const midiNote = convertNoteNameToMIDINoteNumber(noteName)
	return Number.isFinite(midiNote) ? clamp(midiNote, 0, 127) : 48
}

/**
 * Build 6–12 ascending guitar-like strings voiced from the active expression mood.
 */
export const buildStrumStrings = ({
	rootNoteNumber = 48,
	emoticon = "😐",
	stringCount = MIN_STRUM_STRINGS,
	octaveLow = 2,
	octaveHigh = 6,
	options = {}
} = {}) => {
	const count = clamp(Math.round(Number(stringCount) || MIN_STRUM_STRINGS), MIN_STRUM_STRINGS, MAX_STRUM_STRINGS)
	const low = Math.min(Number(octaveLow ?? 2), Number(octaveHigh ?? 6))
	const high = Math.max(Number(octaveLow ?? 2), Number(octaveHigh ?? 6))
	const minMidi = clamp((low + 1) * 12, 0, 115)
	const maxMidi = clamp((high + 2) * 12 - 1, minMidi + 11, 127)
	const safeRoot = clamp(Math.round(Number(rootNoteNumber) || 48), minMidi, maxMidi)

	const rawChord = getMusicalDetailsFromEmoji(safeRoot, emoticon, true, options) ?? []
	const chordNoteNumbers = Array.from(new Set(
		rawChord
			.map(note => typeof note === "number" ? note : note?.noteNumber)
			.filter(Number.isFinite)
	)).sort((a, b) => a - b)

	const baseNotes = chordNoteNumbers.length ? chordNoteNumbers : [safeRoot, safeRoot + 4, safeRoot + 7]
	const root = baseNotes[0]
	const intervals = baseNotes.length > 1 ?
		Array.from(new Set(baseNotes.map(note => ((note - root) % 12 + 12) % 12))).sort((a, b) => a - b) :
		[0, 7]

	// Anchor the lowest string so the full span fits comfortably inside the configured octave range.
	const estimatedOctaveSpan = Math.ceil(count / Math.max(intervals.length, 1))
	const maxStartMidi = Math.max(minMidi, maxMidi - estimatedOctaveSpan * 12)
	let startMidi = clamp(root, minMidi, maxStartMidi)

	const noteNumbers = []
	const seen = new Set()
	for (let octaveOffset = 0; noteNumbers.length < count && octaveOffset <= 8; octaveOffset++)
	{
		for (const interval of intervals)
		{
			if (noteNumbers.length >= count) break
			const candidate = startMidi + octaveOffset * 12 + interval
			if (candidate < 0 || candidate > 127) continue
			if (candidate > maxMidi && noteNumbers.length >= MIN_STRUM_STRINGS) continue
			if (!seen.has(candidate))
			{
				seen.add(candidate)
				noteNumbers.push(candidate)
			}
		}
	}

	// If the octave range was very tight, extend below or above so we always supply the requested string count.
	for (let step = 1; noteNumbers.length < count && step <= 24; step++)
	{
		const higher = (noteNumbers[noteNumbers.length - 1] ?? startMidi) + 12
		if (higher <= 127 && !seen.has(higher))
		{
			seen.add(higher)
			noteNumbers.push(higher)
			continue
		}
		const lower = (noteNumbers[0] ?? startMidi) - 12
		if (lower >= 0 && !seen.has(lower))
		{
			seen.add(lower)
			noteNumbers.unshift(lower)
		}
	}

	return noteNumbers
		.sort((a, b) => a - b)
		.slice(0, count)
		.map((noteNumber, index) => {
			const noteName = MIDI_NOTE_NAMES[noteNumber] ?? `C${Math.floor(noteNumber / 12) - 1}`
			return {
				index,
				noteNumber,
				noteName,
				friendlyName: MIDI_NOTE_FRIENDLY_NAMES[noteNumber] ?? getFriendlyNoteName(noteName)
			}
		})
}

const computePluckVelocity = ({ speed, maximumAmplitude = 0.6 }) => {
	const safeMax = Number.isFinite(Number(maximumAmplitude)) ? clamp(Number(maximumAmplitude), 0, 1) : 0.6
	const safeSpeed = Number.isFinite(speed) ? Math.abs(speed) : 0
	const intensity = clamp(STRUM_MIN_VELOCITY_RATIO + safeSpeed * STRUM_SPEED_VELOCITY_GAIN, STRUM_MIN_VELOCITY_RATIO, 1)
	return clamp(intensity * safeMax, 0, 1)
}

export const buildHeadStrumHud = (state, time = 0) => {
	const strings = state?.strings ?? []
	const count = strings.length
	const cursor = clamp(Number(state?.cursor ?? 0.5), 0, 1)
	const activeIndex = state?.activeStringIndex ?? -1

	return {
		noteArc: { visible: false },
		sideRail: {
			kind: "strings",
			cursor,
			activeIndex,
			direction: state?.lastDirection ?? 0,
			strings: strings.map(string => {
				const lastPluckedAt = state?.lastPluckedAt?.get(string.index)
				const elapsed = Number.isFinite(lastPluckedAt) ? Math.max(0, time - lastPluckedAt) : Infinity
				const energy = elapsed < STRUM_PLUCK_DECAY_MS ? 1 - elapsed / STRUM_PLUCK_DECAY_MS : 0
				return {
					index: string.index,
					noteNumber: string.noteNumber,
					noteName: string.noteName,
					friendlyName: string.friendlyName,
					active: string.index === activeIndex,
					ringing: state?.ringingNotes?.has(string.index) ?? false,
					energy
				}
			}),
			count
		}
	}
}

export const flushHeadStrumQueue = (state, time = 0) => {
	if (!state?.pendingPlucks?.length)
	{
		return { plucks: [], events: [] }
	}
	const plucks = state.pendingPlucks.splice(0, state.pendingPlucks.length)
	const events = plucks.map(pluck => {
		const alreadyRinging = state.ringingNotes.get(pluck.stringIndex) === pluck.noteNumber
		state.ringingNotes.set(pluck.stringIndex, pluck.noteNumber)
		state.lastPluckedAt.set(pluck.stringIndex, time)
		return {
			type: alreadyRinging ? "retrigger" : "noteOn",
			note: pluck.noteNumber,
			noteName: pluck.noteName,
			velocity: pluck.velocity,
			voiceIndex: pluck.stringIndex,
			stringIndex: pluck.stringIndex,
			direction: pluck.direction,
			time
		}
	})
	return { plucks, events }
}

/**
 * Evaluate one frame of Head Nod Strum.
 * Sweeping vertical head pitch across string positions plucks each crossed string;
 * nodding speed sets pluck velocity and facial expression determines the string notes.
 */
export const evaluateHeadStrum = ({
	prediction = {},
	motion = null,
	emoticon = "😐",
	options = {},
	leftFacingKeys = NOTES_BLACK,
	rightFacingKeys = NOTES_WHITE,
	voiceCount = 3,
	midiRootNoteOverride = null,
	time = 0,
	state = createHeadStrumState(),
	quantiseActive = false
} = {}) => {
	const verticalRange = resolveHeadVerticalRangeDegrees(
		options.headVerticalRangeDegrees,
		options.headVerticalRangeOverride
	)
	const pitchAxis = normaliseHeadPitchForRange(prediction, verticalRange, options.headVerticalOffsetDegrees)
	const cursor = clamp((pitchAxis + 1) * 0.5, 0, 1)

	const stringCount = resolveStrumStringCount(options.strumStrings, voiceCount)
	const rootNoteNumber = resolveStrumRootNoteNumber({
		prediction,
		options,
		leftFacingKeys,
		rightFacingKeys,
		midiRootNoteOverride
	})
	const strings = buildStrumStrings({
		rootNoteNumber,
		emoticon,
		stringCount,
		octaveLow: options.octaveLow ?? 2,
		octaveHigh: options.octaveHigh ?? 6,
		options
	})

	state.strings = strings
	state.rootNoteNumber = rootNoteNumber
	state.cursor = cursor

	const maxIndex = Math.max(0, strings.length - 1)
	const currentPos = cursor * maxIndex
	const activeStringIndex = strings.length ? clamp(Math.round(currentPos), 0, maxIndex) : -1
	state.activeStringIndex = activeStringIndex

	const previousCursor = state.previousCursor
	const dtSeconds = Number.isFinite(state.lastTime) && time > state.lastTime ? (time - state.lastTime) / 1000 : 0
	state.previousCursor = cursor
	state.lastTime = time

	const crossedIndices = []
	let direction = 0

	if (previousCursor !== null && strings.length > 0)
	{
		const prevPos = previousCursor * maxIndex
		const travel = currentPos - prevPos
		if (travel > 0)
		{
			direction = 1
			for (let index = 0; index < strings.length; index++)
			{
				const threshold = index + STRUM_CROSS_HYSTERESIS
				const boundary = Math.min(maxIndex, threshold)
				if (prevPos < boundary && currentPos >= boundary)
				{
					crossedIndices.push(index)
				}
			}
			// Also catch reaching the top string cleanly when starting below it.
			if (prevPos < maxIndex - STRUM_CROSS_HYSTERESIS && currentPos >= maxIndex - 0.02 && !crossedIndices.includes(maxIndex))
			{
				crossedIndices.push(maxIndex)
			}
		}
		else if (travel < 0)
		{
			direction = -1
			for (let index = strings.length - 1; index >= 0; index--)
			{
				const threshold = index - STRUM_CROSS_HYSTERESIS
				const boundary = Math.max(0, threshold)
				if (prevPos > boundary && currentPos <= boundary)
				{
					crossedIndices.push(index)
				}
			}
			// Also catch reaching the bottom string cleanly when starting above it.
			if (prevPos > STRUM_CROSS_HYSTERESIS && currentPos <= 0.02 && !crossedIndices.includes(0))
			{
				crossedIndices.push(0)
			}
		}
	}

	if (direction !== 0)
	{
		state.lastDirection = direction
	}

	const fallbackSpeed = dtSeconds > 0 ? Math.abs(cursor - (previousCursor ?? cursor)) * 2 / dtSeconds : 0
	const pitchSpeed = motion?.tracked && Number.isFinite(motion.pitch?.speed) ?
		motion.pitch.speed :
		fallbackSpeed
	const velocity = computePluckVelocity({
		speed: pitchSpeed,
		maximumAmplitude: options.maximumAmplitude ?? 0.6
	})

	const plucks = []
	for (const stringIndex of crossedIndices)
	{
		const lastPluckedAt = state.lastPluckedAt.get(stringIndex)
		if (Number.isFinite(lastPluckedAt) && time - lastPluckedAt < STRUM_COOLDOWN_MS)
		{
			continue
		}
		const string = strings[stringIndex]
		if (!string) continue
		plucks.push({
			stringIndex,
			noteNumber: string.noteNumber,
			noteName: string.noteName,
			friendlyName: string.friendlyName,
			velocity,
			direction,
			time
		})
	}

	const shouldQueue = Boolean(options.strumQuantise) && Boolean(quantiseActive)
	const events = []

	if (shouldQueue)
	{
		for (const pluck of plucks)
		{
			const existingIndex = state.pendingPlucks.findIndex(item => item.stringIndex === pluck.stringIndex)
			if (existingIndex >= 0)
			{
				state.pendingPlucks[existingIndex] = pluck
			}
			else
			{
				state.pendingPlucks.push(pluck)
			}
		}
	}
	else
	{
		for (const pluck of plucks)
		{
			const alreadyRinging = state.ringingNotes.get(pluck.stringIndex) === pluck.noteNumber
			state.ringingNotes.set(pluck.stringIndex, pluck.noteNumber)
			state.lastPluckedAt.set(pluck.stringIndex, time)
			events.push({
				type: alreadyRinging ? "retrigger" : "noteOn",
				note: pluck.noteNumber,
				noteName: pluck.noteName,
				velocity: pluck.velocity,
				voiceIndex: pluck.stringIndex,
				stringIndex: pluck.stringIndex,
				direction: pluck.direction,
				time
			})
		}
	}

	const activeString = strings[activeStringIndex] ?? strings[0]
	const lastPluck = plucks[plucks.length - 1] ?? null
	const focusString = lastPluck ? strings[lastPluck.stringIndex] : activeString
	const activeNoteNumbers = Array.from(new Set(state.ringingNotes.values())).filter(Number.isFinite)
	const previewNoteNumbers = strings.map(string => string.noteNumber)

	return {
		strings,
		cursor,
		pitchAxis,
		activeStringIndex,
		direction,
		velocity,
		plucks,
		events,
		queuedCount: state.pendingPlucks.length,
		rootNoteNumber,
		focusString,
		activeNoteNumbers,
		previewNoteNumbers,
		hud: buildHeadStrumHud(state, time)
	}
}
