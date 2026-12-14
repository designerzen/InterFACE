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

const nearestPitch = (pitches, target) => pitches.reduce((best, pitch) =>
	Math.abs(pitch - target) < Math.abs(best - target) ? pitch : best)

export const createFactoryIdentity = (seed, id, signature) => {
	const key = `${seed}:${id}:${signature}`
	return Object.freeze({id, seed:factoryHash(key), shift:Math.floor(unit(`${key}:shift`) * 3)})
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

// Only player attacks enter this memory. Generated parts can never feed themselves.
export const createFactoryArrangement = () => ({
	bar:-1, attacks:[], history:[], theme:[], chord:[], voicing:[], degree:null, lastAttackBar:-1
})

const beginBar = (music, bar, profile) => {
	if (music.bar === bar) return
	if (music.attacks.length) {
		music.history.unshift(music.attacks)
		if (music.history.length > profile.phraseBars) music.history.pop()
		// Remember a whole opening phrase, including each player's rhythm.
		if (music.theme.length < profile.phraseBars) music.theme.push(music.attacks)
	}
	music.attacks = []
	music.bar = bar
	music.position = bar % profile.phraseBars
	music.section = profile.form[Math.floor(bar / profile.phraseBars) % profile.form.length]
	const recall = music.section === 'return'
	const material = recall ? music.theme : music.history
	const index = recall || music.lastAttackBar < bar - 1 ? music.position : 0
	music.motif = material.length ? material[index % material.length] : []
}

const playerPitch = (member, scaleClasses) => {
	// The face mapping already includes this player's control mode, octave and key layout.
	if (Number.isInteger(member.note) && member.note >= 0 && member.note <= 127) return member.note
	const lane = PLAYER_LANES[member.id % PLAYER_LANES.length]
	const target = lane.min + clampFactory(member.contour ?? 0.5) * (lane.max - lane.min)
	return nearestPitch(buildPitchLattice(scaleClasses, lane.min, lane.max), target)
}

const chordFor = (degree, profile, root) => {
	const chord = Array.from({length:profile.chordSize}, (_, i) => degreePitch(degree + i * 2, profile.scale, 48 + root))
	if (profile.blues) {
		chord[1] = chord[0] + 4
		chord[2] = chord[0] + 7
	}
	return chord
}

// Find a close inversion, keeping common tones in the same voice where possible.
const voiceChord = (chord, previous) => {
	const notes = buildPitchLattice(chord, 46, 71)
	let best, cost = Infinity
	for (let i=0; i<=notes.length-chord.length; i++) {
		const candidate = notes.slice(i, i+chord.length)
		const distance = candidate.reduce((sum, note, j) => sum + Math.abs(note - (previous[j] ?? 51 + j * 4)), 0)
		if (distance < cost) { best = candidate; cost = distance }
	}
	return best
}

const harmonise = (music, profile, root, live, step, ending) => {
	const route = music.section === 'contrast' ? profile.contrast : profile.progression
	const suggested = route[music.bar % route.length]
	const half = profile.steps / 2
	const recent = step && music.attacks.length ? music.attacks : music.motif
	const accents = recent.filter(note => step ? note.step < half : note.step >= half)
	const input = accents.length ? accents : recent
	let best = -Infinity
	let degree = 0
	// Style supplies a preference. The current notes, then the preceding phrase, decide.
	for (let d=0; !ending && d<profile.scale.length; d++) {
		const classes = chordFor(d, profile, root).map(note => note % 12)
		let score = d === suggested ? 2 : 0
		if (d === music.degree) score += step ? 0.5 : -1
		for (const pitch of live) {
			if (classes.includes(pitch % 12)) score += 10
			if (classes[0] === pitch % 12) score += 2
		}
		for (const note of input) {
			if (classes.includes(note.pitch % 12)) score += (2 + note.velocity) / Math.sqrt(input.length)
		}
		if (score > best) { degree = d; best = score }
	}
	const chord = chordFor(degree, profile, root)
	// Alter the nearest voice for an accidental from the player's alternate
	// key layout. Leaving the natural alongside it creates a semitone clash.
	if (!ending && live.length) {
		for (const pitch of live) {
			if (profile.scale.includes(mod(pitch - root, 12))) continue
			const offsets = chord.map(note => mod(pitch - note + 6, 12) - 6)
			if (offsets.includes(0)) continue
			const index = offsets.indexOf(nearestPitch(offsets, 0))
			if (!live.some(note => mod(note - chord[index], 12) === 0)) chord[index] += offsets[index]
		}
	}
	music.degree = degree
	music.chord = chord
	music.voicing = voiceChord(chord, music.voicing)
}

export const composeFactoryStep = ({profile, bar, step, root=0, ensemble, identities, ending=false, playerState, music=createFactoryArrangement()}) => {
	beginBar(music, bar, profile)
	const {members, activeMembers, energy} = ensemble
	const section = ending ? 'ending' : music.section
	const foreground = activeMembers.length ? activeMembers : members
	const lead = foreground[Math.floor(bar / profile.phraseBars) % foreground.length]?.id ?? null
	const events = []
	const result = () => ({events, section, lead, chord:music.chord})
	if (!ending && !activeMembers.length && music.lastAttackBar < 0) return result()

	const add = (role, pitch, length, velocity, person=null) => {
		const tone = role === 'answer' ? (profile.harmonyTone === 'pluck' ? 'keys' : 'pluck') : profile[role+'Tone']
		events.push({id:[bar, role, person, step, events.length].join(':'), role, person,
			step:step + (step % 2 ? profile.swing : 0), pitch, length, velocity:clampFactory(velocity, 0.08, 0.9),
			tone, program:role === 'bass' ? 33 : role === 'harmony' ? 4 : role === 'answer' ? 10 : profile.program})
	}

	const live = []
	const scaleClasses = profile.scale.map(interval => root + interval)
	if (!ending) for (const member of activeMembers) {
		const pitch = playerPitch(member, scaleClasses)
		live.push(pitch)
		const state = playerState?.get(member.id)
		if (state?.sounding && state.lastPitch === pitch) continue
		const velocity = 0.24 + Math.max(member.mouth ?? 0, member.movement ?? 0, member.energy ?? 0) * 0.62
		add('lead', pitch, profile.steps - step, velocity, member.id)
		events[events.length - 1].held = true
		music.attacks.push({person:member.id, pitch, velocity, step})
		music.lastAttackBar = bar
	}

	const half = profile.steps / 2
	const {position, motif} = music
	const opening = section === 'statement' && position === 0
	const build = section === 'develop'
	const breakdown = section === 'contrast'
	const reprise = section === 'return'
	const split = !ending && profile.id !== 'ambient' && (opening || build || reprise || motif.length > 1)
	const change = step === 0 || !music.chord.length || (step === half && split)
	if (change) harmonise(music, profile, root, live, step, ending)
	const {chord, voicing} = music
	const bass = 36 + mod(chord[0], 12)
	if (ending) {
		if (step === 0) {
			add('bass', bass, profile.steps * 0.9, 0.48)
			for (const note of voicing) add('harmony', note, profile.steps * 0.9, 0.2)
		}
		return result()
	}

	// The rhythm section picks up attacks from the previous bar. Thin the bridge
	// and bring back the opening rhythm in the final section.
	const accent = motif.find(note => note.step === step)
	const bassIndex = profile.bass.indexOf(step)
	const pickup = accent && !opening && !breakdown && step > 0 && !profile.bass.includes(step - 1)
	if (change || (!breakdown && (bassIndex >= 0 || pickup))) {
		let note = bass
		if (!change && profile.id === 'jazz' && bassIndex >= 0) {
			note = degreePitch(music.degree + [0, 2, 4, 5][bassIndex % 4], profile.scale, 36 + root)
		} else if (!change && pickup) {
			note = nearestPitch(buildPitchLattice(chord, 33, 51), 36 + mod(accent.pitch, 12))
		} else if (!change && bassIndex % 2) note += mod(chord[2] - chord[0], 12)
		add('bass', note, breakdown ? half * 0.9 : pickup ? 0.9 : Math.min(3, profile.steps / profile.bass.length * 0.8), 0.37 + energy * 0.24)
	}

	const sustained = profile.harmonyTone === 'soft'
	const chordHit = breakdown ? step === 0 || (split && step === half)
		: profile.harmony.includes(step) || (change && (sustained || opening))
	if (chordHit) {
		const length = sustained || breakdown ? (split ? half : profile.steps) * 0.93 : profile.harmonyTone === 'pluck' ? 0.65 : 2.4
		const level = (opening ? 0.22 : 0.29) + energy * 0.18
		for (const note of voicing) add('harmony', note, length, level / Math.sqrt(voicing.length))
	}

	// Answer the player's rhythm in a separate register. Develop it as broken
	// chords, invert its contour in the bridge, then recall the opening phrase.
	if (motif.length && !opening && !events.some(event => event.person != null)) {
		const beat = Math.round(profile.steps / profile.beats)
		const offset = reprise || breakdown ? 0 : beat * (1 + (position % 2 === 0 ? 1 : 0))
		const sourceStep = mod(step - offset, profile.steps)
		const source = motif.find(note => note.step === sourceStep && note.person === lead)
			?? motif.find(note => note.step === sourceStep)
		const pulse = build && profile.lead.includes(step)
		if (source || pulse) {
			const origin = motif.find(note => note.person === source?.person) ?? motif[0]
			const interval = source ? source.pitch - origin.pitch : 0
			const shift = identities?.get(origin.person)?.shift ?? 0
			const target = 64 + mod(chord[0] - 64, 12) + (breakdown ? -interval : interval)
			const pitch = source ? nearestPitch(buildPitchLattice(step % beat ? scaleClasses : chord, 58, 84), target)
				: voicing[(profile.lead.indexOf(step) + position + shift) % voicing.length] + 12
			if (!live.includes(pitch)) add('answer', pitch, breakdown ? beat * 0.9 : 1.5 * profile.gate, 0.21 + (source?.velocity ?? energy) * 0.24)
		}
	}
	return result()
}

// Pure bar queries use the same attack detection and arrangement as live playback.
export const composeFactoryBar = options => {
	const {profile, bar} = options
	const music = createFactoryArrangement(), playerState = new Map(), events = []
	let slice
	for (let step=0; step<profile.steps; step++) {
		slice = composeFactoryStep({...options, bar, step, music, playerState})
		for (const event of slice.events) {
			events.push(event)
			if (event.person != null) playerState.set(event.person, {sounding:true, lastPitch:event.pitch})
		}
	}
	return {...slice, events}
}
