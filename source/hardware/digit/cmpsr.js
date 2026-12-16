import { bendEyebrowInstrument } from '../../audio/effects/person-eyebrows.js'
import {
	getMIDIDeviceIntegration,
	INTEGRATION_HARMONISE,
	INTEGRATION_NOTES,
	INTEGRATION_ROOT,
	setMIDIDeviceIntegration,
} from '../../audio/midi/midi-device-integration.js'

const STORAGE_KEY = 'photosynth-digit-cmpsr-settings'

export const CMPSR_PROFILE_ID = 'digit-cmpsr'
export const CMPSR_ACTIVITY_EVENT = 'photosynth:cmpsr-activity'

export const CMPSR_SMART_SUSTAIN_CC = 64
export const CMPSR_BLUE_CC = 102

const DIAG = Math.SQRT1_2
export const CMPSR_DIRECTION_MAP = Object.freeze({
	111: Object.freeze({ id: 'up', label: 'Up', dx: 0, dy: 1 }),
	112: Object.freeze({ id: 'up-right', label: 'Up-right', dx: DIAG, dy: DIAG }),
	113: Object.freeze({ id: 'right', label: 'Right', dx: 1, dy: 0 }),
	114: Object.freeze({ id: 'down-right', label: 'Down-right', dx: DIAG, dy: -DIAG }),
	115: Object.freeze({ id: 'down', label: 'Down', dx: 0, dy: -1 }),
	116: Object.freeze({ id: 'down-left', label: 'Down-left', dx: -DIAG, dy: -DIAG }),
	117: Object.freeze({ id: 'left', label: 'Left', dx: -1, dy: 0 }),
	118: Object.freeze({ id: 'up-left', label: 'Up-left', dx: -DIAG, dy: DIAG }),
})

export const CMPSR_DIRECTION_CCS = Object.freeze(Object.keys(CMPSR_DIRECTION_MAP).map(Number))

export const CMPSR_MODULATION_TARGETS = Object.freeze([
	['pitchbend', 'Pitch bend', 'Bend active notes smoothly as you move the joystick.'],
	['filter', 'Filter brightness', 'Sweep a low-pass filter on the player’s sound.'],
	['expression', 'Expression (volume)', 'Swell loudness as you push the joystick.'],
	['pan', 'Stereo pan', 'Move the sound left and right.'],
	['reverb', 'Reverb swell', 'Add room ambience as you push the joystick.'],
	['delay', 'Delay swell', 'Bring in rhythmic echo as you push the joystick.'],
	['aftertouch', 'Aftertouch / pressure', 'Send continuous pressure to supporting voices.'],
	['off', 'Off', 'Use the joystick for notes only.'],
])

export const CMPSR_X_TARGETS = Object.freeze([
	['pan', 'Stereo pan (left / right)'],
	['pitchbend', 'Pitch bend (left = down, right = up)'],
	['filter', 'Filter brightness'],
	['same', 'Follow main joystick target'],
	['off', 'Off'],
])

export const CMPSR_BUTTON_ACTIONS = Object.freeze([
	['none', 'Unassigned'],
	['toggle-percussion', 'Toggle Beats'],
	['toggle-quantise', 'Toggle Quantise'],
	['toggle-metronome', 'Toggle Metronome'],
	['toggle-mute', 'Toggle Mute'],
	['next-instrument', 'Next instrument'],
	['prev-instrument', 'Previous instrument'],
	['cycle-integration-mode', 'Cycle CMPSR play mode'],
	['next-mtv', 'Next MTV visual effect'],
	['next-viz', 'Next audio visualiser'],
	['tempo-down', 'Tempo slower (−5 BPM)'],
	['tempo-up', 'Tempo faster (+5 BPM)'],
])

const MODULATION_TARGET_IDS = new Set(CMPSR_MODULATION_TARGETS.map(([id]) => id))
const X_TARGET_IDS = new Set(CMPSR_X_TARGETS.map(([id]) => id))
const BUTTON_ACTION_IDS = new Set(CMPSR_BUTTON_ACTIONS.map(([id]) => id))

export const DEFAULT_CMPSR_SETTINGS = Object.freeze({
	smartSustain: true,
	velocityFloor: 0.35,
	joystickTarget: 'pitchbend',
	joystickXTarget: 'pan',
	joystickIntensity: 1,
	yellowXCC: null,
	yellowYCC: null,
	buttonBindings: Object.freeze([
		Object.freeze({ id: 'pad-1', label: 'Pad 1', cc: null, action: 'toggle-percussion' }),
		Object.freeze({ id: 'pad-2', label: 'Pad 2', cc: null, action: 'next-instrument' }),
	]),
})

const getMIDIPortIdentity = port => [
	port?.id,
	port?.name,
	port?.manufacturer,
].filter(Boolean).join(' ')

export const DIGIT_CMPSR_PORT_PATTERNS = Object.freeze([
	/\bcmpsr\b/i,
	/\bdigit(?: audio| music)?\b.*\bcomposer\b/i,
])

export const isDigitCMPSRPort = port => {
	const identity = getMIDIPortIdentity(port)
	return DIGIT_CMPSR_PORT_PATTERNS.some(pattern => pattern.test(identity))
}

export const getMIDIPortDisplayName = (port, fallback = 'MIDI Input') =>
	isDigitCMPSRPort(port) ? 'DIGIT CMPSR' : (port?.name || port?.manufacturer || fallback)

export const isDigitCMPSRJoystickCC = (cc, settings = getCMPSRSettings()) => {
	if (!Number.isInteger(cc)) return false
	if (cc === CMPSR_BLUE_CC || (cc >= 111 && cc <= 118)) return true
	return (settings?.yellowXCC !== null && cc === settings.yellowXCC)
		|| (settings?.yellowYCC !== null && cc === settings.yellowYCC)
}

export const isDigitCMPSRReservedMusicalCC = (cc, settings = getCMPSRSettings()) =>
	cc === CMPSR_SMART_SUSTAIN_CC || isDigitCMPSRJoystickCC(cc, settings)

export const describeDigitCMPSRCC = (cc, value) => {
	if (cc === CMPSR_SMART_SUSTAIN_CC) {
		return value >= 64
			? `Smart sustain ON (CC 64 = ${value})`
			: `Smart sustain release (CC 64 = ${value})`
	}
	if (cc === CMPSR_BLUE_CC) {
		return `Joystick expression (Blue, CC 102) = ${value}`
	}
	const direction = CMPSR_DIRECTION_MAP[cc]
	if (direction) {
		return `Joystick ${direction.label} (CC ${cc}) = ${value}`
	}
	return `Button / CC ${cc} = ${value}`
}

const normaliseOptionalCC = value => {
	if (value === '' || value === null || value === undefined) return null
	const numeric = Number(value)
	return Number.isInteger(numeric) && numeric >= 0 && numeric < 120 ? numeric : null
}

const normaliseButtonBindings = bindings => {
	const source = Array.isArray(bindings) && bindings.length ? bindings : DEFAULT_CMPSR_SETTINGS.buttonBindings
	return source.map((binding, index) => ({
		id: String(binding?.id || `pad-${index + 1}`),
		label: String(binding?.label || `Pad ${index + 1}`),
		cc: normaliseOptionalCC(binding?.cc),
		action: BUTTON_ACTION_IDS.has(binding?.action) ? binding.action : 'none',
	}))
}

const normaliseSettings = raw => {
	const floor = Number(raw?.velocityFloor)
	const intensity = Number(raw?.joystickIntensity)
	return {
		smartSustain: raw?.smartSustain !== false,
		velocityFloor: Number.isFinite(floor) ? Math.max(0, Math.min(0.85, floor)) : DEFAULT_CMPSR_SETTINGS.velocityFloor,
		joystickTarget: MODULATION_TARGET_IDS.has(raw?.joystickTarget) ? raw.joystickTarget : DEFAULT_CMPSR_SETTINGS.joystickTarget,
		joystickXTarget: X_TARGET_IDS.has(raw?.joystickXTarget) ? raw.joystickXTarget : DEFAULT_CMPSR_SETTINGS.joystickXTarget,
		joystickIntensity: Number.isFinite(intensity) ? Math.max(0.1, Math.min(1, intensity)) : DEFAULT_CMPSR_SETTINGS.joystickIntensity,
		yellowXCC: normaliseOptionalCC(raw?.yellowXCC),
		yellowYCC: normaliseOptionalCC(raw?.yellowYCC),
		buttonBindings: normaliseButtonBindings(raw?.buttonBindings),
	}
}

let cachedSettings = null
const settingsListeners = new Set()

const readSettings = () => {
	if (cachedSettings) return cachedSettings
	try {
		const stored = globalThis.localStorage?.getItem(STORAGE_KEY)
		cachedSettings = normaliseSettings(stored ? JSON.parse(stored) : DEFAULT_CMPSR_SETTINGS)
	} catch {
		cachedSettings = normaliseSettings(DEFAULT_CMPSR_SETTINGS)
	}
	return cachedSettings
}

export const getCMPSRSettings = () => {
	const current = readSettings()
	return {
		...current,
		buttonBindings: current.buttonBindings.map(binding => ({ ...binding })),
	}
}

export const setCMPSRSettings = (patch = {}) => {
	const next = normaliseSettings({
		...readSettings(),
		...patch,
		buttonBindings: patch.buttonBindings ?? readSettings().buttonBindings,
	})
	cachedSettings = next
	try {
		globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(next))
	} catch (error) {
		console.warn('[CMPSR] Could not save settings', error)
	}
	const snapshot = getCMPSRSettings()
	settingsListeners.forEach(listener => listener(snapshot))
	return snapshot
}

export const resetCMPSRSettings = () => {
	cachedSettings = null
	try { globalThis.localStorage?.removeItem(STORAGE_KEY) } catch {}
	const snapshot = getCMPSRSettings()
	settingsListeners.forEach(listener => listener(snapshot))
	return snapshot
}

export const onCMPSRSettingsChanged = listener => {
	settingsListeners.add(listener)
	return () => settingsListeners.delete(listener)
}

/**
 * Lift gentle CMPSR joystick velocities (which can be as low as 6/127)
 * onto an audible floor while keeping the full expressive range up to 1.
 */
export const shapeCMPSRVelocity = (velocity, floor = getCMPSRSettings().velocityFloor) => {
	const raw = Number(velocity)
	if (!Number.isFinite(raw) || raw <= 0) return 0
	const unit = raw > 1 ? Math.min(1, raw / 127) : Math.min(1, raw)
	const safeFloor = Number.isFinite(Number(floor)) ? Math.max(0, Math.min(0.85, Number(floor))) : 0
	return safeFloor + unit * (1 - safeFloor)
}

// ---------------------------------------------------------------- MIDI Learn

let learnSession = null
const learnListeners = new Set()

const notifyLearnListeners = () => {
	const active = learnSession ? { target: learnSession.target, label: learnSession.label } : null
	learnListeners.forEach(listener => listener(active))
}

export const getCMPSRMIDILearn = () => learnSession ? { target: learnSession.target, label: learnSession.label } : null

export const onCMPSRMIDILearnChanged = listener => {
	learnListeners.add(listener)
	return () => learnListeners.delete(listener)
}

export const startCMPSRMIDILearn = (target, label = target, onLearned = null) => {
	learnSession = { target, label, onLearned }
	notifyLearnListeners()
	return learnSession
}

export const cancelCMPSRMIDILearn = () => {
	if (!learnSession) return false
	learnSession = null
	notifyLearnListeners()
	return true
}

export const consumeCMPSRMIDILearn = (cc, value) => {
	if (!learnSession || !Number.isInteger(cc) || cc < 0 || cc >= 120) return false
	// Ignore release zero on button press if a button sends 127 then 0, unless learning Yellow XY
	const isYellow = learnSession.target === 'yellowXCC' || learnSession.target === 'yellowYCC'
	if (!isYellow && value === 0) return false
	const current = learnSession
	learnSession = null
	const settings = getCMPSRSettings()
	if (current.target === 'yellowXCC' || current.target === 'yellowYCC') {
		setCMPSRSettings({ [current.target]: cc })
	} else {
		const buttonBindings = settings.buttonBindings.map(binding =>
			binding.id === current.target ? { ...binding, cc } : binding
		)
		setCMPSRSettings({ buttonBindings })
	}
	current.onLearned?.(cc, value)
	notifyLearnListeners()
	return true
}

// ---------------------------------------------------------------- Live Activity

export const dispatchCMPSRActivity = detail => {
	if (typeof globalThis.dispatchEvent !== 'function' || typeof CustomEvent !== 'function') return
	globalThis.dispatchEvent(new CustomEvent(CMPSR_ACTIVITY_EVENT, { detail }))
}

// ---------------------------------------------------------------- Joystick State

export const createCMPSRJoystickState = () => {
	const directionValues = new Map()
	let blueValue = 0
	let yellowX = 0
	let yellowY = 0
	let hasDirectional = false
	let hasYellow = false

	const compute = () => {
		let sumX = 0
		let sumY = 0
		let maxDir = 0
		let dominantDirection = null

		for (const [cc, unit] of directionValues) {
			if (unit <= 0) continue
			const dir = CMPSR_DIRECTION_MAP[cc]
			if (!dir) continue
			sumX += dir.dx * unit
			sumY += dir.dy * unit
			if (unit > maxDir) {
				maxDir = unit
				dominantDirection = dir
			}
		}

		let x = Math.max(-1, Math.min(1, sumX))
		let y = Math.max(-1, Math.min(1, sumY))
		let radius = Math.max(blueValue, Math.min(1, Math.hypot(x, y)))

		if (hasYellow && !hasDirectional && blueValue === 0) {
			x = yellowX
			y = yellowY
			radius = Math.min(1, Math.hypot(x, y))
		}

		// Blue mode is unidirectional (0..1); directional/Yellow modes are bipolar (-1..+1).
		const mode = hasDirectional && blueValue > 0 ? 'purple'
			: hasDirectional ? 'directional'
			: hasYellow ? 'yellow'
			: blueValue > 0 ? 'blue'
			: 'idle'

		const signedVertical = hasDirectional || hasYellow
			? (Math.abs(y) > 0.001 ? y : Math.abs(x) > 0.001 ? x : 0)
			: blueValue

		return {
			x,
			y,
			radius,
			signedVertical,
			blue: blueValue,
			mode,
			direction: dominantDirection?.id ?? (blueValue > 0 ? 'expression' : 'centre'),
			directionLabel: dominantDirection?.label ?? (blueValue > 0 ? 'All directions' : 'Centre'),
		}
	}

	return {
		update(cc, rawValue, settings = getCMPSRSettings()) {
			const clamped = Math.max(0, Math.min(127, Number(rawValue) || 0))
			const unit = clamped / 127
			if (cc === CMPSR_BLUE_CC) {
				blueValue = unit
				return { handled: true, ...compute() }
			}
			if (CMPSR_DIRECTION_MAP[cc]) {
				if (unit > 0) {
					directionValues.set(cc, unit)
					hasDirectional = true
				} else {
					directionValues.delete(cc)
					if (!directionValues.size) hasDirectional = false
				}
				return { handled: true, ...compute() }
			}
			if (settings?.yellowXCC !== null && cc === settings.yellowXCC) {
				yellowX = (clamped - 64) / 63
				hasYellow = Math.abs(yellowX) > 0.02 || Math.abs(yellowY) > 0.02
				return { handled: true, ...compute() }
			}
			if (settings?.yellowYCC !== null && cc === settings.yellowYCC) {
				yellowY = (clamped - 64) / 63
				hasYellow = Math.abs(yellowX) > 0.02 || Math.abs(yellowY) > 0.02
				return { handled: true, ...compute() }
			}
			return { handled: false, ...compute() }
		},
		getState: compute,
		reset() {
			directionValues.clear()
			blueValue = 0
			yellowX = 0
			yellowY = 0
			hasDirectional = false
			hasYellow = false
			return compute()
		},
	}
}

// ---------------------------------------------------------------- Musical Modulation

const modulatedPeople = new WeakMap()

const setAudioParamSmooth = (param, value, context) => {
	if (!param) return
	const now = context?.currentTime ?? 0
	if (typeof param.setTargetAtTime === 'function') {
		param.setTargetAtTime(value, now, 0.025)
	} else {
		param.value = value
	}
}

const applyEffectTarget = (person, target, signedAmount, unitAmount) => {
	switch (target) {
		case 'pitchbend':
			bendEyebrowInstrument(person.activeInstrument, Math.max(-1, Math.min(1, signedAmount)))
			return true
		case 'aftertouch':
			person.activeInstrument?.aftertouch?.(undefined, Math.max(0, Math.min(1, unitAmount)))
			return true
		case 'pan':
			if (person.stereoNode?.pan) {
				setAudioParamSmooth(person.stereoNode.pan, Math.max(-1, Math.min(1, signedAmount)), person.stereoNode.context)
				return true
			}
			return false
		case 'expression':
			if (person.gainNode?.gain) {
				const level = Math.max(0.15, Math.min(1, 0.35 + unitAmount * 0.65))
				setAudioParamSmooth(person.gainNode.gain, level, person.gainNode.context)
				return true
			}
			return false
		case 'filter':
		case 'reverb':
		case 'delay': {
			if (!person.eyebrowEffects?.update) return false
			const flag = target === 'filter' ? 'eyebrowLowPass' : target === 'reverb' ? 'eyebrowReverb' : 'eyebrowDelay'
			const baseRaise = Number.isFinite(person.data?.eyebrowsRaisedBy) ? person.data.eyebrowsRaisedBy : 0
			const amount = Math.max(baseRaise, Math.max(0, Math.min(1, unitAmount)))
			person.eyebrowEffects.update(
				{ ...(person.data ?? {}), eyebrowsRaisedBy: amount },
				{ ...(person.options ?? {}), [flag]: true }
			)
			return true
		}
		default:
			return false
	}
}

export const resetCMPSRModulationForPerson = person => {
	const previous = modulatedPeople.get(person)
	if (!previous) return
	modulatedPeople.delete(person)
	if (previous.pitchBend) {
		bendEyebrowInstrument(person.activeInstrument, 0)
	}
	if (previous.aftertouch) {
		person.activeInstrument?.aftertouch?.(undefined, 0)
	}
	if (previous.pan && person.stereoNode?.pan) {
		setAudioParamSmooth(person.stereoNode.pan, 0, person.stereoNode.context)
	}
	if (previous.eyebrowEffects && person.eyebrowEffects?.update) {
		person.eyebrowEffects.update(person.data ?? {}, person.options ?? {})
	}
}

export const applyCMPSRModulationToPerson = (person, joystickState, settings = getCMPSRSettings()) => {
	if (!person) return
	const target = settings.joystickTarget ?? 'pitchbend'
	const xTarget = settings.joystickXTarget ?? 'pan'
	const intensity = settings.joystickIntensity ?? 1

	const tracked = modulatedPeople.get(person) ?? {
		pitchBend: false,
		aftertouch: false,
		pan: false,
		eyebrowEffects: false,
	}

	if (target === 'off' && (xTarget === 'off' || xTarget === 'same')) {
		resetCMPSRModulationForPerson(person)
		return
	}

	const primarySigned = joystickState.signedVertical * intensity
	const primaryUnit = joystickState.radius * intensity
	const hasDistinctX = joystickState.mode !== 'blue' && xTarget !== 'off' && xTarget !== 'same' && xTarget !== target

	if (target !== 'off') {
		const applied = applyEffectTarget(person, target, primarySigned, primaryUnit)
		if (applied) {
			if (target === 'pitchbend') tracked.pitchBend = true
			if (target === 'aftertouch') tracked.aftertouch = true
			if (target === 'pan') tracked.pan = true
			if (target === 'filter' || target === 'reverb' || target === 'delay') tracked.eyebrowEffects = true
		}
	} else if (tracked.pitchBend) {
		bendEyebrowInstrument(person.activeInstrument, 0)
		tracked.pitchBend = false
	}

	if (hasDistinctX) {
		const xSigned = joystickState.x * intensity
		const xUnit = Math.abs(joystickState.x) * intensity
		const appliedX = applyEffectTarget(person, xTarget, xSigned, xUnit)
		if (appliedX) {
			if (xTarget === 'pitchbend') tracked.pitchBend = true
			if (xTarget === 'pan') tracked.pan = true
			if (xTarget === 'filter') tracked.eyebrowEffects = true
		}
	}

	modulatedPeople.set(person, tracked)
}

// ---------------------------------------------------------------- Button CC Actions

const cycleSelectElement = (select, delta = 1) => {
	if (!select || select.tagName !== 'SELECT') return false
	const options = Array.from(select.options).filter(option => !option.disabled && !option.parentElement?.disabled)
	if (!options.length) return false
	const current = Math.max(0, options.findIndex(option => option.value === select.value))
	const next = options[(current + delta + options.length) % options.length]
	select.value = next.value
	select.dispatchEvent(new Event('input', { bubbles: true }))
	select.dispatchEvent(new Event('change', { bubbles: true }))
	return next.textContent?.trim() || next.value
}

const nudgeRangeElement = (input, delta) => {
	if (!input) return false
	const min = input.min === '' ? -Infinity : Number(input.min)
	const max = input.max === '' ? Infinity : Number(input.max)
	const current = Number(input.value) || 0
	const next = Math.max(min, Math.min(max, current + delta))
	if (next === current) return false
	input.value = String(next)
	input.dispatchEvent(new Event('input', { bubbles: true }))
	input.dispatchEvent(new Event('change', { bubbles: true }))
	return String(next)
}

const CMPSR_PLAY_MODES = [INTEGRATION_NOTES, INTEGRATION_HARMONISE, INTEGRATION_ROOT]

export const triggerCMPSRButtonAction = (actionId, { port = null, people = [], root = globalThis.document } = {}) => {
	if (!actionId || actionId === 'none') return null
	switch (actionId) {
		case 'toggle-percussion':
		case 'toggle-quantise':
		case 'toggle-metronome':
		case 'toggle-mute': {
			const id = {
				'toggle-percussion': 'button-percussion',
				'toggle-quantise': 'button-quantise',
				'toggle-metronome': 'button-metronome',
				'toggle-mute': 'button-mute',
			}[actionId]
			const element = root?.getElementById?.(id)
			if (!element || element.disabled) return null
			element.click()
			return `${actionId.replace('toggle-', '')} ${element.checked ? 'on' : 'off'}`
		}
		case 'next-instrument':
		case 'prev-instrument': {
			const method = actionId === 'next-instrument' ? 'loadNextPreset' : 'loadPreviousPreset'
			let triggered = false
			for (const person of people) {
				if (typeof person?.activeInstrument?.[method] === 'function') {
					person.activeInstrument[method]()
					triggered = true
				} else if (typeof person?.[method] === 'function') {
					person[method]()
					triggered = true
				}
			}
			return triggered ? (actionId === 'next-instrument' ? 'Next instrument' : 'Previous instrument') : null
		}
		case 'cycle-integration-mode': {
			if (!port) return null
			const current = getMIDIDeviceIntegration(port)
			const index = CMPSR_PLAY_MODES.indexOf(current.mode)
			const nextMode = CMPSR_PLAY_MODES[(index + 1) % CMPSR_PLAY_MODES.length]
			setMIDIDeviceIntegration(port, { ...current, mode: nextMode })
			return `Mode: ${nextMode}`
		}
		case 'next-mtv': {
			const next = cycleSelectElement(root?.getElementById?.('select-mtv'), 1)
			return next ? `MTV: ${next}` : null
		}
		case 'next-viz': {
			const next = cycleSelectElement(root?.getElementById?.('select-viz'), 1)
			return next ? `Viz: ${next}` : null
		}
		case 'tempo-down':
		case 'tempo-up': {
			const value = nudgeRangeElement(root?.getElementById?.('tempo-input-range'), actionId === 'tempo-up' ? 5 : -5)
			return value ? `Tempo ${value} BPM` : null
		}
		default:
			return null
	}
}
