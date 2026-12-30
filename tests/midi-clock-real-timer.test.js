jest.mock('../source/storage/session-midi-output.js', () => ({ recordMIDIOutput: jest.fn() }))

import { AudioTimer } from 'netronome'
import {
	CLOCK_RECEIVE_AUTO,
	CLOCK_RECEIVE_OFF,
	getMIDIClockStatus,
	handleIncomingMIDIClock,
	handleIncomingMIDITransport,
	isFollowingMIDIClock,
	isMIDIClockTempoKnown,
	resetMIDIClockSync,
	setMIDISyncSettings,
} from '../source/audio/midi/midi-clock-sync.js'
import { renderMIDIDeviceMonitor, setupMIDIMenu } from '../source/dom/ui.midi.js'
import { createDrumArranger } from '../source/timing/drum-arranger.js'
import { createDrumStepScheduler } from '../source/timing/drum-feel.js'
import { createMusicFactory } from '../source/audio/music-factory.js'

// These run the actual netronome timer, because a mocked one hid that pulses
// reached the drums without the audio time they are scheduled from.
const daw = { id:'daw', name:'DAW', manufacturer:'Test' }
const pulseMs = bpm => 60000 / (bpm * 24)

/**
 * The app on one side of the clock and a sender on the other. The audio clock
 * is a constant distance from performance time, and advances in blocks.
 */
const createRig = ({ bpm=90, block=0 }={}) => {
	let nowMs = 1000
	const AUDIO_START = 7
	const audioContext = {
		sampleRate:48000,
		get currentTime() {
			const time = AUDIO_START + nowMs / 1000
			return block ? Math.floor(time / block) * block : time
		},
	}
	const clock = new AudioTimer(audioContext, 'set-timeout')
	clock.timingWorkHandler = { postMessage() {} }
	clock.BPM = bpm
	clock.isRunning = true

	const scheduler = createDrumStepScheduler()
	const arranger = createDrumArranger({ seed:'sync', groove:'amen', bpm })
	const ticks = [], drums = [], reported = []
	let onTick = null
	clock.setCallback(values => {
		const tickAt = values.scheduledContextTimeSeconds
		const grid = {
			pulse:clock.totalBarsElapsed * clock.totalDivisions + values.divisionsElapsed,
			pulseDuration:clock.timeBetween / 1000,
			pulsesPerBeat:clock.totalDivisions,
		}
		const now = audioContext.currentTime
		const lookahead = Math.max(0, now - tickAt) + (isMIDIClockTempoKnown() ? 0.2 : 0.02)
		ticks.push({ ...values, tickAt, isDownbeat:clock.isAtStart, pulse:grid.pulse })
		for (const at of scheduler.advance({ arranger, tickAt, bpm:clock.BPM, now, lookahead, grid })) {
			arranger.next({ triggerAt:at, bpm:clock.BPM })
			drums.push({ step:arranger.getStep(), at:at - AUDIO_START })
		}
		onTick?.({ grid, tickAt, now, lookahead:Math.min(0.06, lookahead) })
	})
	return {
		clock, ticks, drums, reported,
		onTick:callback => { onTick = callback },
		start:() => handleIncomingMIDITransport('start', daw, {
			clock,
			onTransportRewind:() => { arranger.restart(); scheduler.reset() },
		}),
		/** The app's own clock ticks */
		tick:at => {
			nowMs = at
			clock.onTick(0, 0, 0, 0, 0, 0, true, { scheduledContextTimeSeconds:AUDIO_START + at / 1000 })
		},
		/** Deliver a pulse sent at `sentAt`, handled once the page is free */
		pulse:(sentAt, handledAt=sentAt, input=daw) => {
			nowMs = handledAt
			return handleIncomingMIDIClock(input, clock, { now:handledAt, timestamp:sentAt, onBPMChanged:value => reported.push(value) })
		},
	}
}

beforeEach(() => {
	localStorage.clear()
	resetMIDIClockSync()
	setMIDISyncSettings({ clockReceive:CLOCK_RECEIVE_AUTO, transportReceive:true, clockSend:false, transportSend:false })
})

describe('following an external clock with the real timer', () => {
	test('drums sound on the steps of the sender, starting with beat one', () => {
		const rig = createRig()
		rig.start()
		for (let i=0; i<24 * 16; i++) rig.pulse(2000 + i * pulseMs(120))

		expect(rig.drums.length).toBeGreaterThanOrEqual(64)
		rig.drums.forEach(({ step, at }, index) => {
			expect(step).toBe(index)
			expect(Math.abs(at - (2 + index * 0.125))).toBeLessThan(0.004)
		})
	})

	test('the first pulse after Start is the downbeat, even mid-beat on a running clock', () => {
		const rig = createRig()
		for (let i=0; i<37; i++) rig.pulse(2000 + i * pulseMs(120))
		rig.start()
		rig.pulse(2000 + 37 * pulseMs(120))

		expect(rig.ticks.at(-1)).toMatchObject({ divisionsElapsed:0, bar:0, isDownbeat:true, pulse:0 })
	})

	test('Start is still the downbeat if the internal clock ticks before the first pulse', () => {
		const rig = createRig()
		rig.start()
		rig.clock.onTick(0, 0)
		rig.clock.onTick(0, 0)
		rig.pulse(2000)

		expect(rig.ticks.at(-1)).toMatchObject({ divisionsElapsed:0, bar:0 })
	})

	test('Continue carries on from where it was', () => {
		const rig = createRig()
		rig.start()
		for (let i=0; i<30; i++) rig.pulse(2000 + i * pulseMs(120))
		handleIncomingMIDITransport('stop', daw, { clock:rig.clock })
		handleIncomingMIDITransport('continue', daw, { clock:rig.clock })
		rig.pulse(2000 + 30 * pulseMs(120))
		expect(rig.ticks.at(-1).pulse).toBe(30)
	})

	test.each([12, 25, 40])('a page busy for %i ms at a time does not move the tempo', stall => {
		const rig = createRig({ block:0.01 })
		for (let i=0; i<24 * 20; i++) {
			const sentAt = 2000 + i * pulseMs(120)
			rig.pulse(sentAt, Math.ceil(sentAt / stall) * stall)
		}
		expect(rig.clock.BPM).toBeCloseTo(120, 1)
		expect(rig.reported).toEqual([120])
	})

	test('jittery pulses still give a steady tempo', () => {
		const rig = createRig()
		for (let i=0; i<24 * 20; i++) rig.pulse(2000 + i * pulseMs(120) + ((i * 7919) % 11 - 5) * 0.4)
		expect(Math.abs(rig.clock.BPM - 120)).toBeLessThan(0.5)
	})

	test('without arrival times, late bunches of pulses average out', () => {
		const rig = createRig()
		for (let i=0; i<24 * 20; i++) {
			const handledAt = Math.ceil((2000 + i * pulseMs(120)) / 25) * 25
			rig.pulse(handledAt, handledAt)
		}
		expect(Math.abs(rig.clock.BPM - 120)).toBeLessThan(2)
	})

	test('tempo is not rounded, and drums do not drift over ten minutes', () => {
		const rig = createRig()
		rig.start()
		for (let i=0; i<120.3 * 10 * 24; i++) rig.pulse(2000 + i * pulseMs(120.3))

		expect(rig.clock.BPM).toBeCloseTo(120.3, 1)
		const { step, at } = rig.drums.at(-1)
		expect(Math.abs(at - (2 + step * 60 / 120.3 / 4))).toBeLessThan(0.004)
	})

	test('follows a sudden tempo change within a beat', () => {
		const rig = createRig()
		let at = 2000
		for (let i=0; i<200; i++) rig.pulse(at += pulseMs(120))
		for (let i=0; i<24; i++) rig.pulse(at += pulseMs(90))
		expect(rig.clock.BPM).toBeCloseTo(90, 0)
		expect(rig.reported.at(-1)).toBeCloseTo(90, 0)
	})

	test('takes the tempo back when it is changed in the app, and says so', () => {
		const rig = createRig()
		let at = 2000
		for (let i=0; i<100; i++) rig.pulse(at += pulseMs(120))
		rig.reported.length = 0
		rig.clock.BPM = 90
		rig.pulse(at += pulseMs(120))

		expect(rig.clock.BPM).toBeCloseTo(120, 1)
		expect(rig.reported).toEqual([120])
	})

	test('keeps to one of two identical devices', () => {
		const rig = createRig()
		const twin = { ...daw, id:'daw-2' }
		expect(rig.pulse(2000)).toBe(true)
		expect(rig.pulse(2005, 2005, twin)).toBe(false)
	})

	test('Music Factory plays on the sender\'s grid', () => {
		const rig = createRig()
		const played = []
		let nowMs = 0
		const player = { stop:jest.fn(), express:jest.fn(), releasePerson:jest.fn(), destroy:jest.fn(), play:(event, at) => played.push(at - 7) }
		const factory = createMusicFactory({ player, now:() => nowMs })
		factory.configure({ musicFactory:true, players:1, musicFactoryGenre:'synth-pop' })
		const profile = factory.profile
		rig.onTick(({ grid, tickAt, now, lookahead }) => {
			nowMs = now * 1000
			factory.observe(0, { time:nowMs, midi:60, mouthRatio:0.6 }, now, { getFaceNote:() => ({ noteNumberForMIDI:60 }) })
			factory.tick({ at:tickAt, bpm:rig.clock.BPM, audioNow:now, lookahead, grid })
		})
		rig.start()
		for (let i=0; i<24 * 32; i++) rig.pulse(2000 + i * pulseMs(120.3))

		const stepSeconds = 60 / 120.3 * profile.beats / profile.steps
		expect(played.length).toBeGreaterThan(4)
		for (const at of played) {
			const steps = (at - 2) / stepSeconds
			expect(Math.abs(steps - Math.round(steps)) * stepSeconds).toBeLessThan(0.005)
		}
	})
})

test('devices counting our pulses stay with the drums through a tempo change', () => {
	const rig = createRig()
	const heard = []
	let at = 2000, count = 0
	rig.clock.divisionsElapsed = 23
	for (const bpm of [90, 141]) {
		rig.clock.BPM = bpm
		for (let i=0; i<24 * 8; i++) {
			rig.tick(at)
			heard[count++] = at / 1000
			at += pulseMs(bpm)
		}
	}
	// Once the drums already scheduled at the old tempo have played
	const drums = rig.drums.filter(({ step }) => step > 40 && step < 60)
	expect(drums.length).toBeGreaterThan(15)
	drums.forEach(({ step, at:time }) => expect(Math.abs(time - heard[step * 6])).toBeLessThan(0.001))
})

test('"Use internal clock" stays on the internal clock while pulses keep arriving', () => {
	globalThis.fetch = () => new Promise(() => {})
	document.body.innerHTML = '<div id="midi-monitor-devices"></div>'
	renderMIDIDeviceMonitor([], [], [daw])
	setupMIDIMenu()
	const rig = createRig()
	for (let i=0; i<10; i++) rig.pulse(2000 + i * pulseMs(120))
	expect(getMIDIClockStatus()).toMatchObject({ externalActive:true, bpm:120 })

	document.querySelector('[data-midi-clock-release]').click()
	expect(rig.pulse(2000 + 10 * pulseMs(120))).toBe(false)
	expect(isFollowingMIDIClock()).toBe(false)
	expect(document.querySelector('[data-midi-sync-clock-receive]').value).toBe(CLOCK_RECEIVE_OFF)
	delete globalThis.fetch
})
