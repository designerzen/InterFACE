jest.mock('../source/storage/session-midi-output.js', () => ({ recordMIDIOutput: jest.fn() }))

import { readFileSync } from 'fs'
import { sendGuardedMIDIOutput } from '../source/audio/midi/midi-echo-guard.js'
import { updateInstrumentWithPerson } from '../source/audio/instrumentMediators/mediator.person-instrument.js'
import * as states from '../source/people/person-states.js'
import { readFaceGateSignal } from '../source/people/person.controls.js'

// Exercise the actual Person methods without loading browser/audio engines.
const source = readFileSync('source/people/person.js', 'utf8').replace(/\r\n/g, '\n')
const method = name => {
	const start = source.indexOf(`\t${name}(`)
	expect(start).toBeGreaterThanOrEqual(0)
	return source.slice(start, source.indexOf('\n\t}', start) + 3).trim()
}

let noteName, outputCount = 0

const createSinger = () => {
	const dependencies = {
		...states,
		sendGuardedMIDIOutput,
		readFaceGateSignal,
		getLipVolume:ratio => ratio,
		getLipCurvePosition:() => 0,
		easeInSine:value => value,
		clamp:(value, min, max) => Math.min(max, Math.max(min, value)),
		getNoteNameFromPercentage:() => noteName,
		convertNoteNameToMIDINoteNumber:name => ({ C4:60, D4:62 })[name],
		getNoteSoundFromNumber:() => 'Do',
		getFriendlyNoteName:name => name,
		getHeadNoteIndex:() => 0
	}
	const names = ['getFaceNote', 'sing', 'playSungMIDINote', 'stopSungMIDINote', 'retriggerSungMIDINote']
	const methods = new Function(...Object.keys(dependencies), `return ({ ${names.map(method).join(',\n')} })`)(...Object.values(dependencies))
	const sent = []
	const output = {
		id:`sung-${++outputCount}`,
		playNote:jest.fn((note, options) => sent.push(['on', note, options])),
		stopNote:jest.fn((note, options) => sent.push(['off', note, options]))
	}
	noteName = 'C4'
	const person = {
		...methods,
		options:{ sendMIDI:true, mouthCutOff:0.2, mouthSilence:0.05, maximumAmplitude:1 },
		data:{ mouthRatio:0.8, happiness:0 },
		percentageDead:0, leftFacingKeys:[], rightFacingKeys:[],
		activeInstrument:{ type:'sample' }, activeNotes:new Map(), gainNode:{ gain:{ value:0 } },
		hasMIDI:true,
		getMIDIOutputsForPlayback:() => [output],
		getMIDIPortOptionsForPlayback:() => ({ channels:3 }),
		controlMode:() => ({ noteNumber:0, newOctave:4, octaveNumber:0, pitchBend:1 }),
		setNoteColour(){},
		setState(state){ this.state = state }
	}
	const frames = (count, mouthRatio = 0.8) => {
		person.data.mouthRatio = mouthRatio
		for (let i = 0; i < count; i++) person.sing()
	}
	const messages = () => sent.map(([type, note]) => `${type} ${note}`)
	return { person, sent, messages, frames }
}

test('a held note sends one note-on, however many frames it lasts', () => {
	const { sent, messages, frames } = createSinger()
	frames(60)
	expect(messages()).toEqual(['on C4'])
	expect(sent[0][2]).toEqual({ channels:3 })
})

test('a new note releases the old one first, and can return to it', () => {
	const { messages, frames } = createSinger()
	frames(5)
	noteName = 'D4'
	frames(5)
	noteName = 'C4'
	frames(5)
	expect(messages()).toEqual(['on C4', 'off C4', 'on D4', 'off D4', 'on C4'])
})

test.each([['a closing mouth', 0.1], ['a closed mouth', 0]])('%s sends exactly one note-off on the same channel', (_, mouthRatio) => {
	const { sent, messages, frames } = createSinger()
	frames(3)
	frames(10, mouthRatio)
	expect(messages()).toEqual(['on C4', 'off C4'])
	expect(sent[1][2]).toEqual({ channels:3, release:0.2 })
	frames(3)
	expect(messages()).toEqual(['on C4', 'off C4', 'on C4'])
})

test('turning MIDI off releases the held note', () => {
	const { person, messages, frames } = createSinger()
	frames(3)
	person.options.sendMIDI = false
	frames(3)
	expect(messages()).toEqual(['on C4', 'off C4'])
})

test('a repeat step restrikes the held note once per person', () => {
	const { person, messages, frames } = createSinger()
	frames(3)
	const second = { type:'sample' }
	for (const instrument of [person.activeInstrument, second]) updateInstrumentWithPerson(instrument, person, false, true)
	frames(3)
	expect(messages()).toEqual(['on C4', 'off C4', 'on C4'])
})

test('a repeat step does nothing once the note has been released', () => {
	const { person, messages, frames } = createSinger()
	frames(3)
	frames(3, 0)
	updateInstrumentWithPerson(person.activeInstrument, person, false, true)
	expect(messages()).toEqual(['on C4', 'off C4'])
})
