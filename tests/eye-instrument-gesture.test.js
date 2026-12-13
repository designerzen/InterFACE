import EyeInstrumentGesture, { eyeInstrumentHoldMs } from '../source/people/eye-instrument-gesture.js'
import { choosePersonInstrument, getPersonInstrumentChoices } from '../source/people/person-instrument-choices.js'
import { GENERAL_MIDI_INSTRUMENT_DATA } from '../source/audio/general-midi-instruments.data.js'
import { FAMILY_BASS, FAMILY_CHROMATIC_PERCUSSION, FAMILY_ETHNIC, FAMILY_PERCUSSIVE } from '../source/audio/midi/general-midi-instrument.constants.js'
import { readFileSync } from 'fs'
import { DEFAULT_EYE_INSTRUMENT_GESTURE_OPTIONS } from '../source/settings/options.gestures.js'
import { getPersonQueryOptions } from '../source/people/person.query.js'

test.each([[100,1000], [400,1000], [800,1000], [1600,2000], [4000,2000], [60000,2000]])(
	'a %s ms bar gives a %s ms hold within the default limits', (barMs, expected) => {
		expect(eyeInstrumentHoldMs(barMs)).toBe(expected)
	})

test('runtime options configure bars and bounds without becoming state machine settings', () => {
	expect(eyeInstrumentHoldMs(1000, {holdBars:1.4, minHoldMs:300, maxHoldMs:3000})).toBe(1400)
	expect(eyeInstrumentHoldMs(1000, {holdBars:14})).toBe(2000)
	expect(eyeInstrumentHoldMs(1, {minHoldMs:750})).toBe(750)
	expect(eyeInstrumentHoldMs(10000, {maxHoldMs:1500})).toBe(1500)
	expect(eyeInstrumentHoldMs(NaN, {fallbackBarMs:800})).toBe(1000)
	expect(eyeInstrumentHoldMs(1000, {holdBars:NaN, minHoldMs:-1, maxHoldMs:Infinity})).toBe(1250)
	expect(eyeInstrumentHoldMs(1000, {minHoldMs:1500, maxHoldMs:1000})).toBe(1500)
	const query = Object.fromEntries(Object.keys(DEFAULT_EYE_INSTRUMENT_GESTURE_OPTIONS).map(key => [`p-1-${key}`, 1]))
	expect(getPersonQueryOptions(query, ['p-1'])).toEqual({})
})

const frame = (pose, time) => ({time, leftEyeClosed:pose === 'left' || pose === 'both', rightEyeClosed:pose === 'right' || pose === 'both'})
const hold = (gesture, pose, from, to, bar = 2000, blocked = false) => {
	const actions = []
	for (let time = from; time <= to; time += 100) {
		const action = gesture.update(frame(pose, time), time, bar, blocked)
		if (action) actions.push(action)
	}
	return actions
}

const readyGesture = (options) => {
	const gesture = new EyeInstrumentGesture(options)
	hold(gesture, 'open', -400, -100)
	return gesture
}

test.each(['left', 'right', 'both'])('%s eye holds respect both default time limits', pose => {
	const slow = readyGesture()
	expect(hold(slow, pose, 0, 1900, 60000)).toEqual([])
	expect(hold(slow, pose, 2000, 5000, 60000)).toHaveLength(1)
	const fast = readyGesture()
	expect(hold(fast, pose, 0, 900, 100)).toEqual([])
	expect(hold(fast, pose, 1000, 1500, 100)).toHaveLength(1)
})

test.each([['left','previous'], ['right','next'], ['both','random']])('%s triggers %s once after more than one bar', (pose, action) => {
	const gesture = readyGesture({maxHoldMs:10000})
	expect(hold(gesture, pose, 0, 2400)).toEqual([])
	expect(hold(gesture, pose, 2500, 9000)).toEqual([action])
	expect(hold(gesture, 'both', 9100, 12000)).toEqual([])
	hold(gesture, 'open', 12100, 12400)
	expect(hold(gesture, pose, 12500, 15000)).toEqual([action])
})

test('repeated short blinks never add up to a hold, even at the fastest tempo', () => {
	const gesture = readyGesture()
	for (let time = 0; time < 4000; time += 800) {
		expect(hold(gesture, 'both', time, time + 300, 100)).toEqual([])
		expect(hold(gesture, 'open', time + 400, time + 700, 100)).toEqual([])
	}
	expect(hold(gesture, 'both', 4000, 5000, 100)).toEqual(['random'])
})

test('closed eyes at startup and a single false open frame cannot arm or rearm a change', () => {
	const gesture = new EyeInstrumentGesture()
	expect(hold(gesture, 'both', 0, 3000)).toEqual([])
	hold(gesture, 'open', 3100, 3100)
	expect(hold(gesture, 'left', 3200, 6000)).toEqual([])
	hold(gesture, 'open', 6100, 6400)
	expect(hold(gesture, 'right', 6500, 9000)).toEqual(['next'])
	hold(gesture, 'open', 9100, 9100)
	expect(hold(gesture, 'right', 9200, 12000)).toEqual([])
})

test.each([
	['tracking loss', null, 1900],
	['cached frame', frame('both', 1800), 1900],
	['older frame', frame('both', 1500), 1900],
	['gap', frame('both', 2400), 2400],
	['uncertain closure', { ...frame('both', 1900), leftEyeClosedBy:0.65, rightEyeClosedBy:0.96 }, 1900],
	['changed pose', frame('left', 1900), 1900],
	['reopened eyes', frame('open', 1900), 1900]
])('%s interrupts a hold until both eyes are steadily open again', (_, input, now) => {
	const gesture = readyGesture()
	expect(hold(gesture, 'both', 0, 1800)).toEqual([])
	expect(gesture.update(input, now, 2000)).toBeNull()
	expect(hold(gesture, 'both', now + 100, 5000)).toEqual([])
	hold(gesture, 'open', 5100, 5500)
	expect(hold(gesture, 'both', 5600, 7600)).toEqual(['random'])
})

test.each([[0.64, 0.1], [0.95, 0.58], [0.94, 0.69], [NaN, 0.1], [0.94, undefined]])(
	'ambiguous blink scores (%s, %s) cannot select a preset', (leftEyeClosedBy, rightEyeClosedBy) => {
		const gesture = readyGesture()
		for (let time = 0; time <= 3000; time += 100) {
			const input = { ...frame(rightEyeClosedBy > 0.6 ? 'both' : 'left', time), leftEyeClosedBy, rightEyeClosedBy }
			expect(gesture.update(input, time, 2000)).toBeNull()
		}
	})

test('a deliberate wink can pass through partial closure before the hold begins', () => {
	const gesture = new EyeInstrumentGesture()
	const actions = []
	for (let time = 0; time <= 3000; time += 100) {
		const leftEyeClosedBy = time < 500 ? 0.1 : time < 700 ? 0.65 : 0.94
		const input = { ...frame(time < 500 ? 'open' : 'left', time), leftEyeClosedBy, rightEyeClosedBy:0.1 }
		const action = gesture.update(input, time, 2000)
		if (action) actions.push([time, action])
	}
	expect(actions).toEqual([[2700, 'previous']])
})

test('loading blocks gestures and duration follows bar length, frozen at gesture start', () => {
	const gesture = new EyeInstrumentGesture({maxHoldMs:10000})
	expect(eyeInstrumentHoldMs(4000, {maxHoldMs:10000})).toBe(5000)
	expect(eyeInstrumentHoldMs(undefined)).toBe(2000)
	expect(hold(gesture, 'both', 0, 6000, 4000, true)).toEqual([])
	expect(hold(gesture, 'both', 6100, 9000)).toEqual([])
	hold(gesture, 'open', 9100, 9400)
	gesture.update(frame('both', 9500), 9500, 4000)
	expect(hold(gesture, 'both', 9600, 14400, 1000)).toEqual([])
	expect(gesture.update(frame('both', 14500), 14500, 1000)).toBe('random')
})

test('role pools preserve percussion, harmony, bass and lead families', () => {
	const percussion = getPersonInstrumentChoices(0)
	expect(percussion.length).toBeGreaterThan(0)
	expect(percussion.every(program => [FAMILY_CHROMATIC_PERCUSSION, FAMILY_ETHNIC, FAMILY_PERCUSSIVE].includes(GENERAL_MIDI_INSTRUMENT_DATA[program].family))).toBe(true)
	const bass = GENERAL_MIDI_INSTRUMENT_DATA.filter(instrument => instrument.family === FAMILY_BASS).map(instrument => instrument.program)
	bass.forEach(program => expect(getPersonInstrumentChoices(2)).toContain(program))
	expect(getPersonInstrumentChoices(1).length).toBeGreaterThan(getPersonInstrumentChoices(3).length)
	expect(getPersonInstrumentChoices(3)).not.toEqual(percussion)
})

test('previous and next wrap within the pool and random excludes the current preset', () => {
	const choices = [8, 10, 14]
	expect(choosePersonInstrument(choices, 14, 'next')).toBe(8)
	expect(choosePersonInstrument(choices, 8, 'previous')).toBe(14)
	expect(choosePersonInstrument(choices, 9, 'next')).toBe(10)
	expect(choosePersonInstrument(choices, 9, 'previous')).toBe(8)
	expect(choosePersonInstrument(choices, 10, 'random', () => 0)).toBe(8)
	expect(choosePersonInstrument(choices, 10, 'random', () => 0.99)).toBe(14)
	expect(choosePersonInstrument([], 0, 'next')).toBeNull()
})

const loadGesturePreset = () => {
	const source = readFileSync('source/people/person.js', 'utf8')
	const start = source.indexOf('\tasync loadEyeGesturePreset(action){')
	const body = source.slice(start + '\tasync loadEyeGesturePreset(action){'.length, source.indexOf('\n\t}', start))
	const AsyncFunction = Object.getPrototypeOf(async function(){}).constructor
	const load = new AsyncFunction('action','getPersonInstrumentChoices','choosePersonInstrument','getInstrumentTitle',body)
	return (person, action) => load.call(person, action, getPersonInstrumentChoices, choosePersonInstrument, program => `Preset ${program}`)
}

test('preset loading uses the person role, prevents overlap and releases the loading guard', async () => {
	let finish
	const person = {playerNumber:0, activeInstrument:{activePresetIndex:8}, loadPreset:jest.fn(() => new Promise(resolve => {finish=resolve}))}
	const load = loadGesturePreset()
	const pending = load(person, 'next')
	expect(person.loadPreset).toHaveBeenCalledWith(9, 'Preset 9')
	await load(person, 'previous')
	expect(person.loadPreset).toHaveBeenCalledTimes(1)
	finish()
	await pending
	expect(person.eyeInstrumentLoading).toBe(false)
	person.loadPreset.mockRejectedValueOnce(new Error('Unavailable'))
	await expect(load(person, 'next')).rejects.toThrow('Unavailable')
	expect(person.eyeInstrumentLoading).toBe(false)
})

test('imported banks navigate their own available presets', async () => {
	const person = {playerNumber:2, activeInstrument:{activePresetIndex:1, instruments:[{isGeneralMIDIBank:false}], getPresets:async () => ['Custom A','Custom B','Custom C']}, loadPreset:jest.fn()}
	await loadGesturePreset()(person, 'next')
	expect(person.loadPreset).toHaveBeenCalledWith(2, 'Custom C')
})
