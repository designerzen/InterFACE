import {getMusicFactoryProfile} from './music-factory-profiles.js'
import {clampFactory as clamp, factoryHash, createFactoryIdentity, combineFactoryPlayers, createFactoryArrangement, composeFactoryStep} from './music-factory-score.js'
import {createDrumArranger} from '../timing/drum-arranger.js'
import {getPitchClassForKey} from './tuning/keys.js'
import {getJoiningPulse, getPulseTime, hasLostPulseGrid} from '../timing/pulse-grid.js'

const MOVEMENT_THRESHOLD = 0.14

// Preserve the kit's native grid (e.g. 24 swing steps against 16 melody steps).
// Change the orchestration on that grid and pick up syncopations from the faces.
const createFactoryDrummer = (profile, seed, settings, music) => {
	const drums = createDrumArranger({seed:seed + ':' + profile.id, groove:profile.groove,
		phraseBars:profile.phraseBars, bpm:settings.bpm ?? profile.bpm,
		performanceControl:settings.performanceDrums !== false, performancePreset:profile.performance,
		rapidPercussion:settings.rapidPercussion === true,
		intent:{energy:0.4, density:0.4, fillChance:0.12, rollChance:0.06, chaos:0.04}})
	const grid = drums.getStepsPerBar()
	return {...drums, next(context) {
		const index = drums.getStep() + 1
		const step = index % grid
		const bar = Math.floor(index / grid)
		const position = bar % profile.phraseBars
		const section = profile.form[Math.floor(bar / profile.phraseBars) % profile.form.length]
		if (position === profile.phraseBars - 1 && step === 0) drums.requestFill(section === 'develop' ? 1 : 0.65)
		const parts = drums.next(context)
		const downbeat = step === 0
		const accent = music.motif?.find(note => Math.min(grid - 1, Math.round(note.step * grid / profile.steps)) === step)
		if (section === 'statement' && position === 0) {
			// Leave space to hear the first line before the backbeat comes in.
			for (const lane of drums.getActiveLanes()) if (lane !== 'kick') parts[lane] = 0
			parts.events = []
		} else if (section === 'contrast' && position < profile.phraseBars - 1) {
			// Strip back to a half-time pulse, with rim clicks answering the last phrase.
			for (const lane of drums.getActiveLanes()) parts[lane] = 0
			parts.events = []
			if (downbeat) parts.kick = 165
			if (step === Math.floor(grid / 2)) parts.snare = 132
			if (accent) parts.crossStick = 115
		} else {
			if (accent) parts.kick = Math.max(parts.kick ?? 0, Math.round(110 + accent.velocity * 105))
			if (section === 'develop') {
				// Echo the last accent on the next subdivision and trade the
				// backbeat between snare and clap, including on a held solo note.
				const last = music.motif?.at(-1)
				const reply = last && (Math.round(last.step * grid / profile.steps) + 1 + 2 * position) % grid
				if (step === reply) parts.kick = Math.max(parts.kick ?? 0, 145)
				if (step % 2 === 1) parts.hat = Math.max(parts.hat ?? 0, 90 + position * 5)
				if (position % 2 && parts.snare > 0) {
					parts.clap = Math.max(parts.clap ?? 0, parts.snare)
					parts.snare = 0
				}
			}
			if (section === 'return' && position === 0 && downbeat) parts.crash = 215
			// Protected genre patterns keep their original hits during fills. Give
			// the transition its own two strokes even on those kits.
			if (position === profile.phraseBars - 1 && step >= grid - 2) {
				parts[step === grid - 2 ? 'tomMidHigh' : 'tomFloorLow'] = section === 'develop' ? 190 : 140
			}
		}
		return parts
	}}
}

export const createMusicFactory = ({player, now=()=>performance.now(), onStatus=()=>{}, onMode=()=>{}, onProfile=()=>{}}) => {
	const slots = new Map(), identities = new Map(), frozenIdentities = new Set(), playerState = new Map()
	let settings = {}, enabled = false, profile = getMusicFactoryProfile(), arranger
	let seed = '', nextAt = null, nextPulse = null, lastDuration = null, step = 0, planBar = -1, lastSection = null
	let ensemble = combineFactoryPlayers([]), music = createFactoryArrangement()
	let ending = false, finished = false, endingBar = null, paused = false, status = ''
	const report = message => { if (message !== status) { status = message; onStatus(message) } }
	const reset = () => {
		player.stop(); nextAt = null; nextPulse = null; lastDuration = null; planBar = -1; lastSection = null
		ending = false; endingBar = null; step = 0; playerState.clear()
		music = createFactoryArrangement()
		arranger = enabled ? createFactoryDrummer(profile, seed, settings, music) : null
	}
	const setProfile = id => {
		profile = getMusicFactoryProfile(id)
		reset(); finished = false
		onProfile(profile)
	}
	const activeEnsemble = () => {
		const time = now()
		const maxPlayers = Math.max(1, Math.min(4, settings.players ?? 1))
		const members = [...slots.values()].filter(slot => slot.id < maxPlayers && time - slot.lastSeen < 1800)
			.sort((a,b) => a.id - b.id).map(slot => {
				const age = time - slot.lastSeen
				const decay = clamp(1 - Math.max(0, age - 500) / 1800)
				const staleGesture = age > 350
				return {
					...slot,
					energy:slot.energy * decay,
					mouth:staleGesture ? 0 : slot.mouth,
					mouthOpen:staleGesture ? false : slot.mouthOpen,
					movement:staleGesture ? 0 : slot.movement,
					moving:staleGesture ? false : slot.moving,
					active:staleGesture ? false : slot.active
				}
			})
		// Release any player whose slot departed or went stale while sounding.
		const activeIds = new Set(members.filter(member => member.active).map(member => member.id))
		for (const [id, state] of playerState) {
			if (state.sounding && !activeIds.has(id)) {
				state.sounding = false
				player.releasePerson?.(id)
			}
		}
		ensemble = combineFactoryPlayers(members)
		return ensemble
	}
	return {
		get enabled() { return enabled },
		get profile() { return profile },
		get drumArranger() { return arranger },
		get percussion() { return enabled && !paused && !finished && profile.drums && music.lastAttackBar >= 0 && endingBar == null },
		get ensemble() { return ensemble },
		get identities() { return identities },
		configure(next) {
			const wasEnabled = enabled, oldGenre = settings.musicFactoryGenre, oldSeed = seed
			const oldPerformance = settings.performanceDrums, oldRapid = settings.rapidPercussion
			settings = {...next}
			enabled = settings.musicFactory === true
			seed = String(settings.musicFactorySeed ?? 'photosynth')
			if (oldSeed !== seed) {
				identities.clear(); frozenIdentities.clear(); slots.clear(); playerState.clear()
				ensemble = combineFactoryPlayers([])
			}
			if (wasEnabled !== enabled) {
				reset(); finished = false
				if (enabled) slots.clear()
				onMode(enabled)
			}
			if (enabled && (!wasEnabled || oldGenre !== settings.musicFactoryGenre || oldSeed !== seed)) setProfile(settings.musicFactoryGenre)
			if (oldPerformance !== settings.performanceDrums) arranger?.setPerformanceControl(settings.performanceDrums !== false)
			if (oldRapid !== settings.rapidPercussion) arranger?.setRapidPercussion(settings.rapidPercussion === true)
			if (!enabled) report('Musical instrument — play notes directly')
			if (settings.muted) reset()
		},
		observe(id, prediction, time, person={}) {
			if (!enabled || id < 0 || id > 3 || !prediction || !Number.isFinite(time)) return
			const old = slots.get(id)
			if (old?.frame === prediction.time && prediction.time != null) return
			const observedAt = now()
			const elapsed = old ? Math.max(0, Math.min(0.25, (observedAt - old.time) / 1000)) : 0.1
			const motion = person.motion
			const activity = clamp(person.currentActivity ?? person.activity?.currentActivity ?? 0)
			const rawMovement = motion?.tracked
				? clamp((motion.translationSpeed + motion.rotationSpeed) * 0.35)
				: old && elapsed > 0
					? clamp((Math.abs((prediction.roll ?? 0) - old.roll) + Math.abs((prediction.pitch ?? 0) - old.pitch) + Math.abs((prediction.yaw ?? 0) - old.yaw) * 0.6) / elapsed * 0.25)
					: 0
			const moving = rawMovement >= MOVEMENT_THRESHOLD
			const movement = moving ? clamp((rawMovement - MOVEMENT_THRESHOLD) / (1 - MOVEMENT_THRESHOLD)) : 0

			const mouthCutOff = clamp(person.options?.mouthCutOff ?? 0.08, 0.03, 0.4)
			const rawMouth = Math.max(0, prediction.mouthRatio ?? 0)
			const mouthOpen = prediction.isMouthOpen === true || rawMouth > mouthCutOff
			const mouth = mouthOpen ? clamp((rawMouth - mouthCutOff * 0.5) / Math.max(0.25, 1 - mouthCutOff * 0.5)) : 0

			const ready = !person.options?.muted && !person.instrumentLoading && (!('hasInstrument' in person) || person.hasInstrument)
			const active = Boolean((mouthOpen || moving) && ready)
			const note = active ? person.getFaceNote?.(prediction)?.noteNumberForMIDI : undefined
			const brightness = clamp(prediction.happiness ?? prediction.mouthSmile ?? 0.4)
			const target = active ? clamp(mouth * 0.65 + movement * 0.55 + activity * 0.2, 0.15, 1) : 0
			const tau = active ? 0.08 : 0.16
			const alpha = 1 - Math.exp(-elapsed / tau)
			const energy = old ? old.energy + (target - old.energy) * alpha : target

			const pitch = prediction.pitch ?? 0
			const roll = prediction.roll ?? 0
			const yaw = prediction.yaw ?? 0
			const contour = clamp(0.5 + pitch * 0.55 + roll * 0.25)
			const tension = clamp(Math.abs(person.pitchBendValue != null ? person.pitchBendValue - 1 : prediction.eyebrowsRaisedBy ?? yaw))

			const slot = {
				id, energy, brightness, tension, contour, note,
				pan:clamp(roll, -0.6, 0.6),
				mouth, mouthOpen, movement, moving, active,
				roll, pitch, yaw, lastSeen:observedAt, time:observedAt, frame:prediction.time,
				samples:(old?.samples ?? 0) + 1, signature:(old?.signature ?? 0) + mouth + brightness + movement
			}
			slots.set(id, slot)

			// Immediately release held notes when the player closes their mouth and stops moving.
			if (old?.active && !active) {
				const state = playerState.get(id)
				if (state) state.sounding = false
				player.releasePerson?.(id)
			}

			// Freeze a coarse session signature after several frames; later expressions never reseed it.
			if (!identities.has(id) || (!frozenIdentities.has(id) && slot.samples === 12)) {
				identities.set(id, createFactoryIdentity(seed, id, Math.round(slot.signature / slot.samples * 8)))
				if (slot.samples === 12) frozenIdentities.add(id)
			}
			if (finished && old && now() - old.lastSeen > 1800) { finished = false; reset() }
		},
		tick({at, bpm, audioNow, lookahead=0.06, grid=null}) {
			if (!enabled || paused || settings.muted || !Number.isFinite(at) || !(bpm > 0) || !Number.isFinite(audioNow)) return
			const current = activeEnsemble()
			player.express(current.members)
			if (finished) return
			if (music.lastAttackBar < 0 && !current.active) {
				report(profile.title + (current.members.length ? ' · open mouth or move head to start' : ' — waiting for players'))
				return
			}
			if (!current.members.length) ending = true
			const duration = 60 / bpm * profile.beats / profile.steps
			const horizon = at + Math.max(0, Math.min(0.15, lookahead))
			const stepPulses = grid ? grid.pulsesPerBeat * profile.beats / profile.steps : 0
			if (grid) {
				if (nextPulse == null || hasLostPulseGrid(grid, nextPulse, stepPulses)) {
					nextPulse = getJoiningPulse(grid, at, nextPulse == null ? nextAt : null)
				}
				nextAt = getPulseTime(grid, at, nextPulse)
			} else nextPulse = null
			if (nextAt == null) nextAt = Math.max(audioNow + 0.005, horizon)
			if (!grid && lastDuration && lastDuration !== duration) nextAt = horizon + Math.max(0, nextAt - horizon) * duration / lastDuration
			lastDuration = duration
			if (nextAt < audioNow - 0.03) {
				const missed = Math.ceil((audioNow + 0.005 - nextAt) / duration)
				step += missed; nextAt += missed * duration
				if (grid) nextPulse += missed * stepPulses
			}
			let budget = 32
			while (nextAt <= horizon + 1e-6 && budget-- > 0) {
				const bar = Math.floor(step / profile.steps), local = step % profile.steps
				if (bar !== planBar) {
					if (endingBar != null && bar > endingBar) {
						reset(); finished = true
						report(`${profile.title} — finished. Choose New piece to begin again.`); return
					}
					// Complete a whole form through rests. Keep playing if the last section
					// still contains live input, otherwise resolve instead of looping forever.
					const formBars = profile.phraseBars * profile.form.length
					if (bar && bar % formBars === 0 && !current.active && music.lastAttackBar < bar - profile.phraseBars) ending = true
					if (ending) {
						endingBar = bar
						for (const [id, state] of playerState) {
							if (state.sounding) player.releasePerson?.(id, nextAt)
							state.sounding = false
						}
					}
					planBar = bar
				}
				const slice = composeFactoryStep({
					profile, bar, step:local, root:getPitchClassForKey(settings.key ?? 0),
					ensemble:current, identities, ending:endingBar != null, playerState, music
				})
				lastSection = slice.section
				for (const event of slice.events) {
					const eventTime = grid ? Math.max(audioNow, nextAt + (event.step - local) * duration)
						: nextAt + (event.step - local) * duration
					const eventDuration = event.length * duration
					const played = player.play(event, eventTime, eventDuration)
					if (event.person != null) {
						playerState.set(event.person, {sounding:played !== false, lastPitch:event.pitch})
					}
				}
				if (local === 0) {
					const who = slice.lead == null || endingBar != null ? '' : ' · Player ' + (slice.lead + 1) + ' leads'
					report(profile.title + ' · ' + slice.section + who)
				}
				step++; nextAt += duration
				if (grid) nextPulse += stepPulses
			}
		},
		finish() { if (enabled && music.lastAttackBar >= 0) ending = true },
		pause(value) { paused = value; if (paused) reset() },
		stop:reset,
		destroy() { enabled = false; paused = true; reset(); player.destroy(); slots.clear(); identities.clear(); frozenIdentities.clear() },
		getState:() => ({enabled, genre:profile.id, seed:factoryHash(seed), step, section:lastSection, players:ensemble.members.map(member => member.id), activePlayers:ensemble.activeMembers.map(member => member.id), finished})
	}
}
