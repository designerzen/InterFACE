export const clampFactory = (value, min=0, max=1) => Math.min(max, Math.max(min, Number.isFinite(value) ? value : min))
export const factoryHash = value => {
	let hash = 2166136261
	for (const letter of String(value)) hash = Math.imul(hash ^ letter.charCodeAt(0), 16777619)
	return hash >>> 0
}
const unit = key => factoryHash(key) / 4294967296
const mod = (value, length) => ((value % length) + length) % length
const degreePitch = (degree, scale, root) => root + scale[mod(degree, scale.length)] + 12 * Math.floor(degree / scale.length)

const PLAYER_LANES = Object.freeze([
	{min:57, max:81}, // Player 1: main lead register
	{min:60, max:84}, // Player 2: upper counter-melody
	{min:48, max:72}, // Player 3: mid-low harmonic/arpeggio lane
	{min:64, max:88}  // Player 4: high shimmer/answer lane
])

export const isFactoryMemberActive = member => {
	if (!member) return false
	if (typeof member.active === 'boolean') return member.active
	if (member.mouthOpen !== undefined || member.mouth !== undefined || member.movement !== undefined) {
		return Boolean(member.mouthOpen) || (member.mouth ?? 0) > 0.08 || (member.movement ?? 0) >= 0.14
	}
	return (member.energy ?? 0) > 0.05
}

const buildPitchLattice = (pitchClasses, min, max) => {
	const set = new Set(pitchClasses.map(pc => mod(pc, 12)))
	const pitches = []
	for (let midi = min; midi <= max; midi++) {
		if (set.has(mod(midi, 12))) pitches.push(midi)
	}
	return pitches
}

const nearestPitch = (pitches, target, avoid=null, nudge=0) => {
	if (!pitches.length) return Math.round(clampFactory(target, 28, 96))
	let bestIndex = 0, bestDistance = Infinity
	for (let i = 0; i < pitches.length; i++) {
		const distance = Math.abs(pitches[i] - target)
		if (distance < bestDistance) { bestDistance = distance; bestIndex = i }
	}
	if (avoid != null && pitches[bestIndex] === avoid && nudge !== 0 && pitches.length > 1) {
		const shifted = clampFactory(bestIndex + (nudge > 0 ? 1 : -1), 0, pitches.length - 1)
		return pitches[shifted]
	}
	return pitches[bestIndex]
}

export const createFactoryIdentity = (seed, id, signature) => {
	const key = `${seed}:${id}:${signature}`
	const motif = [0, 2, 1, 4].map((degree, index) => degree + (index && unit(`${key}:${index}`) > 0.6 ? 1 : 0))
	return Object.freeze({id, seed:factoryHash(key), motif:Object.freeze(motif), shift:Math.floor(unit(`${key}:shift`) * 3)})
}

export const combineFactoryPlayers = players => {
	const members = players.slice(0, 4)
	const activeMembers = members.filter(isFactoryMemberActive)
	const average = key => members.length ? members.reduce((sum, player) => sum + clampFactory(player[key]), 0) / members.length : 0
	const energy = average('energy')
	return {members, activeMembers, active:activeMembers.length > 0, energy, tension:average('tension'), brightness:average('brightness'),
		contrast:members.length ? Math.max(...members.map(player => player.energy)) - Math.min(...members.map(player => player.energy)) : 0,
		// This is the contract already consumed by the expressive percussion arranger.
		noteVelocity:activeMembers.length ? energy : 0, pitchBend:average('tension')}
}

const buildBarContext = ({profile, bar, root=0, ensemble, ending=false}) => {
	const {members} = ensemble
	const sectionIndex = Math.floor(bar / profile.phraseBars) % profile.form.length
	const section = ending ? 'ending' : profile.form[sectionIndex]
	const route = section === 'contrast' ? profile.contrast : profile.progression
	const degree = ending ? 0 : route[bar % route.length]
	const scale = profile.scale
	const chord = Array.from({length:profile.chordSize}, (_, i) => degreePitch(degree + i * 2, scale, 48 + root))
	if (profile.blues) {
		chord[1] = chord[0] + 4; chord[2] = chord[0] + 7
	}
	const extendedChord = [...chord, degreePitch(degree + 6, scale, 48 + root)]
	const phrase = Math.floor(bar / profile.phraseBars)
	const leadIndex = members.length ? phrase % members.length : 0
	const lead = members[leadIndex] ?? null
	const scaleClasses = scale.map(interval => mod(root + interval, 12))
	const chordClasses = chord.map(note => mod(note, 12))
	const extendedClasses = extendedChord.map(note => mod(note, 12))
	return {section, degree, scale, chord, leadIndex, lead, scaleClasses, chordClasses, extendedClasses}
}

const shouldMemberTriggerOnStep = (profile, member, step, activeIndex, activeCount, playerState) => {
	const state = playerState?.get?.(member.id)
	const mouth = clampFactory(member.mouth ?? (member.mouthOpen ? member.energy ?? 0.5 : 0))
	const movement = clampFactory(member.movement ?? 0)
	const leadSteps = profile.lead
	const leadSlot = leadSteps.indexOf(step)
	const isCoreStep = leadSlot !== -1

	// Immediate responsiveness: if the player just opened their mouth or started moving
	// and has no note sounding yet, attack on this quantized step without waiting for a sparse grid slot.
	if (playerState && !state?.sounding) {
		return true
	}

	// Sparse profiles with more active players than lead slots: give each active player an interlocking step.
	if (activeCount > 1 && leadSteps.length < activeCount) {
		const offsetStep = Math.min(profile.steps - 1, Math.floor(activeIndex * profile.steps / activeCount))
		return step === offsetStep
	}

	// Fast head movement unlocks extra rhythmic subdivisions between profile lead steps (solo or duet).
	if (!isCoreStep) {
		if (movement >= 0.55 && activeCount <= 2) {
			const subdivision = Math.max(1, Math.floor(profile.steps / 8))
			return step % subdivision === 0
		}
		return false
	}

	// With multiple active players, interlock lead steps so the ensemble weaves together instead of stacking every attack.
	if (activeCount >= 3) {
		return leadSlot % activeCount === activeIndex
	}
	if (activeCount === 2 && leadSteps.length >= 4) {
		return leadSlot % 2 === activeIndex
	}

	// Solo player with mouth held open and minimal head movement: play primary groove pulses for smooth phrasing.
	if (mouth > 0.08 && movement < 0.2 && leadSteps.length > 4) {
		return leadSlot % 2 === 0 || leadSlot === leadSteps.length - 1
	}

	return true
}

export const composeFactoryStep = ({profile, bar, step, root=0, ensemble, identities, seed, ending=false, playerState=null}) => {
	const {members, energy} = ensemble
	if (!members.length) return {events:[], section:'waiting', lead:null, chord:[]}
	const ctx = buildBarContext({profile, bar, root, ensemble, ending})
	const {section, degree, scale, chord, lead, scaleClasses, chordClasses, extendedClasses} = ctx
	const activeMembers = ensemble.activeMembers ?? members.filter(isFactoryMemberActive)
	const hasActivity = activeMembers.length > 0
	const events = []

	const add = (role, person, eventStep, pitch, length, velocity) => {
		const swing = eventStep % 2 === 1 ? profile.swing : 0
		events.push({id:`${bar}:${role}:${person}:${eventStep}:${events.length}`, role, person, step:eventStep + swing,
			pitch:Math.round(clampFactory(pitch, 28, 96)), length:Math.max(0.2, Math.min(length, profile.steps * 2)),
			velocity:clampFactory(velocity, 0.08, 0.9), tone:profile[`${role}Tone`], program:role === 'bass' ? 33 : role === 'harmony' ? 4 : profile.program})
	}

	// Accompaniment (bass + harmony) follows the players: stay quiet when nobody is actively playing.
	if (ending || hasActivity) {
		const bassSteps = ending ? [0] : profile.bass
		const bassIndex = bassSteps.indexOf(step)
		if (bassIndex !== -1) {
			let bass = chord[0] - 12
			if (!ending && profile.id === 'jazz') bass = degreePitch(degree + [0, 2, 4, 5][bassIndex % 4], scale, 36 + root)
			else if (!ending && bassIndex % 2) bass = chord[2] - 12
			add('bass', null, step, bass, ending ? profile.steps : Math.min(3, profile.steps / bassSteps.length * 0.8), 0.3 + energy * 0.22)
		}
		const harmonySteps = ending ? [0] : profile.harmony
		if (harmonySteps.includes(step)) {
			const sustained = profile.harmonyTone === 'soft'
			const length = ending || sustained ? profile.steps * 0.92 : profile.harmonyTone === 'pluck' ? 0.65 : 2.4
			const voiced = chord.map(note => note > 65 ? note - 12 : note)
			for (const note of voiced) add('harmony', null, step, note, length, (0.24 + energy * 0.14) / Math.sqrt(voiced.length))
		}
	}

	if (ending) {
		if (step === 0 && lead) {
			add('lead', lead.id, 0, degreePitch(0, scale, 72 + root), profile.steps * 0.8, 0.45)
		}
		return {events, section, lead:lead?.id ?? null, chord}
	}

	if (!hasActivity) {
		return {events, section, lead:lead?.id ?? null, chord}
	}

	const isAnchorStep = step === 0 || step === profile.lead[0] || step === profile.lead[profile.lead.length - 1]
	const nextLeadAfter = currentStep => profile.lead.find(s => s > currentStep) ?? profile.steps

	for (const [activeIndex, member] of activeMembers.entries()) {
		if (!shouldMemberTriggerOnStep(profile, member, step, activeIndex, activeMembers.length, playerState)) continue

		const lane = PLAYER_LANES[member.id % PLAYER_LANES.length]
		const contour = clampFactory(member.contour ?? 0.5)
		const tension = clampFactory(member.tension ?? 0)
		const mouth = clampFactory(member.mouth ?? (member.mouthOpen ? member.energy ?? 0.5 : 0))
		const movement = clampFactory(member.movement ?? 0)
		const identity = identities?.get?.(member.id)
		const state = playerState?.get?.(member.id)

		// Continuous contour maps head pitch/roll directly across the player's register,
		// snapped to chord tones on strong beats and scale tones on passing beats.
		const targetMidi = lane.min + contour * (lane.max - lane.min)
		const activeClasses = isAnchorStep
			? (tension > 0.5 ? extendedClasses : chordClasses)
			: scaleClasses
		const lattice = buildPitchLattice(activeClasses, lane.min, lane.max)
		const avoidPitch = movement >= 0.35 ? state?.lastPitch : null
		const direction = (member.roll ?? 0) >= 0 ? 1 : -1
		let pitch = nearestPitch(lattice, targetMidi, avoidPitch, direction)

		// Subtle deterministic colour shift for contrast section when contour is neutral
		if (section === 'contrast' && identity && !isAnchorStep && Math.abs(contour - 0.5) < 0.08) {
			const idx = lattice.indexOf(pitch)
			if (idx !== -1) {
				const offset = identity.motif[step % identity.motif.length] % 2 ? 1 : -1
				pitch = lattice[clampFactory(idx + offset, 0, lattice.length - 1)]
			}
		}

		const gap = Math.max(1, nextLeadAfter(step) - step)
		const articulation = (member.mouthOpen && movement < 0.25) ? 1.25 : movement >= 0.55 ? 0.65 : 1
		const length = Math.max(0.35, gap * profile.gate * articulation)
		const drive = Math.max(mouth, movement, member.energy ?? 0)
		const velocity = clampFactory(0.24 + drive * 0.62, 0.16, 0.9)

		add('lead', member.id, step, pitch, length, velocity)
	}

	return {events:events.sort((a,b) => a.step - b.step), section, lead:lead?.id ?? null, chord}
}

// Pure bar queries: previewing, reordering or skipping bars cannot consume randomness.
export const composeFactoryBar = ({profile, bar, root=0, ensemble, identities, seed, ending=false}) => {
	const {members} = ensemble
	if (!members.length) return {events:[], section:'waiting', lead:null}
	const events = []
	let section = 'waiting', lead = null, chord = []
	for (let step = 0; step < profile.steps; step++) {
		const slice = composeFactoryStep({profile, bar, step, root, ensemble, identities, seed, ending})
		section = slice.section
		lead = slice.lead
		chord = slice.chord
		events.push(...slice.events)
	}
	return {events:events.sort((a,b) => a.step - b.step), section, lead, chord}
}
