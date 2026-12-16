import { PERCUSSION_VOICE_VARIANTS } from './fixtures/percussion-voice-variants.js'
import { PERCUSSION_RESEARCH_KITS, getPercussionPreset, PERCUSSION_SOUND_PRESET_GROUPS } from '../source/audio/synthesizers/percussion-presets.js'
import { DRUM_LAB_INSTRUMENTS } from '../source/tests/drum-preset-lab.js'
import { getHihatPair, RESEARCH_HIHATS_CLOSED } from '../source/audio/synthesizers/hihat-presets.js'
import { schedulePercussionPitchEnvelope, resolvePercussionPitchEnvelope } from '../source/audio/synthesizers/percussion-pitch-envelope.js'
import { cancelPercussionAutomation, schedulePercussionVibrato, partialDecay } from '../source/audio/synthesizers/percussion-articulation.js'

test('all 82 new voicings are reachable in the lab, with distinct parameter sets', () => {
	const available = new Set(DRUM_LAB_INSTRUMENTS.flatMap(instrument => instrument.presets.map(preset => preset.value.name)))
	const variants = Object.values(PERCUSSION_VOICE_VARIANTS).flat()
	expect(variants).toHaveLength(82)
	expect(new Set(variants.map(preset => preset.name)).size).toBe(82)
	for (const family of Object.values(PERCUSSION_VOICE_VARIANTS)) {
		expect(family.length).toBeGreaterThanOrEqual(4)
		const signatures = new Set()
		for (const { name, ...parameters } of family) {
			expect(available.has(name)).toBe(true)
			expect(parameters.length).toBeGreaterThan(parameters.attack ?? 0)
			signatures.add(JSON.stringify(parameters))
		}
		expect(signatures.size).toBe(family.length)
	}
})

test('new hat pairs resolve by name and preserve their open/closed articulation', () => {
	for (const closed of RESEARCH_HIHATS_CLOSED) {
		const pair = getHihatPair(closed)
		expect(pair.closed).toBe(closed)
		expect(pair.open.name).toBe(closed.name.replace('Closed', 'Open'))
		expect(pair.open.length).toBeGreaterThan(pair.closed.length)
	}
})

test('material kits have their own group and all named sounds exist', () => {
	const available = new Set(DRUM_LAB_INSTRUMENTS.flatMap(instrument => instrument.presets.map(preset => preset.value.name)))
	expect(PERCUSSION_RESEARCH_KITS).toHaveLength(5)
	expect(PERCUSSION_SOUND_PRESET_GROUPS.find(group => group.group === 'Circuit & Materials').presets).toHaveLength(5)
	for (const kit of PERCUSSION_RESEARCH_KITS) {
		expect(getPercussionPreset(kit.id)).toBe(kit)
		for (const name of Object.values(kit.kit)) if (name !== false) expect(available.has(name)).toBe(true)
	}
})

test('the resonator pitch sigh separates the fast knee from the slower settling pitch', () => {
	const parameter = { setValueAtTime:jest.fn(), exponentialRampToValueAtTime:jest.fn() }
	const timing = resolvePercussionPitchEnvelope({ pitchDecay:0.16, pitchSighTime:0.008, pitchSighRatio:1.12 }, 1, 1.5)
	schedulePercussionPitchEnvelope(parameter, { start:145, end:49.5 }, { ...timing, startAt:1 })
	expect(parameter.exponentialRampToValueAtTime.mock.calls[0][0]).toBeCloseTo(49.5 * 1.12)
	expect(parameter.exponentialRampToValueAtTime.mock.calls[0][1]).toBeCloseTo(1.008)
	expect(parameter.exponentialRampToValueAtTime.mock.calls[1][0]).toBe(49.5)
	expect(parameter.exponentialRampToValueAtTime.mock.calls[1][1]).toBeCloseTo(1.16)
})

test('breath vibrato has bounded automation and returns to neutral at release', () => {
	const parameter = { cancelScheduledValues:jest.fn(), setValueAtTime:jest.fn(), linearRampToValueAtTime:jest.fn() }
	schedulePercussionVibrato(parameter, { vibratoDepth:24, vibratoRate:6 }, 1, 10)
	expect(parameter.linearRampToValueAtTime.mock.calls.length).toBeLessThanOrEqual(99)
	let previous=1
	for (const [value,time] of parameter.linearRampToValueAtTime.mock.calls) {
		expect(Math.abs(value)).toBeLessThanOrEqual(24)
		expect(time).toBeGreaterThanOrEqual(previous)
		previous=time
	}
	expect(parameter.linearRampToValueAtTime).toHaveBeenLastCalledWith(0,10)
	expect(partialDecay({ partialDecayRatios:[0.8,0.4] },1)).toBe(0.4)
})

test('cancelPercussionAutomation holds active decay ramps when supported', () => {
	const modern = { cancelAndHoldAtTime:jest.fn(), cancelScheduledValues:jest.fn() }
	cancelPercussionAutomation(modern, 1.25)
	expect(modern.cancelAndHoldAtTime).toHaveBeenCalledWith(1.25)
	expect(modern.cancelScheduledValues).not.toHaveBeenCalled()

	const legacy = { cancelScheduledValues:jest.fn() }
	cancelPercussionAutomation(legacy, 1.5)
	expect(legacy.cancelScheduledValues).toHaveBeenCalledWith(1.5)
})
