import instrumentData from "./general-midi-instruments.json"

export const PLAYBACK_MODE_ONE_SHOT = "one-shot"
export const PLAYBACK_MODE_CONTINUOUS = "continuous"

export const PLAY_MODE_CHORD = "chord"
export const PLAY_MODE_STRUM = "strum"
export const PLAY_MODE_ARPEGGIO = "arpeggio"
export const PLAY_MODE_HARP = "harp"
export const PLAY_MODE_SINGLE_NOTE = "single-note"
export const PLAY_MODES = Object.freeze([
	PLAY_MODE_CHORD,
	PLAY_MODE_STRUM,
	PLAY_MODE_ARPEGGIO,
	PLAY_MODE_HARP,
	PLAY_MODE_SINGLE_NOTE
])

const REQUIRED_FIELDS = [
	"program",
	"name",
	"location",
	"title",
	"group",
	"family",
	"playMode",
	"repetitionRate",
	"maxRepetitionRate",
	"synthRepetitionRate",
	"synthMaxRepetitionRate",
	"playbackMode",
	"oneShot",
	"continuous",
	"reverb",
	"lpf",
	"compressor"
]

const freezeEffect = effect => effect === false ? false : Object.freeze({ ...effect })

const validateInstrument = (instrument, index) => {
	if (!instrument || instrument.program !== index)
	{
		throw Error(`General MIDI instrument ${index} has an invalid program number`)
	}
	for (const field of REQUIRED_FIELDS)
	{
		if (!(field in instrument))
		{
			throw Error(`General MIDI instrument ${index} is missing ${field}`)
		}
	}
	if (!PLAY_MODES.includes(instrument.playMode))
	{
		throw Error(`General MIDI instrument ${index} has invalid playMode ${instrument.playMode}`)
	}
	if (![PLAYBACK_MODE_ONE_SHOT, PLAYBACK_MODE_CONTINUOUS].includes(instrument.playbackMode))
	{
		throw Error(`General MIDI instrument ${index} has invalid playbackMode ${instrument.playbackMode}`)
	}
	if (instrument.oneShot === instrument.continuous)
	{
		throw Error(`General MIDI instrument ${index} must be either one-shot or continuous`)
	}
	for (const [field, maxField] of [["repetitionRate", "maxRepetitionRate"], ["synthRepetitionRate", "synthMaxRepetitionRate"]])
	{
		if (!Number.isFinite(instrument[field]) || instrument[field] < 0)
		{
			throw Error(`General MIDI instrument ${index} has invalid ${field}`)
		}
		if (!Number.isFinite(instrument[maxField]) || instrument[maxField] < instrument[field])
		{
			throw Error(`General MIDI instrument ${index} has invalid ${maxField}`)
		}
	}
	return Object.freeze({
		...instrument,
		reverb:freezeEffect(instrument.reverb),
		lpf:freezeEffect(instrument.lpf),
		compressor:freezeEffect(instrument.compressor)
	})
}

if (!Array.isArray(instrumentData) || instrumentData.length !== 128)
{
	throw Error("The General MIDI instrument data file must contain 128 programs")
}

export const GENERAL_MIDI_INSTRUMENT_DATA = Object.freeze(instrumentData.map(validateInstrument))

const normaliseLookupKey = value => typeof value === "string" ? value.trim().toLowerCase() : value

const INSTRUMENT_DATA_BY_KEY = new Map()
GENERAL_MIDI_INSTRUMENT_DATA.forEach(instrument => {
	INSTRUMENT_DATA_BY_KEY.set(instrument.program, instrument)
	INSTRUMENT_DATA_BY_KEY.set(String(instrument.program), instrument)
	INSTRUMENT_DATA_BY_KEY.set(normaliseLookupKey(instrument.name), instrument)
	INSTRUMENT_DATA_BY_KEY.set(normaliseLookupKey(instrument.title), instrument)
	INSTRUMENT_DATA_BY_KEY.set(normaliseLookupKey(instrument.location), instrument)
	INSTRUMENT_DATA_BY_KEY.set(normaliseLookupKey(instrument.location.replace(/-mp3$/, "")), instrument)
})

export const getGeneralMIDIInstrumentData = preset => INSTRUMENT_DATA_BY_KEY.get(normaliseLookupKey(preset)) ?? null

// Rates count retriggers per beat; zero plays once and holds/releases normally.
export const getGeneralMIDIRepetitionRate = (preset, sampleBased = true) => {
	const data = getGeneralMIDIInstrumentData(preset)
	return (sampleBased ? data?.repetitionRate : data?.synthRepetitionRate) ?? 0
}

// The fastest rate an open mouth can reach when it also sets repeat speed.
export const getGeneralMIDIMaxRepetitionRate = (preset, sampleBased = true) => {
	const data = getGeneralMIDIInstrumentData(preset)
	return (sampleBased ? data?.maxRepetitionRate : data?.synthMaxRepetitionRate) ?? getGeneralMIDIRepetitionRate(preset, sampleBased)
}

export const getGeneralMIDIPlayMode = preset => getGeneralMIDIInstrumentData(preset)?.playMode ?? PLAY_MODE_CHORD

export default GENERAL_MIDI_INSTRUMENT_DATA
