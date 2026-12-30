jest.mock('../source/storage/session-midi-output.js', () => ({ recordMIDIOutput: jest.fn() }))

import {
	checkExternalMIDIClockTimeout,
	CLOCK_RECEIVE_AUTO,
	CLOCK_RECEIVE_OFF,
	getMIDIClockStatus,
	getMIDIOutputSettings,
	getMIDISyncSettings,
	handleIncomingMIDIClock,
	handleIncomingMIDITransport,
	handleMIDIPortDisconnected,
	midiSyncPortKey,
	releaseExternalMIDIClock,
	resetMIDIClockSync,
	sendMIDIClockToOutputs,
	sendMIDITransportToOutputs,
	setMIDIOutputSettings,
	setMIDISyncSettings,
} from '../source/audio/midi/midi-clock-sync.js'
import { sendGuardedMIDIOutput } from '../source/audio/midi/midi-echo-guard.js'

const createClock = (bpm = 90) => ({
	BPM: bpm,
	bar: 3,
	divisionsElapsed: 12,
	totalBars: 16,
	totalDivisions: 24,
	networkTimingActive: false,
	bypass: jest.fn(),
	externalTrigger: jest.fn(),
})

beforeEach(() => {
	resetMIDIClockSync()
	setMIDISyncSettings({
		clockReceive: CLOCK_RECEIVE_AUTO,
		transportReceive: true,
		clockSend: false,
		transportSend: false,
	})
})

describe('MIDI clock sync engine', () => {
	test('automatically locks onto the first external clock, derives BPM, and ignores competing clocks', () => {
		const clock = createClock(90)
		const daw = { id: 'daw-in', name: 'Ableton Clock', manufacturer: 'Ableton' }
		const synth = { id: 'synth-in', name: 'Drum Machine', manufacturer: 'Roland' }
		const onBPMChanged = jest.fn()

		// 120 BPM at 24 PPQN => 60000 / (120 * 24) = 20.8333 ms per pulse
		const stepMs = 60000 / (120 * 24)
		for (let i = 0; i < 10; i++) {
			expect(handleIncomingMIDIClock(daw, clock, { now: 1000 + i * stepMs, onBPMChanged })).toBe(true)
		}

		// A second clock source is ignored while locked to the leader
		expect(handleIncomingMIDIClock(synth, clock, { now: 1220, onBPMChanged })).toBe(false)
		expect(clock.bypass).toHaveBeenCalledWith(true)
		expect(clock.externalTrigger).toHaveBeenCalledTimes(10)
		expect(clock.BPM).toBeCloseTo(120)
		expect(onBPMChanged).toHaveBeenCalledWith(120)
		expect(getMIDIClockStatus()).toMatchObject({
			externalActive: true,
			leaderName: 'Ableton Clock',
			bpm: 120,
		})
	})

	test('falls back cleanly to internal clock after timeout and on port disconnect', () => {
		const clock = createClock(120)
		const daw = { id: 'daw-in', name: 'DAW Sync', manufacturer: 'Test' }
		handleIncomingMIDIClock(daw, clock, { now: 1000 })
		expect(getMIDIClockStatus().externalActive).toBe(true)

		// Still within timeout window (~750 ms at 120 BPM)
		expect(checkExternalMIDIClockTimeout(clock, 1400)).toBe(false)
		expect(getMIDIClockStatus().externalActive).toBe(true)

		// Past timeout -> releases cleanly
		expect(checkExternalMIDIClockTimeout(clock, 2000)).toBe(true)
		expect(clock.bypass).toHaveBeenLastCalledWith(false)
		expect(getMIDIClockStatus().externalActive).toBe(false)

		// Re-lock and unplug
		handleIncomingMIDIClock(daw, clock, { now: 3000 })
		expect(getMIDIClockStatus().externalActive).toBe(true)
		expect(handleMIDIPortDisconnected(daw, clock)).toBe(true)
		expect(getMIDIClockStatus().externalActive).toBe(false)
	})

	test('respects clockReceive overrides (off and specific device)', () => {
		const clock = createClock(100)
		const daw = { id: 'daw', name: 'DAW', manufacturer: 'Test' }
		const hardware = { id: 'hw', name: 'Hardware Clock', manufacturer: 'Test' }

		setMIDISyncSettings({ clockReceive: CLOCK_RECEIVE_OFF })
		expect(handleIncomingMIDIClock(daw, clock, { now: 1000 })).toBe(false)

		setMIDISyncSettings({ clockReceive: midiSyncPortKey(hardware) })
		expect(handleIncomingMIDIClock(daw, clock, { now: 1020 })).toBe(false)
		expect(handleIncomingMIDIClock(hardware, clock, { now: 1040 })).toBe(true)
		releaseExternalMIDIClock(clock)
	})

	test('a link turns on clock sending for the session without saving it', () => {
		const saved = () => JSON.parse(localStorage.getItem('photosynth-midi-sync-settings'))
		setMIDISyncSettings({ clockSend: true }, { save: false })
		expect(getMIDISyncSettings().clockSend).toBe(true)
		expect(saved().clockSend).toBe(false)

		// Saving something else must not save it by accident
		setMIDISyncSettings({ transportSend: true })
		expect(getMIDISyncSettings().clockSend).toBe(true)
		expect(saved()).toMatchObject({ clockSend: false, transportSend: true })

		setMIDISyncSettings({ clockSend: false })
		expect(getMIDISyncSettings().clockSend).toBe(false)
	})

	test('remembers the name of the chosen clock device', () => {
		setMIDISyncSettings({ clockReceive: 'acme:tr-8', clockReceiveName: 'TR-8' })
		setMIDISyncSettings({ transportSend: true })
		expect(getMIDISyncSettings().clockReceiveName).toBe('TR-8')
		setMIDISyncSettings({ clockReceive: CLOCK_RECEIVE_AUTO })
		expect(getMIDISyncSettings().clockReceiveName).toBeNull()
	})

	test('handles Start (rewinds so the next pulse is beat one), Continue (resumes idempotently), and Stop', () => {
		const clock = createClock(120)
		const input = { id: 'in-1', name: 'Sequencer', manufacturer: 'Test' }
		const startBackgroundPercussion = jest.fn()
		const stopBackgroundPercussion = jest.fn()
		const onTransportStart = jest.fn()
		const onTransportContinue = jest.fn()
		const onTransportStop = jest.fn()

		expect(handleIncomingMIDITransport('start', input, {
			clock,
			startBackgroundPercussion,
			stopBackgroundPercussion,
			onTransportStart,
		})).toBe(true)
		// One pulse short of the start, as the pulse after Start is the downbeat
		expect(clock.bar).toBe(15)
		expect(clock.divisionsElapsed).toBe(23)
		expect(startBackgroundPercussion).toHaveBeenCalledTimes(1)
		expect(onTransportStart).toHaveBeenCalledTimes(1)

		// Continue resumes without resetting bar/division or toggling off
		clock.bar = 2
		clock.divisionsElapsed = 6
		expect(handleIncomingMIDITransport('continue', input, {
			clock,
			startBackgroundPercussion,
			stopBackgroundPercussion,
			onTransportContinue,
		})).toBe(true)
		expect(clock.bar).toBe(2)
		expect(clock.divisionsElapsed).toBe(6)
		expect(startBackgroundPercussion).toHaveBeenCalledTimes(2)
		expect(onTransportContinue).toHaveBeenCalledTimes(1)

		expect(handleIncomingMIDITransport('stop', input, {
			clock,
			startBackgroundPercussion,
			stopBackgroundPercussion,
			onTransportStop,
		})).toBe(true)
		expect(stopBackgroundPercussion).toHaveBeenCalledTimes(1)
		expect(onTransportStop).toHaveBeenCalledTimes(1)

		// Override off ignores transport
		setMIDISyncSettings({ transportReceive: false })
		expect(handleIncomingMIDITransport('start', input, { clock, startBackgroundPercussion })).toBe(false)
	})

	test('outbound MIDI clock is never suppressed as a feedback loop even at 300 BPM, and respects per-output overrides', () => {
		const outA = { id: 'out-a', name: 'Synth A', manufacturer: 'Acme', sendClock: jest.fn(), sendStart: jest.fn(), sendStop: jest.fn() }
		const outB = { id: 'out-b', name: 'Synth B', manufacturer: 'Acme', sendClock: jest.fn(), sendStart: jest.fn(), sendStop: jest.fn() }

		setMIDIOutputSettings(outB, { clock: false })
		expect(getMIDIOutputSettings(outA)).toEqual({ percussion: true, clock: true, appControls: true })
		expect(getMIDIOutputSettings(outB)).toEqual({ percussion: true, clock: false, appControls: true })

		setMIDISyncSettings({ clockSend: true, transportSend: true })
		for (let i = 0; i < 60; i++) {
			expect(sendMIDIClockToOutputs([outA, outB])).toBe(1)
		}
		expect(outA.sendClock).toHaveBeenCalledTimes(60)
		expect(outB.sendClock).not.toHaveBeenCalled()

		expect(sendMIDITransportToOutputs('start', [outA, outB])).toBe(1)
		expect(outA.sendStart).toHaveBeenCalledTimes(1)
		expect(outB.sendStart).not.toHaveBeenCalled()

		// Direct guard check for fast sendClock bursts
		for (let i = 0; i < 40; i++) {
			expect(sendGuardedMIDIOutput(outA, 'sendClock', undefined, undefined, 'burst-test')).toBe(true)
		}
	})
})
