jest.mock('../source/audio/instrument-factory.js', () => ({ createInstrumentFromData:jest.fn() }))
jest.mock('../source/audio/sound-font-instruments.js', () => ({}))
jest.mock('../source/dom/person-report-dialog.js', () => ({ openPersonReportDialog:jest.fn() }))

import Person from '../source/people/person.js'
import { createMusicFactory } from '../source/audio/music-factory.js'
import { addInteractivityToInstrumentPanel, populateInstrumentPanel } from '../source/dom/ui.panel-instruments.js'
import { exportPersonQueryOptions } from '../source/people/person.query.js'
import { PersonManager } from '../source/people/person-manager.js'
import PersonalProgress from '../source/people/person-progress.js'
import { updateStereoPan, forgetStereoPan } from '../source/people/stereo-pan.js'
import { STATE_INSTRUMENT_SUSTAIN } from '../source/people/person-states.js'

const createPerson = (options={}) => {
	document.body.innerHTML = `<div id="person-a" hidden>
		<button class="face-button"></button>
		<button class="emoji-button"></button>
		<div class="emoji-controls"></div>
		<button class="note-button"></button>
		<button class="mode-button"></button>
	</div><form class="person-a-controls"></form>`
	return new Person(0, options)
}

const prediction = (changes={}) => ({
	box:{ xMin:0.2, yMin:0.2, xMax:0.5, yMax:0.6 },
	yaw:0, pitch:0, roll:0,
	leftEyeClosed:false, rightEyeClosed:false,
	...changes
})

afterEach(() => jest.restoreAllMocks())

test('the player switch blocks preset changes while eye tracking continues', async () => {
	const person = createPerson()
	Object.defineProperty(person, 'instrumentLoading', { value:false })
	person.loadEyeGesturePreset = jest.fn().mockResolvedValue()
	person.emojiDetector = { detect:() => person.emoticon, reset(){} }
	await populateInstrumentPanel(person.controls, { name:'Oscillator', getPresets:async () => [] }, person)
	const cleanup = addInteractivityToInstrumentPanel(person.controls, person.onInstrumentInput.bind(person))
	const toggle = person.controls.querySelector('[data-person-option="instrumentGestures"]')
	expect(toggle.checked).toBe(true)
	expect(toggle.labels[0].textContent).toContain('Change instruments')
	let time = 1000
	jest.spyOn(performance, 'now').mockImplementation(() => time)
	const track = (closed, frames) => {
		for (let i = 0; i < frames; i++, time += 100) {
			person.update(prediction({ time, leftEyeClosed:closed, rightEyeClosed:closed }), time / 1000)
		}
	}
	toggle.click()
	expect(exportPersonQueryOptions(person)['p-1-instrumentGestures']).toBe(false)
	track(false, 5)
	track(true, 25)
	expect(person.areEyesClosed).toBe(true)
	toggle.click()
	track(true, 25)
	expect(person.loadEyeGesturePreset).not.toHaveBeenCalled()
	track(false, 5)
	track(true, 25)
	expect(person.loadEyeGesturePreset).toHaveBeenCalledTimes(1)
	expect(person.loadEyeGesturePreset).toHaveBeenCalledWith('random')
	cleanup()
})

describe('per-frame colours', () => {
	test('refreshes one object in place and follows eye, beat and option changes', () => {
		const person = createPerson({ hue:10 })
		Object.defineProperty(person, 'instrumentLoading', { value:false })
		const face = prediction()

		const first = person.setColours(face)
		const mouth = first.mouth
		const eyebrow = first.leftEyebrow
		expect(first.mouthCutOff).toBe(person.options.mouthCutOff)
		expect(first.leftEyeIris).toBe(person.hsl)

		person.isLeftEyeOpen = false
		const winking = person.setColours(face)
		expect(winking).toBe(first)
		expect(winking.leftEyebrow).not.toBe(eyebrow)
		expect(winking.mouth).toBe(mouth)

		expect(person.setColours(face, false, true).luminosity).toBeGreaterThan(person.luminosity)
		expect(person.setColours(face).luminosity).toBe(person.luminosity)

		// options changed in place and replaced wholesale both show through
		person.options.drawMask = 'changed in place'
		expect(person.setColours(face).drawMask).toBe('changed in place')
		person.options = { ...person.options, drawMask:'replaced' }
		expect(person.setColours(face).drawMask).toBe('replaced')
	})
})

describe('face button placement', () => {
	test('writes the latest position once per frame and skips unmoved or invalid frames', () => {
		const person = createPerson()
		const frames = []
		jest.spyOn(global, 'requestAnimationFrame').mockImplementation(callback => frames.push(callback))
		const write = jest.spyOn(person.personControls, 'setAttribute')

		person.moveButton(0.1, 0.2, 0.3, 0.4)
		person.moveButton(0.5, 0.2, 0.3, 0.4)
		expect(frames).toHaveLength(1)
		frames.shift()()
		expect(write).toHaveBeenCalledTimes(1)
		expect(person.personControls.getAttribute('style')).toContain('--person-a-x:0.5;')

		person.moveButton(0.5, 0.2, 0.3, 0.4)
		person.moveButton(NaN, 0.2, 0.3, 0.4)
		expect(frames).toHaveLength(0)

		person.moveButton(0.6, 0.2, 0.3, 0.4)
		expect(frames).toHaveLength(1)
	})
})

test('activity is measured in milliseconds even though the transport counts seconds', () => {
	const person = createPerson()
	let time = 1000
	jest.spyOn(performance, 'now').mockImplementation(() => time)
	person.emojiDetector = { detect:() => person.emoticon, reset(){} }

	person.update(prediction(), 5)
	time += 100
	person.update(prediction({ yaw:0.5 }), 5.1)

	expect(person.activity.sessionDuration).toBe(100)
	expect(person.currentActivity).toBeGreaterThan(0.05)
	expect(person.aliveForDuration).toBe(100)
})

test('sing stays silent until the audio graph exists', () => {
	const person = createPerson()
	person.data = prediction()
	expect(() => person.sing()).not.toThrow()
})

test('Music Factory reads the configured face keys before any direct-mode singing', () => {
	const person = createPerson({octaveLow:4, octaveHigh:4})
	person.audioReady = true
	person.activeInstrument = {isLoading:false}
	person.leftFacingKeys = ['Eb']
	person.rightFacingKeys = ['Eb']
	const player = {play:jest.fn(), stop:jest.fn(), express:jest.fn()}
	const factory = createMusicFactory({player})
	factory.configure({musicFactory:true, players:1, key:'C'})
	const face = prediction({mouthRatio:0.8, time:1})
	factory.observe(0, face, 0, person)
	factory.tick({at:0, audioNow:0, bpm:112})
	const events = player.play.mock.calls.map(([event]) => event)
	expect(events.find(event => event.person === 0)?.pitch).toBe(63)
	const chord = events.filter(event => event.role === 'harmony').map(event => event.pitch % 12)
	expect(chord).toContain(3)
	expect(chord).not.toContain(4)
})

describe('chord labels', () => {
	test('names the same pitch classes from whichever note comes first', () => {
		const person = createPerson()
		const sixth = person.getChordLabelForDisplay([60, 64, 67, 69])
		const minorSeventh = person.getChordLabelForDisplay([57, 60, 64, 67])
		expect(sixth).toMatch(/^C.*6$/)
		expect(minorSeventh).toMatch(/^A.*m7$/)
		expect(person.getChordLabelForDisplay([60, 64, 67, 69])).toBe(sixth)
		expect(person.getChordLabelForDisplay([NaN])).toBe('')
		expect(person.getChordLabelForDisplay([60, 60])).toBe(person.getChordLabelForDisplay([60]))
	})
})

test('an unchanged pan target is sent once, until the panner is reset', () => {
	const node = { context:{ currentTime:1 }, pan:{ setTargetAtTime:jest.fn() } }
	const options = { stereoPan:true, stereoController:'roll' }
	updateStereoPan(node, { roll:0.5 }, options)
	updateStereoPan(node, { roll:0.5 }, options)
	expect(node.pan.setTargetAtTime).toHaveBeenCalledTimes(1)
	forgetStereoPan(node)
	updateStereoPan(node, { roll:0.5 }, options)
	expect(node.pan.setTargetAtTime).toHaveBeenCalledTimes(2)
})

test('per-frame achievement checks are spaced out without losing timed unlocks', () => {
	const progress = new PersonalProgress()
	const evaluate = jest.spyOn(progress.achievements, 'evaluate')
	progress.startPlayerMode(0)
	for (let now = 16; now < 100; now += 16) progress.tick(now)
	expect(evaluate).toHaveBeenCalledTimes(1)
	expect(progress.tick(60_000).map(achievement => achievement.title)).toContain('Warmed Up')

	// holding a note repeats the same event every frame
	progress.trackNote(60, STATE_INSTRUMENT_SUSTAIN, 70_000)
	const unlocked = []
	for (let now = 70_016; now <= 73_200; now += 16) unlocked.push(...progress.trackNote(60, STATE_INSTRUMENT_SUSTAIN, now))
	expect(unlocked.map(achievement => achievement.title)).toContain('One Note Wonder')
})

test('empty frames and an empty stage are handled', () => {
	const manager = new PersonManager()
	expect(manager.matchPredictionsToPeople([])).toEqual([])
	expect(manager.matchPredictionsToPeople(null)).toEqual([])
	expect(manager.selectPerson(1)).toBeNull()
	expect(manager.selectedPersonIndex).toBe(-1)
	expect(manager.getPlayerOptions(['hue'])).toEqual([])
})
