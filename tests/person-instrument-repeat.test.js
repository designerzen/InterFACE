import { updateInstrumentWithPerson } from '../source/audio/instrumentMediators/mediator.person-instrument.js'
import ChordInstrument from '../source/audio/instruments/chord.instrument.js'
import { STATE_INSTRUMENT_ATTACK, STATE_INSTRUMENT_PITCH_BEND, STATE_INSTRUMENT_SUSTAIN } from '../source/people/person-states.js'
import { INSTRUMENT_TYPE_CHORD } from '../source/audio/instrument-list.js'
import { EMOJI_FLUSHED, EMOJI_SMILING_SLIGHTLY, EMOJI_WAIL } from '../source/models/emoji.js'
import { getPersonNoteRepeatTicks, getPersonRepeatRates, isPersonNoteRepeatDue, isPersonNoteRepeatDueAt, markPersonNoteRepeatedAt, selectMouthRepeatRate } from '../source/timing/person-note-repeat.js'
import { GENERAL_MIDI_INSTRUMENT_DATA } from '../source/audio/general-midi-instruments.data.js'
import EngineInstrument from '../source/audio/instruments/instrument.engine.js'
import CompositeInstrument from '../source/audio/instruments/instrument.composite.js'

const createSustainingPerson = (state = STATE_INSTRUMENT_SUSTAIN) => ({
	state,
	singing:true,
	noteVelocity:0.8,
	noteNumber:60,
	activeNotes:new Map([[60, [{noteNumber:60}, {noteNumber:64}, {noteNumber:67}]]])
})

test.each([0, 0.5, 1, 2, 3, 4, 6, 8])('schedules %s retriggers per beat', repetitionRate => {
	const person = {
		activeInstrument:{ repetitionRate }, options:{ autoRepeat:true }, singing:true, noteVelocity:0.8
	}
	for (const ticksPerBeat of [24, 96])
	{
		const pulses = Array.from({length:ticksPerBeat * 2}, (_, pulse) => pulse)
		expect(pulses.filter(pulse => isPersonNoteRepeatDue(person, pulse, ticksPerBeat))).toHaveLength(repetitionRate * 2)
	}
})

test('all GM templates produce the configured number of retriggers', () => {
	for (const instrument of GENERAL_MIDI_INSTRUMENT_DATA)
	{
		const person = { activeInstrument:instrument, options:{autoRepeat:true}, singing:true, noteVelocity:0.8 }
		expect(Array.from({length:96}, (_, pulse) => pulse).filter(pulse => isPersonNoteRepeatDue(person, pulse, 96))).toHaveLength(instrument.repetitionRate)
	}
})

test('larger rates shorten intervals and zero overrides a repeating template', () => {
	const person = {activeInstrument:{repetitionRate:4}, options:{repetitionRate:8}}
	expect(getPersonNoteRepeatTicks(person, 96)).toBe(12)
	person.options.repetitionRate = 16
	expect(getPersonNoteRepeatTicks(person, 96)).toBe(6)
	person.options.repetitionRate = 0
	expect(getPersonNoteRepeatTicks(person, 96)).toBe(0)
	person.options = {noteRepeatTicks:0}
	expect(getPersonNoteRepeatTicks(person)).toBe(0)
})

test('engine templates follow program and renderer changes', () => {
	const instrument = Object.create(EngineInstrument.prototype)
	instrument.program = 40
	instrument.host = {engine:'fm'}
	expect(instrument.repetitionRate).toBe(0)
	expect(instrument.maxRepetitionRate).toBe(8)
	instrument.program = 0
	expect(instrument.repetitionRate).toBe(1)
	expect(instrument.maxRepetitionRate).toBe(4)
	instrument.program = 40
	instrument.host.backend = {repetitionRate:() => 8}
	expect(instrument.repetitionRate).toBe(8)
})

test('composite strings repeat samples and hold synthesized voices inside a chord', () => {
	const instrument = Object.create(CompositeInstrument.prototype)
	instrument.type = 'composite'
	instrument.activePresetProgram = 40
	instrument.instruments = [{type:'sample'}]
	const person = {activeInstrument:{type:INSTRUMENT_TYPE_CHORD, instruments:[instrument]}}
	expect(getPersonNoteRepeatTicks(person, 96)).toBe(48)
	instrument.instruments = [{type:'oscillator'}]
	expect(getPersonNoteRepeatTicks(person, 96)).toBe(0)
})

test('fading one-shot samples keep the gap between hits instead of repeating early', () => {
	const instrument = {repetitionRate:1, playbackMode:'one-shot', getNoteRepeatDuration:() => 0.2}
	const person = {activeInstrument:instrument, options:{}, noteNumber:60, activeNotes:new Map([[60, [60]]])}
	expect(getPersonNoteRepeatTicks(person, 24, 25)).toBe(24)
})

test('short samples repeat before their recorded sound runs out, including chord tones', () => {
	const instrument = {repetitionRate:2, getNoteRepeatDuration:note => note === 64 ? 0.26 : 0.96}
	const person = {activeInstrument:instrument, options:{}, noteNumber:60, activeNotes:new Map([[60, [{noteNumber:60}, {noteNumber:64}]]])}
	expect(getPersonNoteRepeatTicks(person, 24, 100)).toBe(2)
	person.options.repetitionRate = 0
	expect(getPersonNoteRepeatTicks(person, 24, 100)).toBe(0)
})

test('engine retriggers a held sample without releasing its logical note', async () => {
	const instrument = Object.create(EngineInstrument.prototype)
	instrument.available = true
	instrument.activeNotes = new Map([[60, 0.8]])
	instrument.host = {switching:false, backend:{retrigger:jest.fn(() => true), noteOff:jest.fn(), noteOn:jest.fn()}}
	await instrument.retrigger(60, 0.8)
	expect(instrument.host.backend.retrigger).toHaveBeenCalledWith(instrument, 60, 0.8)
	expect(instrument.host.backend.noteOff).not.toHaveBeenCalled()
	expect(instrument.activeNotes.has(60)).toBe(true)
})

test.each([
	['sample', 'Piano', 24],
	['sample', 'Strings', 12],
	['sample', 'Ensemble', 12],
	['oscillator', undefined, 0],
	['speech', undefined, 48]
])('uses a 24 PPQ mouth-repeat policy for %s/%s voices', (type, instrumentFamily, expectedTicks) => {
	const person = {
		activeInstrument:{
			type:INSTRUMENT_TYPE_CHORD,
			instruments:[{ type, instrumentFamily }]
		},
		options:{}
	}

	expect(getPersonNoteRepeatTicks(person)).toBe(expectedTicks)
})

test('repeats an open mouth on its quantised pulse', () => {
	const person = {
		activeInstrument:{ type:'sample', instrumentFamily:'Piano' },
		options:{ autoRepeat:true },
		singing:true,
		noteVelocity:0.8,
		lastNoteRepeatedTick:12
	}

	expect(isPersonNoteRepeatDue(person, 23)).toBe(false)
	expect(isPersonNoteRepeatDue(person, 24)).toBe(true)
	person.lastNoteRepeatedTick = 24
	expect(isPersonNoteRepeatDue(person, 24)).toBe(false)
})

test('honours an explicit pulse-count override', () => {
	const person = {
		activeInstrument:{ type:'sample' },
		options:{ autoRepeat:true, noteRepeatTicks:3 },
		singing:true,
		noteVelocity:0.8
	}

	expect(getPersonNoteRepeatTicks(person)).toBe(3)
	expect(isPersonNoteRepeatDue(person, 2)).toBe(false)
	expect(isPersonNoteRepeatDue(person, 3)).toBe(true)
})

test('never repeats an oscillator while its note remains held', () => {
	const person = {
		activeInstrument:{ type:'oscillator' },
		options:{ autoRepeat:true },
		singing:true,
		noteVelocity:0.8
	}

	expect(isPersonNoteRepeatDue(person, 24)).toBe(false)
})

test('does not retrigger sustained notes without a repeat tick', () => {
	const person = createSustainingPerson()
	const instrument = {
		type:INSTRUMENT_TYPE_CHORD,
		chordOn:jest.fn(),
		chordRetrigger:jest.fn()
	}

	const output = updateInstrumentWithPerson(instrument, person, true, false)

	expect(output).toEqual([{noteNumber:60}, {noteNumber:64}, {noteNumber:67}])
	expect(instrument.chordOn).not.toHaveBeenCalled()
	expect(instrument.chordRetrigger).not.toHaveBeenCalled()
})

test('retrigger sustained chord notes when a repeat tick is supplied', () => {
	const person = createSustainingPerson(STATE_INSTRUMENT_PITCH_BEND)
	const instrument = {
		type:INSTRUMENT_TYPE_CHORD,
		chordOn:jest.fn(),
		chordRetrigger:jest.fn()
	}

	const output = updateInstrumentWithPerson(instrument, person, true, true)

	expect(output).toEqual([{noteNumber:60}, {noteNumber:64}, {noteNumber:67}])
	expect(instrument.chordRetrigger).toHaveBeenCalledWith(output, 0.8)
	expect(instrument.chordOn).not.toHaveBeenCalled()
})

test('retrigger sustained monophonic notes when a repeat tick is supplied', () => {
	const person = {
		state:STATE_INSTRUMENT_SUSTAIN,
		singing:true,
		noteVelocity:0.5,
		noteNumber:62,
		activeNotes:new Map([[62, [62]]])
	}
	const instrument = {
		type:'sample',
		noteOn:jest.fn(),
		retrigger:jest.fn()
	}

	const output = updateInstrumentWithPerson(instrument, person, true, true)

	expect(output).toEqual([62])
	expect(instrument.retrigger).toHaveBeenCalledWith(62, 0.5)
	expect(instrument.noteOn).not.toHaveBeenCalled()
})

test('chord retrigger delegates to the playable voice without releasing the held chord', async () => {
	const context = {
		createGain:jest.fn(() => ({ disconnect:jest.fn() }))
	}
	const instrument = new ChordInstrument(context)
	const voice = {
		retrigger:jest.fn(() => true),
		noteOn:jest.fn(),
		noteOff:jest.fn()
	}
	instrument.instruments = [voice]
	instrument.activeNotes.set(60, 0.8)

	await instrument.chordRetrigger([{ noteNumber:60 }], 0.8)

	expect(voice.retrigger).toHaveBeenCalledWith(60, 0.8)
	expect(voice.noteOff).not.toHaveBeenCalled()
	expect(instrument.activeNotes.has(60)).toBe(true)
})

test.each([
	[EMOJI_FLUSHED, [60, 65, 67, 70]],
	[EMOJI_WAIL, [60, 63, 74, 77, 81]]
])('turns the detected facial expression %s into its emotional chord voicing', (playingEmoticon, expectedNotes) => {
	const person = {
		state:STATE_INSTRUMENT_ATTACK,
		playingEmoticon,
		options:{},
		noteVelocity:0.8,
		noteNumber:60,
		activeNotes:new Map()
	}
	const instrument = {
		type:INSTRUMENT_TYPE_CHORD,
		allNotesOff:jest.fn(),
		chordOn:jest.fn()
	}

	const output = updateInstrumentWithPerson(instrument, person)

	expect(output.map(note => note.noteNumber)).toEqual(expectedNotes)
	expect(instrument.chordOn).toHaveBeenCalledWith(output, 0.8)
})

test('uses the previous played chord to choose a smoother emotional alternative', () => {
	const previousChord = [{noteNumber:60}, {noteNumber:64}, {noteNumber:67}, {noteNumber:71}]
	const person = {
		state:STATE_INSTRUMENT_ATTACK,
		playingEmoticon:EMOJI_SMILING_SLIGHTLY,
		options:{},
		noteVelocity:0.8,
		noteNumber:60,
		lastNoteNumber:59,
		activeNotes:new Map([[59, previousChord]])
	}
	const instrument = {
		type:INSTRUMENT_TYPE_CHORD,
		allNotesOff:jest.fn(),
		chordOn:jest.fn()
	}

	const output = updateInstrumentWithPerson(instrument, person)

	expect(output.map(note => note.noteNumber)).toEqual([60, 64, 67])
})

test('arpeggio gate releases the sounding chord note before the next trigger', async () => {
	jest.useFakeTimers()
	const context = {
		createGain:jest.fn(() => ({
			disconnect:jest.fn()
		}))
	}
	const instrument = new ChordInstrument(context)
	const voice = {
		noteOn:jest.fn(),
		noteOff:jest.fn()
	}
	instrument.instruments = [voice]
	instrument.arpeggiate = true
	instrument.setArpeggioGate(120)

	await instrument.chordOn([{noteNumber:60}, {noteNumber:64}], 0.7)

	expect(voice.noteOn).toHaveBeenCalledWith(60, 0.7)
	expect(voice.noteOff).not.toHaveBeenCalled()

	jest.advanceTimersByTime(119)
	expect(voice.noteOff).not.toHaveBeenCalled()

	jest.advanceTimersByTime(1)
	expect(voice.noteOff).toHaveBeenCalledWith(60, 0.7)

	jest.useRealTimers()
})

test('configured arpeggio variation climbs through the chord over multiple octaves', async () => {
	const context = {
		createGain:jest.fn(() => ({
			disconnect:jest.fn()
		}))
	}
	const instrument = new ChordInstrument(context)
	const voice = {
		noteOn:jest.fn(),
		noteOff:jest.fn()
	}
	instrument.instruments = [voice]
	instrument.configureArpeggio({ octaveSpan:4, clockStep:3 })
	const chord = [{noteNumber:60}, {noteNumber:64}, {noteNumber:67}]

	await instrument.chordOn(chord, 0.8)
	await instrument.chordOn(chord, 0.8)
	await instrument.chordOn(chord, 0.8)
	await instrument.chordOn(chord, 0.8)

	expect(voice.noteOn.mock.calls.map(([noteNumber]) => noteNumber)).toEqual([60, 64, 67, 72])
	expect(instrument.getArpeggioSequence(chord)).toHaveLength(12)
})

test('single-note play mode uses the chord instrument as a monophonic voice', () => {
	const person = {
		state:STATE_INSTRUMENT_ATTACK,
		playingEmoticon:EMOJI_SMILING_SLIGHTLY,
		options:{},
		noteVelocity:0.8,
		noteNumber:60,
		lastNoteNumber:-1,
		activeNotes:new Map()
	}
	const instrument = {
		type:INSTRUMENT_TYPE_CHORD,
		playsChords:false,
		allNotesOff:jest.fn(),
		chordOn:jest.fn(),
		noteOn:jest.fn(),
		noteOff:jest.fn()
	}

	const output = updateInstrumentWithPerson(instrument, person)

	expect(output).toEqual([60])
	expect(instrument.noteOn).toHaveBeenCalledWith(60, 0.8)
	expect(instrument.chordOn).not.toHaveBeenCalled()
})

 test('engine chord releases use note-off envelopes instead of emergency panic', async () => {
	const instrument = Object.create(EngineInstrument.prototype)
	instrument.activeNotes = new Map([[60, 0.8], [64, 0.8]])
	instrument.host = {switching:false, backend:{noteOff:jest.fn(), panic:jest.fn()}}
	await instrument.allNotesOff()
	expect(instrument.host.backend.noteOff).toHaveBeenCalledWith(instrument, 60)
	expect(instrument.host.backend.noteOff).toHaveBeenCalledWith(instrument, 64)
	expect(instrument.host.backend.panic).not.toHaveBeenCalled()
	expect(instrument.activeNotes.size).toBe(0)
	await instrument.allSoundOff()
	expect(instrument.host.backend.panic).toHaveBeenCalledWith(instrument)
})

test('the mouth only sets repeat speed when the player turns it on', () => {
	const person = {activeInstrument:{repetitionRate:1, maxRepetitionRate:4}, options:{}, mouthCurvePosition:1}
	expect(getPersonNoteRepeatTicks(person, 24)).toBe(24)
	person.options.mouthRepeatRate = true
	expect(getPersonNoteRepeatTicks(person, 24)).toBe(6)
	person.mouthCurvePosition = 0
	expect(getPersonNoteRepeatTicks(person, 24)).toBe(24)
})

test('a fixed per-player rate becomes the slowest step of the mouth ladder', () => {
	const person = {activeInstrument:{repetitionRate:1, maxRepetitionRate:4}, options:{repetitionRate:2}}
	expect(getPersonRepeatRates(person)).toEqual({rate:2, maxRate:4})
	person.options.repetitionRate = 6
	expect(getPersonRepeatRates(person)).toEqual({rate:6, maxRate:6})
})

test('mouth rate steps from hold up to the maximum with hysteresis', () => {
	// Ladder: 0, 0.5, 1, 2
	expect(selectMouthRepeatRate(0, 2, 0)).toBe(0)
	expect(selectMouthRepeatRate(0, 2, 1)).toBe(2)
	expect(selectMouthRepeatRate(0, 2, 0.5)).toBe(1)
	// Just past the 1/2 boundary (scaled 2.55) stays on 1 until clearly past it
	expect(selectMouthRepeatRate(0, 2, 0.85, 1)).toBe(1)
	expect(selectMouthRepeatRate(0, 2, 0.9, 1)).toBe(2)
	expect(selectMouthRepeatRate(0, 2, 0.8, 2)).toBe(2)
	expect(selectMouthRepeatRate(1, 1, 1)).toBe(1)
})

test('quantised mouth-rate changes stay on the beat grid', () => {
	const person = {activeInstrument:{repetitionRate:1, maxRepetitionRate:4}, options:{autoRepeat:true, mouthRepeatRate:true}, singing:true, noteVelocity:0.8, mouthCurvePosition:0}
	expect(isPersonNoteRepeatDue(person, 6, 24)).toBe(false)
	person.mouthCurvePosition = 1
	expect(isPersonNoteRepeatDue(person, 6, 24)).toBe(true)
	expect(isPersonNoteRepeatDue(person, 7, 24)).toBe(false)
})

test('free play repeats run from the last hit at the quantised speed', () => {
	const person = {activeInstrument:{repetitionRate:2}, options:{autoRepeat:true}, singing:true, noteVelocity:0.8, lastNoteRepeatedAt:1000}
	// 24 ticks of 25 ms is one 600 ms beat: two repeats per beat is every 300 ms
	expect(isPersonNoteRepeatDueAt(person, 1299, 24, 25)).toBe(false)
	expect(isPersonNoteRepeatDueAt(person, 1310, 24, 25)).toBe(true)
	// Frame lateness does not slow the tempo down
	expect(markPersonNoteRepeatedAt(person, 1310, 24, 25)).toBe(1300)
	// After a long pause the timer restarts from now
	expect(markPersonNoteRepeatedAt(person, 5000, 24, 25)).toBe(5000)
	person.singing = false
	expect(isPersonNoteRepeatDueAt(person, 9000, 24, 25)).toBe(false)
})

test('free play never repeats a held synth voice', () => {
	const person = {activeInstrument:{type:'oscillator'}, options:{autoRepeat:true}, singing:true, noteVelocity:0.8}
	expect(isPersonNoteRepeatDueAt(person, 10000, 24, 25)).toBe(false)
})
