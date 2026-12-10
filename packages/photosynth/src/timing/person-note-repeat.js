import { DEFAULT_CLOCK_DIVISIONS_PER_BAR } from './arpeggio.js'

// The clock cycles once per beat: its 24 divisions are pulses per quarter note.
// Every repetition rate counts retriggers per beat.
export const NOTE_REPEAT_PPQ = 24
export const DEFAULT_NOTE_REPEAT_TICKS = NOTE_REPEAT_PPQ
export const STRING_NOTE_REPEAT_TICKS = NOTE_REPEAT_PPQ / 2
export const SPEECH_NOTE_REPEAT_TICKS = NOTE_REPEAT_PPQ * 2

// Rates the mouth can step through, slowest first. Zero holds the note.
export const MOUTH_REPEAT_RATES = Object.freeze([0, 0.5, 1, 2, 3, 4, 6, 8])
// How far past a step boundary the mouth must move before the rate changes,
// as a fraction of one step, so a steady mouth does not flicker between rates.
const MOUTH_REPEAT_HYSTERESIS = 0.15

const LEGACY_FAST_REPEAT_FAMILIES = new Set(["Strings", "Ensemble"])
const LEGACY_CONTINUOUS_TYPES = new Set([
	"oscillator",
	"synthesizer",
	"worklet",
	"yoshimi",
	"web audio module 1",
	"web audio module 2"
])

const isInstrumentGroup = instrument => Boolean(instrument?.instruments?.length) && instrument.type !== "composite"

const getPlayableInstrument = instrument => {
	// Most voices are single instruments: only groups need cycle protection
	if (!isInstrumentGroup(instrument)) return instrument
	let playable = instrument
	const visited = new Set()
	while (isInstrumentGroup(playable) && !visited.has(playable))
	{
		visited.add(playable)
		playable = playable.instruments[0]
	}
	return playable ?? instrument
}

const isRateSet = value => value !== undefined && value !== null && value !== "" && value !== "template"

const toRate = value => {
	const rate = Number(value)
	return Number.isFinite(rate) && rate >= 0 ? rate : null
}

const rateToTicks = (rate, ticksPerBeat) => rate > 0 ? Math.max(1, ticksPerBeat / rate) : 0

// Compatibility for external/plain-object instruments which have not yet
// adopted the shared Instrument interface.
const getLegacyRepeatRate = instrument => {
	const instrumentType = instrument?.type ?? instrument?.name ?? ""
	const instrumentFamily = instrument?.instrumentFamily ?? instrument?.family ?? ""
	if (LEGACY_CONTINUOUS_TYPES.has(instrumentType)) return 0
	if (instrumentType === "speech") return NOTE_REPEAT_PPQ / SPEECH_NOTE_REPEAT_TICKS
	if (LEGACY_FAST_REPEAT_FAMILIES.has(instrumentFamily)) return NOTE_REPEAT_PPQ / STRING_NOTE_REPEAT_TICKS
	return NOTE_REPEAT_PPQ / DEFAULT_NOTE_REPEAT_TICKS
}

/**
 * The repeat rates (retriggers per beat) available to a person: `rate` when
 * the mouth only sets velocity, and up to `maxRate` when it also sets speed.
 */
export const getPersonRepeatRates = person => {
	const instrument = getPlayableInstrument(person?.activeInstrument)
	let rate
	let maxRate
	if (instrument && "repetitionRate" in instrument)
	{
		rate = toRate(instrument.repetitionRate) ?? 0
		maxRate = toRate(instrument.maxRepetitionRate) ?? rate
	}else{
		rate = maxRate = getLegacyRepeatRate(instrument)
	}

	const override = person?.options?.repetitionRate
	if (isRateSet(override) && toRate(override) !== null)
	{
		rate = toRate(override)
	}
	return { rate, maxRate:Math.max(rate, maxRate) }
}

/**
 * Pick a rate from the ladder between `rate` (mouth barely open) and
 * `maxRate` (mouth wide open). `previousRate` holds the current step until the
 * mouth moves clearly past the boundary to the next one.
 */
export const selectMouthRepeatRate = (rate, maxRate, position, previousRate) => {
	// The steps are `rate` followed by the sorted ladder rates above it, up to `maxRate`
	let first = 0
	while (first < MOUTH_REPEAT_RATES.length && !(MOUTH_REPEAT_RATES[first] > rate)) first++
	let end = first
	while (end < MOUTH_REPEAT_RATES.length && MOUTH_REPEAT_RATES[end] <= maxRate) end++
	const highestStep = end - first
	if (highestStep < 1) return rate
	const opening = Number.isFinite(position) ? Math.min(1, Math.max(0, position)) : 0
	const scaled = opening * highestStep
	let previousStep = -1
	if (previousRate === rate) previousStep = 0
	else
	{
		const ladderIndex = MOUTH_REPEAT_RATES.indexOf(previousRate)
		if (ladderIndex >= first && ladderIndex < end) previousStep = ladderIndex - first + 1
	}
	if (previousStep >= 0 && Math.abs(scaled - previousStep) < 0.5 + MOUTH_REPEAT_HYSTERESIS)
	{
		return previousRate
	}
	const step = Math.round(scaled)
	return step === 0 ? rate : MOUTH_REPEAT_RATES[first + step - 1]
}

/** The rate this person repeats at right now, in retriggers per beat. */
export const getPersonNoteRepeatRate = person => {
	const { rate, maxRate } = getPersonRepeatRates(person)
	if (person?.options?.mouthRepeatRate !== true || maxRate <= rate) return rate
	const selected = selectMouthRepeatRate(rate, maxRate, person.mouthCurvePosition, person.mouthRepeatRateStep)
	person.mouthRepeatRateStep = selected
	return selected
}

const getConfiguredNoteRepeatTicks = (person, ticksPerBeat) => {
	const ticksOverride = Number(person?.options?.noteRepeatTicks)
	if (!isRateSet(person?.options?.repetitionRate) && person?.options?.noteRepeatTicks != null && Number.isInteger(ticksOverride) && ticksOverride >= 0)
	{
		return ticksOverride
	}
	return rateToTicks(getPersonNoteRepeatRate(person), ticksPerBeat)
}

const limitTicksToNote = (ticks, instrument, note, tickDurationMs) => {
	const duration = instrument?.getNoteRepeatDuration?.(note?.noteNumber ?? note)
	return Number.isFinite(duration) && duration >= 0 ?
		Math.min(ticks, Math.max(1, Math.floor(duration * 1000 / tickDurationMs))) :
		ticks
}

export const getPersonNoteRepeatTicks = (person, ticksPerBeat = DEFAULT_CLOCK_DIVISIONS_PER_BAR, tickDurationMs) => {
	const ticks = getConfiguredNoteRepeatTicks(person, ticksPerBeat)
	if (ticks <= 0 || !(tickDurationMs > 0)) return ticks
	const instrument = getPlayableInstrument(person?.activeInstrument)
	// Sounds that fade out on their own need the silence between hits: only
	// sustaining voices are retriggered early so their samples overlap.
	if (instrument?.isOneShot === true || instrument?.playbackMode === "one-shot") return ticks
	const notes = person?.activeNotes?.get(person.noteNumber)
	if (notes == null) return limitTicksToNote(ticks, instrument, person?.noteNumber, tickDurationMs)
	let safeTicks = ticks
	for (const note of notes)
	{
		safeTicks = limitTicksToNote(safeTicks, instrument, note, tickDurationMs)
	}
	return safeTicks
}

const canPersonRepeat = person => person?.options?.autoRepeat === true &&
	person.singing === true &&
	person.noteVelocity > 0

/** Quantised repeats land on the beat grid: multiples of the repeat interval. */
export const isPersonNoteRepeatDue = (person, pulse, ticksPerBeat = DEFAULT_CLOCK_DIVISIONS_PER_BAR, tickDurationMs) => {
	if (!canPersonRepeat(person) || !Number.isInteger(pulse) || pulse < 0)
	{
		return false
	}

	const repeatTicks = getPersonNoteRepeatTicks(person, ticksPerBeat, tickDurationMs)
	return repeatTicks > 0 &&
		Math.floor(pulse / repeatTicks) > Math.floor((pulse - 1) / repeatTicks) &&
		person.lastNoteRepeatedTick !== pulse
}

export const getPersonNoteRepeatIntervalMs = (person, ticksPerBeat = DEFAULT_CLOCK_DIVISIONS_PER_BAR, tickDurationMs) =>
	tickDurationMs > 0 ? getPersonNoteRepeatTicks(person, ticksPerBeat, tickDurationMs) * tickDurationMs : 0

/**
 * Unquantised repeats run freely from the last hit, at the same speed as
 * quantised ones, and follow rate changes immediately.
 */
export const isPersonNoteRepeatDueAt = (person, now, ticksPerBeat = DEFAULT_CLOCK_DIVISIONS_PER_BAR, tickDurationMs) => {
	if (!canPersonRepeat(person) || !Number.isFinite(now)) return false
	const interval = getPersonNoteRepeatIntervalMs(person, ticksPerBeat, tickDurationMs)
	if (!(interval > 0)) return false
	const last = person.lastNoteRepeatedAt
	return !Number.isFinite(last) || now - last >= interval
}

/**
 * Record a free-running repeat. Advancing by whole intervals keeps the average
 * tempo steady even though checks only happen once per camera frame.
 */
export const markPersonNoteRepeatedAt = (person, now, ticksPerBeat = DEFAULT_CLOCK_DIVISIONS_PER_BAR, tickDurationMs) => {
	const last = person.lastNoteRepeatedAt
	const interval = getPersonNoteRepeatIntervalMs(person, ticksPerBeat, tickDurationMs)
	person.lastNoteRepeatedAt = Number.isFinite(last) && interval > 0 && now - last < interval * 2 ? last + interval : now
	return person.lastNoteRepeatedAt
}
