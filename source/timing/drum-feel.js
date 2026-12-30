import { getJoiningPulse, getPulseTime, hasLostPulseGrid, PULSE_GRID_LATE_SECONDS, PULSE_GRID_SAFETY_SECONDS } from './pulse-grid.js'

const gcd = (a, b) => b ? gcd(b, a % b) : a
export const lcm = (a, b) => a / gcd(a, b) * b

export const DRUM_FEELS = Object.freeze({
	straight:{ variation:0.025, colours:['clap'], ghost:false, accents:{hat:[1,0.86,0.94,0.82]}, laneOffsets:{hat:[0,0.002,0,0.003]}, phraseLift:0.02 },
	breaks:{ variation:0.06, colours:['rimshot', 'snareElectric'], ghost:true, delays:{snare:0.004, clap:0.004}, accents:{hat:[1,0.8,0.94,0.84]}, laneOffsets:{hat:[0,0.006,0.002,0.004]}, phraseLift:0.035 },
	garage:{ variation:0.045, colours:['clap'], ghost:true, swing:0.18, delays:{snare:0.003}, accents:{hat:[1,0.82,0.94,0.86]}, laneOffsets:{hat:[0,0.004,0.002,0.006]}, phraseLift:0.03 },
	jazz:{ variation:0.055, colours:['crossStick'], ghost:true, delays:{snare:0.006}, openHats:false, accents:{ride:[1,0.86,0.92]}, laneOffsets:{ride:[0,0.004,0.002]}, phraseLift:0.025 },
	reggae:{ variation:0.035, colours:[], ghost:false, delays:{snare:0.008}, openHats:false },
	brazilian:{ variation:0.04, colours:[], ghost:false, delays:{cabasa:0.002, tambourine:0.002}, openHats:false },
	colombian:{ variation:0.035, colours:[], ghost:false, openHats:false },
	cuban:{ variation:0.035, colours:[], ghost:false, openHats:false },
	westAfrican:{ variation:0.04, colours:[], ghost:false, openHats:false },
	asymmetric:{ variation:0.025, colours:[], ghost:false, openHats:false },
	tala:{ variation:0.035, colours:[], ghost:false, openHats:false },
	flamenco:{ variation:0.04, colours:[], ghost:false, openHats:false },
})

export const getDrumGrid = (groove, options={}) => {
	const stepsPerBar = Math.max(1, Math.floor(groove?.stepsPerBar ?? options.stepsPerBar ?? 16))
	const meter = groove?.meter ?? [4, 4]
	const quarterBeats = meter[0] * 4 / meter[1]
	return { stepsPerBar, quarterBeats, stepsPerBeat:stepsPerBar / quarterBeats }
}

// Compile additive group boundaries and lane timing only when a preset changes.
export const compileDrumFeel = (groove, grid) => {
	const profile = { ...DRUM_FEELS[groove?.feel ?? 'straight'], ...groove?.feelOptions }
	const groups = groove?.groups ?? Array(Math.max(1, Math.round(grid.quarterBeats))).fill(1)
	const total = groups.reduce((sum, value) => sum + value, 0)
	const strong = new Uint8Array(grid.stepsPerBar)
	let cursor = 0
	for (const group of groups) {
		strong[Math.round(cursor / total * grid.stepsPerBar) % grid.stepsPerBar] = 1
		cursor += group
	}
	const swingable = grid.stepsPerBeat % 4 === 0
	const pulses = profile.pulseOffsets
	// Templates describe one quarter-note pulse, independently of grid size.
	const sample = (values, step, fallback) => values?.length
		? values[Math.floor((step / grid.stepsPerBeat % 1) * values.length + 1e-6) % values.length]
		: fallback
	const expressiveOffsets = Array.from({length:grid.stepsPerBar}, (_, step) =>
		Object.fromEntries(Object.entries(profile.laneOffsets ?? {}).map(([lane, values]) => [
			lane, Math.max(0, Math.min(0.08 / grid.stepsPerBeat, sample(values, step, 0)))
		])))
	const accents = Array.from({length:grid.stepsPerBar}, (_, step) =>
		Object.fromEntries(Object.entries(profile.accents ?? {}).map(([lane, values]) => [
			lane, Math.max(0.5, Math.min(1.2, sample(values, step, 1)))
		])))
	const offsets = Array.from({length:grid.stepsPerBar}, (_, step) => {
		const sixteenth = step / grid.stepsPerBeat * 4
		const offbeat = swingable && Math.abs(sixteenth - Math.round(sixteenth)) < 1e-6 && Math.round(sixteenth) % 2 === 1
		const phase = pulses?.length ? step * pulses.length / grid.stepsPerBar : 0
		const index = Math.floor(phase)
		const pulse = pulses?.length ? pulses[index] + (pulses[(index + 1) % pulses.length] - pulses[index]) * (phase - index) : 0
		return { pulse, hat:offbeat ? (profile.swing ?? 0) / 4 : 0 }
	})
	return { ...profile, strong, offsets, expressiveOffsets, accents, swingable, delays:profile.delays ?? {} }
}

export const getDrumPartTime = (parts, lane, triggerAt) => triggerAt
	+ ((parts.offsets?.[lane] ?? 0) + (parts.offsets?.pulse ?? 0)) * (parts.quarterDuration ?? 0)
	+ (parts.laneDelays?.[lane] ?? 0)
	+ (parts.swingOffset ?? 0)
	+ (parts.expressiveOffsets?.[lane] ?? 0) * (parts.quarterDuration ?? 0) * (parts.feelAmount ?? 1)

// Reuse existing clock callbacks. Missed steps advance phase without replaying
// stale audio. The same small output array is reused even on empty clock ticks.
export const createDrumStepScheduler = () => {
	let source, nextAt, previousDuration, nextPulse, joinPulse
	const times = []
	const advanceOnGrid = ({arranger, tickAt, bpm, now, horizon, grid}) => {
		const stepPulses = arranger.getStepDuration(bpm) * bpm / 60 * grid.pulsesPerBeat
		if (source !== arranger || nextPulse === undefined || hasLostPulseGrid(grid, nextPulse, stepPulses)) {
			nextPulse = joinPulse >= grid.pulse ? joinPulse :
				getJoiningPulse(grid, tickAt, source === arranger && nextPulse === undefined ? nextAt : undefined)
			joinPulse = undefined
			source = arranger
		}
		const lateBy = now - getPulseTime(grid, tickAt, nextPulse)
		if (lateBy > PULSE_GRID_LATE_SECONDS) {
			const missed = Math.ceil((lateBy + PULSE_GRID_SAFETY_SECONDS) / (stepPulses * grid.pulseDuration))
			arranger.skipSteps(missed)
			nextPulse += missed * stepPulses
		}
		nextAt = getPulseTime(grid, tickAt, nextPulse)
		while (nextAt <= horizon + 1e-6 && times.length < 4) {
			times.push(Math.max(nextAt, now + PULSE_GRID_SAFETY_SECONDS))
			nextPulse += stepPulses
			nextAt = getPulseTime(grid, tickAt, nextPulse)
		}
		return times
	}
	return {
		/** @param {Number} [joinAt] beat of a pulse grid to begin on, instead of the next one */
		reset(joinAt) { source = undefined; nextAt = undefined; nextPulse = undefined; joinPulse = joinAt },
		/** @param {import('./pulse-grid.js').PulseGrid} [options.grid] follow counted clock pulses */
		advance({arranger, tickAt, bpm, now, lookahead=0, grid=null}) {
			times.length = 0
			if (!arranger || !Number.isFinite(tickAt) || !(bpm > 0)) return times
			const horizon = tickAt + lookahead
			if (grid) return advanceOnGrid({arranger, tickAt, bpm, now, horizon, grid})
			const duration = arranger.getStepDuration(bpm)
			if (nextPulse !== undefined) {
				nextPulse = undefined
				previousDuration = duration
			}
			if (source !== arranger) {
				source = arranger
				nextAt = horizon
				previousDuration = duration
			} else if (duration !== previousDuration) {
				nextAt = horizon + Math.max(0, nextAt - horizon) / previousDuration * duration
				previousDuration = duration
			}
			if (nextAt < now + 0.003) {
				const missed = Math.ceil((now + 0.003 - nextAt) / duration)
				arranger.skipSteps(missed)
				nextAt += missed * duration
			}
			while (nextAt <= horizon + 1e-6 && times.length < 4) {
				times.push(nextAt)
				nextAt += duration
			}
			return times
		},
	}
}
