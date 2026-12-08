jest.mock('../source/audio/instrument-factory.js', () => ({ createInstrumentFromData:jest.fn() }))
jest.mock('../source/audio/sound-font-instruments.js', () => ({
	INSTRUMENT_PACKS:['OpenGM24'],
	createInstruments:() => ({}),
	getGeneralMIDIInstrumentNames:() => ['acoustic_grand_piano'],
	getGeneralMIDIInstrumentFolders:() => ['acoustic_grand_piano-mp3'],
	getInstrumentTitle:() => 'Instrument'
}))
jest.mock('../source/dom/person-report-dialog.js', () => ({ openPersonReportDialog:jest.fn() }))

import { readFileSync } from 'node:fs'
import ChordInstrument, {
	DEFAULT_STRUM_SPREAD_MS,
	STRUM_PLAY_MODE,
	STRUM_UPSTROKE_VELOCITY_SCALE
} from '../source/audio/instruments/chord.instrument.js'
import CompositeInstrument from '../source/audio/instruments/instrument.composite.js'
import EngineInstrument from '../source/audio/instruments/instrument.engine.js'
import SoundFontInstrument from '../source/audio/instruments/instrument.soundfont.js'
import SynthesizerInstrument from '../source/audio/instruments/instrument.synthesizer.js'
import { GENERAL_MIDI_INSTRUMENT_DATA } from '../source/audio/general-midi-instruments.data.js'
import { populateInstrumentPanel } from '../source/dom/ui.panel-instruments.js'
import Person, {
	EVENT_USER_MODE_CHANGED,
	PERSON_TYPE_ARPEGGIO,
	PERSON_TYPE_ARPEGGIO_CIRCLE_OF_FIFTHS,
	PERSON_TYPE_CHROMATIC,
	PERSON_TYPE_HARP,
	PERSON_TYPE_HARP_CIRCLE_OF_FIFTHS,
	PERSON_TYPE_SYMPATHETIC_SYNTH_CIRCLE_OF_FIFTHS
} from '../source/people/person.js'
import { PersonManager } from '../source/people/person-manager.js'
import { DEFAULT_PERSON_OPTIONS, PLAY_MODE_AUTO } from '../source/settings/options.people.js'
import { exportPersonQueryOptions } from '../source/people/person.query.js'

// Helper using real Person instance via minimal DOM scaffold so private fields work
const createRealPerson = (index = 0, options = {}) => {
	const id = `person-${['a', 'b', 'c', 'd'][index] ?? 'a'}`
	document.body.innerHTML = `<div id="${id}" hidden>
		<button class="face-button"></button>
		<button class="instrument-button"></button>
		<button class="emoji-button"></button>
		<div class="emoji-controls"></div>
		<button class="note-button"></button>
		<button class="mode-button"></button>
		<button class="previous-operating-mode-button"></button>
		<button class="next-operating-mode-button"></button>
	</div>
	<form class="${id}-controls"></form>`
	const person = new Person(index, options)
	person.activeInstrument = {
		type: 'ChordInstrument',
		performanceMode: 'chord',
		defaultPlayMode: 'chord',
		activePresetIndex: 0,
		name: 'CompositeInstrument',
		getPresets: async () => ['acoustic_grand_piano']
	}
	return person
}

describe('instrument default play modes', () => {
	test('exposes defaultPlayMode across GM-backed instrument classes', () => {
		const soundfont = Object.create(SoundFontInstrument.prototype)
		soundfont.activePresetData = GENERAL_MIDI_INSTRUMENT_DATA[46]
		expect(soundfont.defaultPlayMode).toBe('harp')

		const composite = Object.create(CompositeInstrument.prototype)
		composite.activePresetProgram = 33
		expect(composite.defaultPlayMode).toBe('arpeggio')

		const engine = Object.create(EngineInstrument.prototype)
		engine.program = 47
		expect(engine.defaultPlayMode).toBe('single-note')

		const fmSource = readFileSync('source/audio/instruments/instrument.fm.js', 'utf8')
		expect(fmSource).toContain('get defaultPlayMode(){ return this.isGeneralMIDIBank ? getGeneralMIDIPlayMode(this.presetIndex) : super.defaultPlayMode }')

		const audiobusSource = readFileSync('source/audio/instruments/instrument.audiobus.js', 'utf8')
		expect(audiobusSource).toContain('get defaultPlayMode(){ return this.isGeneralMIDIBank ? getGeneralMIDIPlayMode(this.presetIndex) : super.defaultPlayMode }')
		expect(audiobusSource).toContain('get defaultPlayMode(){ return getGeneralMIDIPlayMode(this.presetIndex) }')

		const synth = Object.create(SynthesizerInstrument.prototype)
		synth.preset = 'lead_1_square'
		expect(synth.defaultPlayMode).toBe('arpeggio')

		const chord = Object.create(ChordInstrument.prototype)
		chord.instruments = [composite]
		expect(chord.defaultPlayMode).toBe('arpeggio')
	})

	test('automatically switches playMode when instrument changes in auto mode while preserving noteSequence', () => {
		const person = createRealPerson(0)
		const modeEvents = []
		person.addEventListener(EVENT_USER_MODE_CHANGED, event => modeEvents.push(event.data.detail))

		person.options.noteSequence = 'circle-of-fifths'
		person.activeInstrument.defaultPlayMode = 'harp'
		person.applyInstrumentPlayMode()

		expect(person.playMode).toBe('harp')
		expect(person.userMode).toBe(PERSON_TYPE_HARP_CIRCLE_OF_FIFTHS)
		expect(person.options.playMode).toBe(PLAY_MODE_AUTO)
		expect(modeEvents.at(-1).automatic).toBe(true)

		person.options.noteSequence = 'chromatic'
		person.activeInstrument.defaultPlayMode = 'arpeggio'
		person.applyInstrumentPlayMode()

		expect(person.playMode).toBe('arpeggio')
		expect(person.userMode).toBe(PERSON_TYPE_ARPEGGIO)

		person.activeInstrument.defaultPlayMode = 'single-note'
		person.applyInstrumentPlayMode()

		expect(person.playMode).toBe('single-note')
		expect(person.options.singleNote).toBe(false)
		expect(person.options.playMode).toBe(PLAY_MODE_AUTO)
		expect(exportPersonQueryOptions(person)).not.toHaveProperty('p-1-playMode')
		expect(exportPersonQueryOptions(person)).not.toHaveProperty('p-1-singleNote')
	})

	test('honours explicit Person menu overrides across instrument changes and restores auto on demand', async () => {
		const person = createRealPerson(0)
		person.activeInstrument.defaultPlayMode = 'harp'
		person.applyInstrumentPlayMode()
		expect(person.playMode).toBe('harp')

		const panel = person.controls
		await populateInstrumentPanel(panel, person.activeInstrument, person)

		const select = person.controls.querySelector('[data-person-action="playMode"]')
		expect(select.value).toBe(PLAY_MODE_AUTO)
		expect(select.querySelector('option[value="auto"]').textContent).toBe('Instrument default (Harp)')
		expect(select.querySelector('option[value="strum"]').textContent).toBe('Strum')
		expect(select.querySelector('option[value="single-note"]').textContent).toBe('Single note')

		// User overrides to Chords in Person menu
		person.setPanelAction('playMode', 'chord')
		expect(person.options.playMode).toBe('chord')
		expect(person.playMode).toBe('chord')
		expect(select.value).toBe('chord')
		expect(exportPersonQueryOptions(person)['p-1-playMode']).toBe('chord')

		// Switching to Bass keeps user's Chords override and updates auto label
		person.activeInstrument.defaultPlayMode = 'arpeggio'
		person.applyInstrumentPlayMode()
		expect(person.playMode).toBe('chord')
		expect(select.value).toBe('chord')
		expect(select.querySelector('option[value="auto"]').textContent).toBe('Instrument default (Arpeggio)')

		// Returning to Instrument default immediately switches to Bass's Arpeggio mode
		person.setPanelAction('playMode', PLAY_MODE_AUTO)
		expect(person.options.playMode).toBe(PLAY_MODE_AUTO)
		expect(person.playMode).toBe('arpeggio')
		expect(select.value).toBe(PLAY_MODE_AUTO)
	})

	test('prev/next operating mode buttons and setOperatingMode override auto mode', () => {
		const person = createRealPerson(0)
		person.activeInstrument.defaultPlayMode = 'harp'
		person.applyInstrumentPlayMode()
		expect(person.userMode).toBe(PERSON_TYPE_HARP_CIRCLE_OF_FIFTHS)

		person.setOperatingMode(PERSON_TYPE_CHROMATIC)
		expect(person.options.playMode).toBe('chord')
		expect(person.playMode).toBe('chord')

		// Subsequent instrument change keeps the explicit override
		person.activeInstrument.defaultPlayMode = 'arpeggio'
		person.applyInstrumentPlayMode()
		expect(person.playMode).toBe('chord')
	})

	test('PersonManager.configurePerson applies instrument defaults while respecting URL overrides', () => {
		const manager = new PersonManager()

		// Fresh startup with Harp on single player
		const p1 = createRealPerson(0)
		p1.activeInstrument.defaultPlayMode = 'harp'
		manager.people = [p1]
		manager.configurePerson(p1, {}, null)
		expect(p1.playMode).toBe('harp')
		expect(p1.userMode).toBe(PERSON_TYPE_HARP_CIRCLE_OF_FIFTHS)
		expect(p1.options.playMode).toBe(PLAY_MODE_AUTO)

		// Reloading auto-saved URL matching instrument default keeps auto
		const p2 = createRealPerson(0)
		p2.activeInstrument.defaultPlayMode = 'harp'
		manager.people = [p2]
		manager.configurePerson(p2, {}, { userMode: PERSON_TYPE_HARP_CIRCLE_OF_FIFTHS })
		expect(p2.playMode).toBe('harp')
		expect(p2.options.playMode).toBe(PLAY_MODE_AUTO)

		// Legacy URL with Piano explicitly saved in ARP mode becomes an override
		const p3 = createRealPerson(0)
		p3.activeInstrument.defaultPlayMode = 'chord'
		manager.people = [p3]
		manager.configurePerson(p3, {}, { userMode: PERSON_TYPE_ARPEGGIO })
		expect(p3.playMode).toBe('arpeggio')
		expect(p3.options.playMode).toBe('arpeggio')

		// Explicit p-1-playMode query param wins over instrument default
		const p4 = createRealPerson(0, { playMode: 'chord' })
		p4.activeInstrument.defaultPlayMode = 'harp'
		manager.people = [p4]
		manager.configurePerson(p4, {}, { userMode: PERSON_TYPE_ARPEGGIO_CIRCLE_OF_FIFTHS })
		expect(p4.playMode).toBe('chord')
		expect(p4.options.playMode).toBe('chord')

		// Legacy singleNote=true query param promotes to single-note override
		const p5 = createRealPerson(0, { singleNote: true })
		p5.activeInstrument.defaultPlayMode = 'harp'
		manager.people = [p5]
		manager.configurePerson(p5, {}, null)
		expect(p5.playMode).toBe('single-note')
		expect(p5.options.playMode).toBe('single-note')

		// Auto-saved URL for Guitar (strum shares chord operating mode 0) stays auto
		const p6 = createRealPerson(0)
		p6.activeInstrument.defaultPlayMode = STRUM_PLAY_MODE
		manager.people = [p6]
		manager.configurePerson(p6, {}, { userMode: PERSON_TYPE_SYMPATHETIC_SYNTH_CIRCLE_OF_FIFTHS })
		expect(p6.playMode).toBe(STRUM_PLAY_MODE)
		expect(p6.options.playMode).toBe(PLAY_MODE_AUTO)
		expect(p6.userModeDesicription).toContain('Strum')
	})

	test('ChordInstrument.chordRetrigger advances the arpeggio instead of sounding all notes at once', async () => {
		const context = { createGain: jest.fn(() => ({ disconnect: jest.fn() })) }
		const instrument = new ChordInstrument(context)
		const voiceA = { noteOn: jest.fn(), noteOff: jest.fn(), retrigger: jest.fn() }
		const voiceB = { noteOn: jest.fn(), noteOff: jest.fn(), retrigger: jest.fn() }
		instrument.instruments = [voiceA, voiceB]
		instrument.performanceMode = 'harp'
		const chord = [{ noteNumber: 60 }, { noteNumber: 64 }, { noteNumber: 67 }]

		await instrument.chordOn(chord, 0.8)
		await instrument.chordRetrigger(chord, 0.8)
		await instrument.chordRetrigger(chord, 0.8)
		await instrument.chordRetrigger(chord, 0.8)

		expect(voiceA.noteOn.mock.calls.map(([note]) => note)).toEqual([60, 64, 67, 72])
		expect(voiceB.retrigger).not.toHaveBeenCalled()
	})

	test('ChordInstrument STRUM mode staggers strings low-to-high, alternates upstrokes, and cancels pending strings on release', async () => {
		jest.useFakeTimers()
		try {
			const context = { createGain: jest.fn(() => ({ disconnect: jest.fn() })) }
			const instrument = new ChordInstrument(context)
			const events = []
			const makeVoice = slot => ({
				noteOn: jest.fn((note, velocity) => events.push({ kind: 'noteOn', slot, note, velocity })),
				noteOff: jest.fn(),
				retrigger: jest.fn((note, velocity) => events.push({ kind: 'retrigger', slot, note, velocity }))
			})
			instrument.instruments = [makeVoice(0), makeVoice(1), makeVoice(2)]
			instrument.performanceMode = STRUM_PLAY_MODE

			expect(instrument.performanceMode).toBe(STRUM_PLAY_MODE)
			expect(instrument.playsChords).toBe(true)
			expect(instrument.arpeggiate).toBe(false)

			// Pass unsorted chord tones to verify pitch-ordered strumming
			const chord = [{ noteNumber: 67 }, { noteNumber: 60 }, { noteNumber: 64 }]
			await instrument.chordOn(chord, 0.8)

			// Down-strum: lowest string fires immediately, remaining strings stagger
			expect(events).toEqual([{ kind: 'noteOn', slot: 0, note: 60, velocity: 0.8 }])
			jest.advanceTimersByTime(DEFAULT_STRUM_SPREAD_MS)
			expect(events).toEqual([
				{ kind: 'noteOn', slot: 0, note: 60, velocity: 0.8 },
				{ kind: 'noteOn', slot: 1, note: 64, velocity: 0.8 }
			])
			jest.advanceTimersByTime(DEFAULT_STRUM_SPREAD_MS)
			expect(events).toEqual([
				{ kind: 'noteOn', slot: 0, note: 60, velocity: 0.8 },
				{ kind: 'noteOn', slot: 1, note: 64, velocity: 0.8 },
				{ kind: 'noteOn', slot: 2, note: 67, velocity: 0.8 }
			])

			// Held retrigger alternates to an up-strum (high-to-low) with softer velocity on the same string slots
			events.length = 0
			await instrument.chordRetrigger(chord, 0.8)
			jest.advanceTimersByTime(DEFAULT_STRUM_SPREAD_MS * 2)
			const upVelocity = 0.8 * STRUM_UPSTROKE_VELOCITY_SCALE
			expect(events).toEqual([
				{ kind: 'retrigger', slot: 2, note: 67, velocity: upVelocity },
				{ kind: 'retrigger', slot: 1, note: 64, velocity: upVelocity },
				{ kind: 'retrigger', slot: 0, note: 60, velocity: upVelocity }
			])

			// Next retrigger alternates back to a down-strum
			events.length = 0
			await instrument.chordRetrigger(chord, 0.8)
			// Releasing mid-strum cancels pending strings
			await instrument.allNotesOff()
			jest.advanceTimersByTime(DEFAULT_STRUM_SPREAD_MS * 3)
			expect(events).toEqual([{ kind: 'retrigger', slot: 0, note: 60, velocity: 0.8 }])
		} finally {
			jest.useRealTimers()
		}
	})
})
