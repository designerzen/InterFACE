import { getMIDIOutputs } from './midi-ports.js'
import { onMIDIDeviceCatalogueLoaded } from './midi-device-profiles.js'
import { isSameMIDIHardware, sendGuardedMIDIOutput } from './midi-echo-guard.js'
import { createMIDIPulseTracker, MIDI_PPQN } from './midi-pulse-tracker.js'
import { createMIDIClockEchoDetector } from './midi-clock-echo.js'

const STORAGE_KEY = 'photosynth-midi-sync-settings'
const OUTPUT_OVERRIDES_KEY = 'photosynth-midi-output-overrides'

export const CLOCK_RECEIVE_AUTO = 'auto'
export const CLOCK_RECEIVE_OFF = 'off'

// Smallest differences worth passing on to the clock and to the interface
const BPM_APPLY_STEP = 0.01
const BPM_REPORT_STEP = 0.08
// An event timestamp further back than this is not on the performance timeline
const MAX_PULSE_AGE_MS = 1000
const AUDIO_OFFSET_SAMPLES = 32
const AUDIO_OFFSET_JUMP_SECONDS = 0.1
const WATCHDOG_INTERVAL_MS = 100
// Start goes out this long before the pulse that is beat one
const START_LEAD_MS = 2
// Further ahead than any audio output delay, so the time cannot be right
const MAX_SEND_AHEAD_MS = 500
// Pulses are handed over this early, so that a busy page does not hold them up
const SEND_AHEAD_MS = 100
// How far each pulse moves towards its measured time, and when to jump there
const SEND_TIME_GAIN = 0.1
const SEND_TIME_JUMP_MS = 20
// A device answering our own Start or Stop, rather than sending one of its own
const TRANSPORT_ECHO_MS = 250

const normalise = value => String(value ?? '').trim().toLowerCase()
export const midiSyncPortKey = port => `${normalise(port?.manufacturer)}:${normalise(port?.name)}`

const DEFAULT_SYNC_SETTINGS = Object.freeze({
	clockReceive: CLOCK_RECEIVE_AUTO,
	// What to call a chosen device while it is unplugged
	clockReceiveName: null,
	transportReceive: true,
	clockSend: false,
	transportSend: false,
})

let savedSettings = null
// Set by a link, so in force until changed or until the app closes, but not saved
let sessionSettings = {}
let cachedSettings = null
let cachedOutputOverrides = null
const settingsListeners = new Set()
const statusListeners = new Set()

const readSyncSettings = () => {
	if (cachedSettings) return cachedSettings
	try {
		const raw = JSON.parse(globalThis.localStorage?.getItem(STORAGE_KEY) ?? 'null')
		savedSettings = {
			clockReceive: typeof raw?.clockReceive === 'string' && raw.clockReceive.trim() ? raw.clockReceive : CLOCK_RECEIVE_AUTO,
			clockReceiveName: typeof raw?.clockReceiveName === 'string' ? raw.clockReceiveName : null,
			transportReceive: raw?.transportReceive !== false,
			clockSend: Boolean(raw?.clockSend),
			transportSend: Boolean(raw?.transportSend),
		}
	} catch {
		savedSettings = { ...DEFAULT_SYNC_SETTINGS }
	}
	cachedSettings = { ...savedSettings, ...sessionSettings }
	return cachedSettings
}

export const getMIDISyncSettings = () => ({ ...readSyncSettings() })

/**
 * @param {Object} patch settings to change
 * @param {Object} [options]
 * @param {Boolean} [options.save] false keeps the change to this session
 */
export const setMIDISyncSettings = (patch = {}, { save = true } = {}) => {
	const current = readSyncSettings()
	const changes = {}
	if (typeof patch.clockReceive === 'string' && patch.clockReceive.trim()) {
		changes.clockReceive = patch.clockReceive
		changes.clockReceiveName = patch.clockReceiveName ?? null
	}
	for (const key of ['transportReceive', 'clockSend', 'transportSend']) {
		if (patch[key] !== undefined) changes[key] = Boolean(patch[key])
	}
	if (save) {
		Object.assign(savedSettings, changes)
		for (const key in changes) delete sessionSettings[key]
	} else {
		Object.assign(sessionSettings, changes)
	}
	cachedSettings = { ...savedSettings, ...sessionSettings }
	if (cachedSettings.clockReceive !== current.clockReceive) echoDetector.reset()
	if (save) {
		try {
			globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(savedSettings))
		} catch (error) {
			console.warn('[MIDI] Could not save sync settings', error)
		}
	}
	const snapshot = getMIDISyncSettings()
	settingsListeners.forEach(listener => listener(snapshot))
	return snapshot
}

export const onMIDISyncSettingsChanged = listener => {
	settingsListeners.add(listener)
	return () => settingsListeners.delete(listener)
}

// Per-output overrides (all automatic/enabled by default)
const readOutputOverrides = () => {
	if (cachedOutputOverrides) return cachedOutputOverrides
	try {
		cachedOutputOverrides = JSON.parse(globalThis.localStorage?.getItem(OUTPUT_OVERRIDES_KEY) ?? '{}') ?? {}
	} catch {
		cachedOutputOverrides = {}
	}
	return cachedOutputOverrides
}

export const getMIDIOutputSettings = port => {
	const saved = readOutputOverrides()[midiSyncPortKey(port)]
	return {
		percussion: saved?.percussion !== false,
		clock: saved?.clock !== false,
		appControls: saved?.appControls !== false,
	}
}

export const setMIDIOutputSettings = (port, patch = {}) => {
	const key = midiSyncPortKey(port)
	const current = getMIDIOutputSettings(port)
	const next = {
		percussion: patch.percussion === undefined ? current.percussion : Boolean(patch.percussion),
		clock: patch.clock === undefined ? current.clock : Boolean(patch.clock),
		appControls: patch.appControls === undefined ? current.appControls : Boolean(patch.appControls),
	}
	readOutputOverrides()[key] = next
	try {
		globalThis.localStorage?.setItem(OUTPUT_OVERRIDES_KEY, JSON.stringify(cachedOutputOverrides))
	} catch (error) {
		console.warn('[MIDI] Could not save output overrides', error)
	}
	const snapshot = getMIDISyncSettings()
	settingsListeners.forEach(listener => listener(snapshot))
	return next
}

// Live external clock state
const tracker = createMIDIPulseTracker()
const echoDetector = createMIDIClockEchoDetector()
const createIdleState = () => ({
	leaderPort: null,
	leaderKey: null,
	leaderName: null,
	lastPulseAt: 0,
	lastAppliedBpm: null,
	lastReportedBpm: null,
	audioOffset: 0,
	audioOffsetCount: 0,
	// The tempo to go back to if this turns out to be our own clock coming back
	bpmBefore: null,
	onBPMChanged: null,
})
const createIdleOutput = () => ({ startPulse: null, nextPulse: null, pulseAt: null, lastPulse: null, transportSentAt: {} })
let outgoing = createIdleOutput()
let watchdog = null
const runtime = {
	...createIdleState(),
	lastStatusNotifyAt: 0,
	sendingTransport: false,
	// Set by Start, used by the first pulse after it
	pendingStart: null,
}

export const getMIDIClockStatus = () => ({
	externalActive: Boolean(runtime.leaderPort),
	leaderKey: runtime.leaderKey,
	leaderName: runtime.leaderName,
	bpm: runtime.leaderPort && tracker.isSteady ? Math.round(tracker.bpm * 10) / 10 : null,
	lastPulseAt: runtime.lastPulseAt,
})

/** Whether incoming MIDI clock is driving the app, and who is sending it */
export const isFollowingMIDIClock = () => Boolean(runtime.leaderPort)

/** Whether enough pulses have arrived to know when the next ones are due */
export const isMIDIClockTempoKnown = () => Boolean(runtime.leaderPort) && tracker.isSettled

const notifyClockStatus = (force = false) => {
	const now = performance.now()
	if (!force && now - runtime.lastStatusNotifyAt < 250) return
	runtime.lastStatusNotifyAt = now
	const status = getMIDIClockStatus()
	statusListeners.forEach(listener => listener(status))
}

/** The tempo was changed in the app, so whatever shows it is out of date */
export const refreshMIDIClockStatus = () => notifyClockStatus(true)

export const onMIDIClockStatusChanged = listener => {
	statusListeners.add(listener)
	return () => statusListeners.delete(listener)
}

// Runs on its own timer because animation frames stop in a hidden window. Two
// late checks in a row, as pulses can be waiting behind a page that was busy.
const watchForSilence = clock => {
	let silentPulseAt = null
	clearInterval(watchdog)
	watchdog = setInterval(() => {
		const { lastPulseAt } = runtime
		if (!isExternalMIDIClockSilent(clock)) silentPulseAt = null
		else if (silentPulseAt === lastPulseAt) checkExternalMIDIClockTimeout(clock)
		else silentPulseAt = lastPulseAt
	}, WATCHDOG_INTERVAL_MS)
}

const forgetLeader = () => {
	clearInterval(watchdog)
	watchdog = null
	Object.assign(runtime, createIdleState())
	tracker.reset()
}

export const resetMIDIClockSync = () => {
	forgetLeader()
	echoDetector.reset()
	outgoing = createIdleOutput()
	runtime.lastStatusNotifyAt = 0
	runtime.sendingTransport = false
	runtime.pendingStart = null
}

export const releaseExternalMIDIClock = (clock = null, { notify = true } = {}) => {
	const wasActive = Boolean(runtime.leaderPort)
	forgetLeader()
	if (clock?.bypass && !clock.networkTimingActive) {
		clock.bypass(false)
	}
	if (wasActive && notify) notifyClockStatus(true)
	return wasActive
}

const isPortAllowedForClock = (input, settings) => {
	if (settings.clockReceive === CLOCK_RECEIVE_OFF) return false
	const isAutomatic = settings.clockReceive === CLOCK_RECEIVE_AUTO
	const key = midiSyncPortKey(input)
	if (!isAutomatic && key !== settings.clockReceive) return false
	if (!runtime.leaderPort || runtime.leaderPort === input) return true
	// A chosen device takes over from whichever was leading. Otherwise the first
	// keeps the lead, even from an identical device with the same name.
	return !isAutomatic && runtime.leaderKey !== key
}

// Leave the clock one pulse short, because the pulse after Start is beat one
const rewindClock = clock => {
	if (!clock) return
	const divisions = clock.totalDivisions ?? clock.divisions
	const bars = clock.totalBars ?? clock.bars
	if (!(divisions > 0)) return
	clock.divisionsElapsed = divisions - 1
	clock.totalBarsElapsed = -1
	if (bars > 0) clock.bar = bars - 1
}

// Pulses carry performance time but sound is scheduled in audio time. The audio
// clock only advances in blocks, so average the difference between the two.
const getPulseAudioTiming = (clock, now) => {
	const audioNow = clock.audioTimeSeconds
	if (!Number.isFinite(audioNow)) return undefined
	const offset = audioNow - now / 1000
	if (!runtime.audioOffsetCount || Math.abs(offset - runtime.audioOffset) > AUDIO_OFFSET_JUMP_SECONDS) {
		runtime.audioOffset = offset
		runtime.audioOffsetCount = 1
	} else {
		runtime.audioOffsetCount = Math.min(AUDIO_OFFSET_SAMPLES, runtime.audioOffsetCount + 1)
		runtime.audioOffset += (offset - runtime.audioOffset) / runtime.audioOffsetCount
	}
	return {
		contextTimeSeconds: audioNow,
		scheduledContextTimeSeconds: tracker.pulseAt / 1000 + runtime.audioOffset,
	}
}

const applyClockTempo = (clock, onBPMChanged) => {
	const { bpm } = tracker
	if (bpm === null || !('BPM' in clock)) return
	// The tempo was changed in the app, but the external clock sets it
	const wasOverridden = runtime.lastAppliedBpm !== null && Math.abs(clock.BPM - runtime.lastAppliedBpm) > BPM_APPLY_STEP / 2
	if (wasOverridden || Math.abs(clock.BPM - bpm) >= BPM_APPLY_STEP) clock.BPM = bpm
	runtime.lastAppliedBpm = clock.BPM
	if (!tracker.isSteady) return
	if (wasOverridden || runtime.lastReportedBpm === null || Math.abs(bpm - runtime.lastReportedBpm) >= BPM_REPORT_STEP) {
		runtime.lastReportedBpm = bpm
		onBPMChanged?.(Math.round(bpm * 10) / 10)
	}
}

/**
 * Handle an incoming MIDI Clock (0xF8) pulse.
 * Locks onto the first active clock source (unless overridden), bypasses the
 * internal clock, and steps it with the audio time the pulse belongs at.
 * While we send a clock too, a device first has to show it is not repeating ours.
 * @param {Object} input
 * @param {Object} clock netronome AudioTimer
 * @param {Object} [options]
 * @param {Number} [options.timestamp] when the pulse arrived, which is earlier than now if the page was busy
 */
export const handleIncomingMIDIClock = (input, clock, { now = performance.now(), timestamp = now, onBPMChanged = null } = {}) => {
	if (!clock || clock.networkTimingActive) return false
	const settings = readSyncSettings()
	if (!isPortAllowedForClock(input, settings)) return false

	const age = now - timestamp
	const arrivedAt = age >= 0 && age <= MAX_PULSE_AGE_MS ? timestamp : now
	const newlyLocked = runtime.leaderPort !== input
	if (newlyLocked) {
		// A device chosen by name is not sent our clock, so its own is trusted
		if (settings.clockReceive !== CLOCK_RECEIVE_AUTO) echoDetector.trust(input)
		if (echoDetector.isEcho(input, arrivedAt)) return false
		forgetLeader()
		runtime.leaderPort = input
		runtime.leaderKey = midiSyncPortKey(input)
		runtime.leaderName = input?.name ?? input?.id ?? 'MIDI Clock'
		runtime.bpmBefore = clock.BPM
		runtime.onBPMChanged = onBPMChanged
		watchForSilence(clock)
	}

	tracker.track(arrivedAt)
	runtime.lastPulseAt = now

	clock.bypass?.(true)
	const { pendingStart } = runtime
	if (pendingStart) {
		runtime.pendingStart = null
		if (pendingStart.key === runtime.leaderKey) {
			rewindClock(clock)
			pendingStart.onTransportRewind?.()
		}
	}
	applyClockTempo(clock, onBPMChanged)
	clock.externalTrigger?.(true, undefined, getPulseAudioTiming(clock, now))
	notifyClockStatus(newlyLocked)
	return true
}

const isExternalMIDIClockSilent = (clock, now = performance.now()) => {
	if (!runtime.leaderPort || !clock || clock.networkTimingActive) return false
	const bpm = tracker.bpm || clock.BPM || 120
	const beatMs = 60000 / Math.max(30, bpm)
	const timeoutMs = Math.max(500, Math.min(2000, beatMs * 1.5))
	return now - runtime.lastPulseAt > timeoutMs
}

/**
 * Fall back to the internal clock cleanly when an external MIDI clock stops
 * sending 0xF8 pulses. Called by a timer for as long as one is being followed.
 */
export const checkExternalMIDIClockTimeout = (clock, now = performance.now()) => {
	if (!isExternalMIDIClockSilent(clock, now)) return false
	const { leaderPort, lastPulseAt, bpmBefore, onBPMChanged } = runtime
	// Following stops our own clock, so pulses that stopped with it were ours
	const wasEcho = echoDetector.wasSendingAt(lastPulseAt)
	if (wasEcho) {
		echoDetector.markEcho(leaderPort)
		if (bpmBefore > 0) clock.BPM = bpmBefore
	} else {
		echoDetector.trust(leaderPort)
	}
	const released = releaseExternalMIDIClock(clock)
	if (wasEcho && bpmBefore > 0) onBPMChanged?.(Math.round(bpmBefore * 10) / 10)
	return released
}

/**
 * Release the external clock lock immediately if its source port disconnects.
 */
export const handleMIDIPortDisconnected = (input, clock = null) => {
	echoDetector.forget(input)
	if (!runtime.leaderPort) return false
	if (runtime.leaderPort === input || midiSyncPortKey(input) === runtime.leaderKey) {
		return releaseExternalMIDIClock(clock)
	}
	return false
}

/**
 * Handle incoming MIDI Real-Time transport commands (Start 0xFA, Continue 0xFB, Stop 0xFC).
 * Works independently of a device's note integration mode so clock/transport-only
 * gear (DAWs, drum machines, clock boxes) works automatically.
 */
export const handleIncomingMIDITransport = (type, input, {
	clock = null,
	timestamp = performance.now(),
	startBackgroundPercussion = null,
	stopBackgroundPercussion = null,
	continueBackgroundPercussion = null,
	onTransportRewind = null,
	onTransportStart = null,
	onTransportContinue = null,
	onTransportStop = null,
} = {}) => {
	const settings = readSyncSettings()
	if (!settings.transportReceive) return false

	const key = midiSyncPortKey(input)
	if (settings.clockReceive !== CLOCK_RECEIVE_AUTO && settings.clockReceive !== CLOCK_RECEIVE_OFF && key !== settings.clockReceive) {
		return false
	}
	if (runtime.leaderKey && runtime.leaderKey !== key) {
		return false
	}
	if (timestamp - outgoing.transportSentAt[type] <= TRANSPORT_ECHO_MS) return false
	// Only a device with a transport of its own starts without being asked
	if (type === 'start' || type === 'continue') echoDetector.trust(input)

	runtime.sendingTransport = true
	try {
		switch (type) {
			case 'start':
				rewindClock(clock)
				onTransportRewind?.()
				// Ticks can still arrive from the internal clock before the first
				// pulse does, so that pulse rewinds again
				runtime.pendingStart = { key, onTransportRewind }
				startBackgroundPercussion?.()
				onTransportStart?.()
				return true
			case 'continue':
				runtime.pendingStart = null
				if (continueBackgroundPercussion) {
					continueBackgroundPercussion()
				} else {
					startBackgroundPercussion?.()
				}
				onTransportContinue?.()
				return true
			case 'stop':
				runtime.pendingStart = null
				stopBackgroundPercussion?.()
				onTransportStop?.()
				return true
			default:
				return false
		}
	} finally {
		runtime.sendingTransport = false
	}
}

export const isHandlingExternalMIDITransport = () => runtime.sendingTransport

// The device chosen as our clock is never sent one back. Asked for every pulse,
// so the answer is kept for each output until something could change it.
let chosenLeaderOutputs = new WeakMap()
const forgetChosenLeaderOutputs = () => { chosenLeaderOutputs = new WeakMap() }
settingsListeners.add(forgetChosenLeaderOutputs)
onMIDIDeviceCatalogueLoaded(forgetChosenLeaderOutputs)

const isChosenLeader = output => {
	const { clockReceive } = readSyncSettings()
	if (clockReceive === CLOCK_RECEIVE_AUTO || clockReceive === CLOCK_RECEIVE_OFF) return false
	if (!chosenLeaderOutputs.has(output)) {
		const [manufacturer, ...name] = clockReceive.split(':')
		chosenLeaderOutputs.set(output, isSameMIDIHardware({ manufacturer, name: name.join(':') }, output))
	}
	return chosenLeaderOutputs.get(output)
}

const sendRealTimeToOutputs = (method, outputs, at, source) => {
	const now = performance.now()
	const sendAt = at > now && at - now <= MAX_SEND_AHEAD_MS ? at : now
	const options = sendAt > now ? { time: sendAt } : undefined
	let sent = 0
	for (const output of outputs) {
		if (!output || !getMIDIOutputSettings(output).clock || isChosenLeader(output)) continue
		if (runtime.leaderPort && isSameMIDIHardware(runtime.leaderPort, output)) continue
		if (sendGuardedMIDIOutput(output, method, undefined, options, source)) sent++
	}
	return { sent, sendAt }
}

/**
 * Send a MIDI Clock (0xF8) tick to all eligible outputs when running on internal clock.
 * @param {Array} [outputs]
 * @param {Object} [options]
 * @param {Boolean} [options.clockSendOverride] use this rather than the setting
 * @param {Number} [options.at] when the pulse is due, in performance time
 */
export const sendMIDIClockToOutputs = (outputs = getMIDIOutputs(), { clockSendOverride = null, at = performance.now() } = {}) => {
	const enabled = clockSendOverride === null ? readSyncSettings().clockSend : Boolean(clockSendOverride)
	if (!enabled || runtime.leaderPort) return 0
	const { sent, sendAt } = sendRealTimeToOutputs('sendClock', outputs, at, 'midi-clock-out')
	if (sent) echoDetector.recordSent(sendAt)
	return sent
}

/**
 * Send MIDI Real-Time Start / Stop / Continue to all eligible outputs.
 */
export const sendMIDITransportToOutputs = (type, outputs = getMIDIOutputs(), { transportSendOverride = null, at = performance.now() } = {}) => {
	if (runtime.sendingTransport) return 0
	outgoing.startPulse = null
	const enabled = transportSendOverride === null ? readSyncSettings().transportSend : Boolean(transportSendOverride)
	if (!enabled) return 0

	const method = type === 'start' ? 'sendStart' : type === 'stop' ? 'sendStop' : type === 'continue' ? 'sendContinue' : null
	if (!method) return 0

	// A Stop must not overtake the Start that is still waiting for its time
	const earliest = type === 'stop' ? (outgoing.transportSentAt.start ?? 0) + 1 : 0
	const { sent, sendAt } = sendRealTimeToOutputs(method, outputs, Math.max(at, earliest), `midi-transport-${type}`)
	if (sent) outgoing.transportSentAt[type] = sendAt
	return sent
}

/**
 * Send Start on the next beat, because whoever receives it takes the pulse after
 * it as beat one.
 * @param {Number} pulse position of the next pulse of the clock
 * @returns {Number|null} position of that beat, or null if Start will not be sent
 */
export const queueMIDIStart = pulse => {
	if (runtime.sendingTransport || !readSyncSettings().transportSend) return null
	outgoing.startPulse = Math.ceil(Math.max(pulse, outgoing.nextPulse ?? pulse) / MIDI_PPQN) * MIDI_PPQN
	return outgoing.startPulse
}

/**
 * Keep outputs supplied with the clock the app is playing to: each pulse that is
 * due soon, with a queued Start just before the beat it belongs to.
 * @param {Array} outputs
 * @param {Object} options
 * @param {Number} options.pulse position of the pulse that has just arrived
 * @param {Number} options.pulseMs time between pulses
 * @param {Number} [options.at] when that pulse is heard, in performance time
 * @param {Boolean} [options.sendClock] whether to send pulses, or only Start
 */
export const sendMIDIPulsesToOutputs = (outputs, { pulse, pulseMs, at, sendClock = false }) => {
	const now = performance.now()
	const measuredAt = Number.isFinite(at) && Math.abs(at - now) <= MAX_SEND_AHEAD_MS ? at : now
	const { lastPulse } = outgoing
	const hasMoved = lastPulse === null || pulse <= lastPulse || pulse - lastPulse > MIDI_PPQN
	if (hasMoved) {
		outgoing.nextPulse = pulse
		outgoing.pulseAt = measuredAt
		if (outgoing.startPulse !== null) queueMIDIStart(pulse)
	} else {
		// The audio clock is only read to within a few milliseconds, so ease towards it
		const expectedAt = outgoing.pulseAt + (pulse - lastPulse) * pulseMs
		const error = measuredAt - expectedAt
		outgoing.pulseAt = Math.abs(error) > SEND_TIME_JUMP_MS ? measuredAt : expectedAt + error * SEND_TIME_GAIN
	}
	outgoing.lastPulse = pulse

	// Devices count pulses, so one that is already late is still sent
	let dueAt = outgoing.pulseAt + (outgoing.nextPulse - pulse) * pulseMs
	while (dueAt <= now + SEND_AHEAD_MS) {
		if (outgoing.nextPulse === outgoing.startPulse) {
			sendMIDITransportToOutputs('start', outputs, { at: dueAt - START_LEAD_MS })
		}
		if (sendClock) sendMIDIClockToOutputs(outputs, { clockSendOverride: true, at: dueAt })
		outgoing.nextPulse++
		dueAt += pulseMs
	}
}
