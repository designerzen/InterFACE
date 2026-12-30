jest.mock('../source/storage/session-midi-output.js', () => ({ recordMIDIOutput: jest.fn() }))

import {
	CLOCK_RECEIVE_AUTO,
	handleIncomingMIDIClock,
	handleIncomingMIDITransport,
	handleMIDIPortDisconnected,
	isFollowingMIDIClock,
	midiSyncPortKey,
	queueMIDIStart,
	resetMIDIClockSync,
	sendMIDIClockToOutputs,
	sendMIDIPulsesToOutputs,
	sendMIDITransportToOutputs,
	setMIDISyncSettings,
} from '../source/audio/midi/midi-clock-sync.js'

const pulseMs = bpm => 60000 / (bpm * 24)
const port = name => ({ id:name, name, manufacturer:'Test' })

let nowMs = 0
const createOutput = (name, sent=[]) => {
	const output = { ...port(name), sent }
	for (const [method, type] of [['sendClock', 'clock'], ['sendStart', 'start'], ['sendStop', 'stop']]) {
		output[method] = options => sent.push({ type, at:options?.time ?? nowMs })
	}
	return output
}
const createClock = (bpm=90) => ({
	BPM:bpm, divisionsElapsed:0, totalDivisions:24, totalBars:16, bar:0, networkTimingActive:false,
	bypass:jest.fn(), externalTrigger:jest.fn(),
})

beforeEach(() => {
	jest.useFakeTimers({ doNotFake:['performance'] })
	nowMs = 1000
	jest.spyOn(performance, 'now').mockImplementation(() => nowMs)
	localStorage.clear()
	resetMIDIClockSync()
	setMIDISyncSettings({ clockReceive:CLOCK_RECEIVE_AUTO, transportReceive:true, clockSend:true, transportSend:true })
})
afterEach(() => {
	resetMIDIClockSync()
	jest.restoreAllMocks()
	jest.useRealTimers()
})

/**
 * Runs the app's clock against whatever comes back in, in order of time.
 * `echoes` return each pulse we send, `devices` keep a clock of their own.
 */
const run = ({ ms, clock, outputs, appBpm=clock.BPM, echoes=[], devices=[], onBPMChanged, onStep }) => {
	const end = nowMs + ms
	const incoming = []
	let nextTick = nowMs, watchAt = nowMs
	const deviceNext = devices.map(({ startAt=0 }) => nowMs + startAt)
	const started = devices.map(() => false)
	for (; nowMs < end; nowMs += 0.5) {
		if (nowMs >= nextTick) {
			nextTick += pulseMs(appBpm)
			if (!isFollowingMIDIClock() && sendMIDIClockToOutputs(outputs)) {
				for (const { input, delay=2, jitter=0 } of echoes) incoming.push({ input, at:nowMs + delay + Math.random() * jitter })
			}
		}
		devices.forEach(({ input, bpm, sendsStart }, index) => {
			if (nowMs < deviceNext[index]) return
			if (sendsStart && !started[index]) handleIncomingMIDITransport('start', input, { clock })
			started[index] = true
			deviceNext[index] += pulseMs(bpm)
			handleIncomingMIDIClock(input, clock, { onBPMChanged })
		})
		for (let i=incoming.length - 1; i>=0; i--) {
			if (incoming[i].at <= nowMs) handleIncomingMIDIClock(incoming.splice(i, 1)[0].input, clock, { onBPMChanged })
		}
		if (nowMs - watchAt >= 50) {
			watchAt = nowMs
			jest.advanceTimersByTime(50)
		}
		onStep?.()
	}
}

const everFollowed = options => {
	let followed = false
	run({ ...options, onStep:() => { followed ||= isFollowingMIDIClock() } })
	return followed
}

describe('sending a clock while listening for one', () => {
	test.each([
		['the device it was sent to', ['Synth']],
		['the first of two outputs', ['Synth', 'Drums']],
		['a port with another name', ['Cable A']],
	])('does not follow its own clock coming back through %s', (_, names) => {
		const outputs = names.map(name => createOutput(name))
		const input = port(names[0] === 'Cable A' ? 'Cable B' : names[0])
		expect(everFollowed({ ms:20000, clock:createClock(120), outputs, echoes:[{ input, delay:15, jitter:30 }] })).toBe(false)
	})

	test('still knows its own clock when the echo gets held up for a while', () => {
		const outputs = [createOutput('Synth')], input = port('Synth')
		const clock = createClock(120)
		let followed = false
		for (let i=0; i<20; i++) {
			const at = nowMs
			// Everything sent in the last 200 ms returns in one go
			const count = Math.round(200 / pulseMs(120))
			for (let n=0; n<count; n++) { nowMs = at + n * pulseMs(120); sendMIDIClockToOutputs(outputs) }
			nowMs = at + 205
			for (let n=0; n<count; n++) followed ||= handleIncomingMIDIClock(input, clock)
		}
		expect(followed).toBe(false)
	})

	test('still knows its own clock when the echo falls behind and catches up', () => {
		const options = { clock:createClock(120), outputs:[createOutput('Synth')] }, input = port('Synth')
		let followed = false
		for (const [ms, delay] of [[3000, 5], [2000, 600], [3000, 5]]) followed ||= everFollowed({ ms, ...options, echoes:[{ input, delay }] })
		expect(followed).toBe(false)
	})

	test('follows a device it is sending to that keeps its own time, and stops sending', () => {
		const clock = createClock(90), output = createOutput('DAW'), daw = port('DAW')
		run({ ms:4000, clock, outputs:[output], devices:[{ input:daw, bpm:120 }] })
		expect(isFollowingMIDIClock()).toBe(true)
		expect(clock.BPM).toBeCloseTo(120, 0)
		const sent = output.sent.length
		run({ ms:1000, clock, outputs:[output], devices:[{ input:daw, bpm:120 }] })
		expect(output.sent.length).toBe(sent)
	})

	test('a device that sends Start is followed from its first pulse, even at our own tempo', () => {
		const clock = createClock(120), daw = port('DAW')
		run({ ms:1000, clock, outputs:[createOutput('DAW')] })
		expect(handleIncomingMIDIClock(daw, clock)).toBe(false)
		handleIncomingMIDITransport('start', daw, { clock })
		expect(handleIncomingMIDIClock(daw, clock)).toBe(true)
	})

	test('a device that starts itself but repeats our clock is let go for good, with our tempo restored', () => {
		const clock = createClock(120), synth = port('Synth'), onBPMChanged = jest.fn()
		const options = { clock, outputs:[createOutput('Synth')], echoes:[{ input:synth }], onBPMChanged }
		run({ ms:1000, ...options })
		handleIncomingMIDITransport('start', synth, { clock })
		run({ ms:30, ...options })
		expect(isFollowingMIDIClock()).toBe(true)
		clock.BPM = 97
		run({ ms:1500, ...options, appBpm:120 })
		expect(clock.BPM).toBe(120)
		expect(onBPMChanged).toHaveBeenLastCalledWith(120)
		expect(everFollowed({ ms:5000, ...options })).toBe(false)

		// Plugged in again, it gets another chance
		handleMIDIPortDisconnected(synth, clock)
		handleIncomingMIDITransport('start', synth, { clock })
		expect(handleIncomingMIDIClock(synth, clock)).toBe(true)
	})

	test('an external clock is followed at once when nothing is being sent', () => {
		setMIDISyncSettings({ clockSend:false })
		expect(handleIncomingMIDIClock(port('DAW'), createClock())).toBe(true)
	})

	test('a device chosen as the clock is never sent clock or Start', () => {
		const chosen = createOutput('Master'), other = createOutput('Synth')
		const master = port('Master')
		setMIDISyncSettings({ clockReceive:midiSyncPortKey(master) })
		sendMIDIClockToOutputs([chosen, other])
		sendMIDITransportToOutputs('start', [chosen, other])
		expect(chosen.sent).toEqual([])
		expect(other.sent.map(({ type }) => type)).toEqual(['clock', 'start'])
		expect(handleIncomingMIDIClock(master, createClock())).toBe(true)
	})

	test('our own Start and Stop coming back are ignored, whichever port they use', () => {
		const start = jest.fn(), stop = jest.fn()
		const options = { startBackgroundPercussion:start, stopBackgroundPercussion:stop }
		sendMIDITransportToOutputs('start', [createOutput('Cable A')])
		nowMs += 20
		expect(handleIncomingMIDITransport('start', port('Cable B'), options)).toBe(false)
		// Someone stopping the device is not an echo of Start
		expect(handleIncomingMIDITransport('stop', port('Cable B'), options)).toBe(true)
		nowMs += 1000
		expect(handleIncomingMIDITransport('start', port('Cable B'), options)).toBe(true)
		expect(start).toHaveBeenCalledTimes(1)
	})
})

describe('sending pulses and Start', () => {
	const PULSE_MS = 20
	/** The app's clock reaches `position`, which is heard 10 ms later */
	const tick = (outputs, position, { late=0, sendClock=true, at }={}) => {
		nowMs = 1000 + position * PULSE_MS + late
		sendMIDIPulsesToOutputs(outputs, { pulse:position, pulseMs:PULSE_MS, at:at ?? 1010 + position * PULSE_MS, sendClock })
	}
	const types = output => output.sent.map(({ type }) => type)

	test('Start waits for the beat, and goes just before the pulse that is beat one', () => {
		const output = createOutput('Synth')
		for (let position=10; position<=30; position++) {
			tick([output], position)
			if (position === 12) expect(queueMIDIStart(13)).toBe(24)
		}
		const index = types(output).indexOf('start')
		expect(index).toBe(24 - 10)
		expect(output.sent[index + 1]).toEqual({ type:'clock', at:1010 + 24 * PULSE_MS })
		expect(output.sent[index + 1].at - output.sent[index].at).toBeCloseTo(2)
		expect(types(output).filter(type => type === 'start')).toHaveLength(1)
	})

	test('Start takes the beat after if the next one has already been sent', () => {
		const output = createOutput('Synth')
		tick([output], 22)
		expect(queueMIDIStart(23)).toBe(48)
	})

	test('Start is dropped by a Stop before the beat arrives', () => {
		const output = createOutput('Synth')
		tick([output], 5)
		queueMIDIStart(6)
		sendMIDITransportToOutputs('stop', [output])
		for (let position=6; position<30; position++) tick([output], position)
		expect(types(output)).not.toContain('start')
	})

	test('Start goes out on the beat when only Start and Stop are sent', () => {
		const output = createOutput('Synth')
		queueMIDIStart(40)
		for (let position=40; position<50; position++) tick([output], position, { sendClock:false })
		expect(output.sent).toEqual([{ type:'start', at:1008 + 48 * PULSE_MS }])
	})

	test('Start still goes out if the clock is moved from under it', () => {
		const output = createOutput('Synth')
		tick([output], 500)
		queueMIDIStart(501)
		for (let position=0; position<3; position++) tick([output], position)
		expect(types(output)).toContain('start')
	})

	test('Start is not queued when switched off, or in answer to a Start from outside', () => {
		handleIncomingMIDITransport('start', port('DAW'), { startBackgroundPercussion:() => expect(queueMIDIStart(1)).toBe(null) })
		setMIDISyncSettings({ transportSend:false })
		expect(queueMIDIStart(1)).toBe(null)
		expect.assertions(2)
	})

	test('Stop never overtakes the Start that is still waiting', () => {
		const output = createOutput('Synth')
		queueMIDIStart(20)
		tick([output], 20)
		sendMIDITransportToOutputs('stop', [output])
		const [start, stop] = ['start', 'stop'].map(name => output.sent.find(({ type }) => type === name))
		expect(stop.at).toBeGreaterThan(start.at)
	})

	test('a page that is busy for 80 ms at a time sends a steady clock with every pulse in it', () => {
		const output = createOutput('Synth')
		for (let position=0; position<200; position++) {
			const late = position < 4 ? 0 : 80 - (position * PULSE_MS) % 80
			// The timer itself skips a pulse now and then
			if (position % 50 !== 30) tick([output], position, { late })
		}
		const times = output.sent.map(({ at }) => at)
		expect(times.length).toBeGreaterThanOrEqual(200)
		times.forEach((at, index) => expect(at).toBeCloseTo(1010 + index * PULSE_MS))
	})

	test('uneven readings of the audio clock are smoothed out', () => {
		const output = createOutput('Synth')
		for (let position=0; position<200; position++) tick([output], position, { at:1010 + position * PULSE_MS + (position % 2 ? 4 : -4) })
		const times = output.sent.map(({ at }) => at).slice(20)
		times.slice(1).forEach((at, index) => expect(Math.abs(at - times[index] - PULSE_MS)).toBeLessThan(1.5))
	})

	test('a time that cannot be right is taken as now', () => {
		const output = createOutput('Synth')
		tick([output], 1, { at:60000 })
		expect(output.sent[0].at).toBe(1020)
	})
})

describe('losing the external clock', () => {
	beforeEach(() => setMIDISyncSettings({ clockSend:false }))

	test('returns to the internal clock without any animation frames', () => {
		const clock = createClock()
		handleIncomingMIDIClock(port('DAW'), clock)
		for (let i=0; i<15; i++) { nowMs += 100; jest.advanceTimersByTime(100) }
		expect(isFollowingMIDIClock()).toBe(false)
		expect(clock.bypass).toHaveBeenLastCalledWith(false)
		expect(jest.getTimerCount()).toBe(0)
	})

	test('a busy page does not lose the clock while its pulses wait to be handled', () => {
		const clock = createClock()
		handleIncomingMIDIClock(port('DAW'), clock)
		nowMs += 1500
		jest.advanceTimersByTime(100)
		handleIncomingMIDIClock(port('DAW'), clock, { timestamp:nowMs - 5 })
		expect(clock.bypass).not.toHaveBeenCalledWith(false)
	})
})
