import {getMusicFactoryProfile} from './music-factory-profiles.js'
import {clampFactory as clamp, factoryHash, createFactoryIdentity, combineFactoryPlayers, composeFactoryStep} from './music-factory-score.js'
import {createDrumArranger} from '../timing/drum-arranger.js'
import {getPitchClassForKey} from './tuning/keys.js'

const MOVEMENT_THRESHOLD = 0.14

export const createMusicFactory = ({player, now=()=>performance.now(), onStatus=()=>{}, onMode=()=>{}, onProfile=()=>{}}) => {
	const slots = new Map(), identities = new Map(), frozenIdentities = new Set(), playerState = new Map()
	let settings = {}, enabled = false, profile = getMusicFactoryProfile(), arranger
	let seed = '', nextAt = null, lastDuration = null, step = 0, planBar = -1, lastSection = null
	let ensemble = combineFactoryPlayers([]), lastEnsemble = ensemble, lastPresent = null
	let ending = false, finished = false, endingBar = null, paused = false, status = ''
	const report = message => { if (message !== status) { status = message; onStatus(message) } }
	const reset = () => {
		player.stop(); nextAt = null; lastDuration = null; planBar = -1; lastSection = null
		ending = false; endingBar = null; step = 0; playerState.clear()
	}
	const setProfile = id => {
		profile = getMusicFactoryProfile(id)
		reset(); finished = false
		arranger = createDrumArranger({seed:`${seed}:${profile.id}`, groove:profile.groove,
			bpm:settings.bpm ?? profile.bpm, performanceControl:settings.performanceDrums !== false, performancePreset:profile.performance,
			rapidPercussion:settings.rapidPercussion === true,
			intent:{energy:0.4, density:0.4, fillChance:0.12, rollChance:0.06, chaos:0.04}})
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
		if (members.length) { lastEnsemble = ensemble; lastPresent = time }
		return ensemble
	}
	return {
		get enabled() { return enabled },
		get profile() { return profile },
		get drumArranger() { return arranger },
		get percussion() { return enabled && !paused && !finished && profile.drums && (ensemble.active || ending) },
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
				ensemble = combineFactoryPlayers([]); lastEnsemble = ensemble; lastPresent = null
			}
			if (wasEnabled !== enabled) {
				reset(); finished = false; lastPresent = null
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

			const active = mouthOpen || moving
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
				id, energy, brightness, tension, contour,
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
		tick({at, bpm, audioNow, lookahead=0.06}) {
			if (!enabled || paused || settings.muted || !Number.isFinite(at) || !(bpm > 0) || !Number.isFinite(audioNow)) return
			const current = activeEnsemble()
			player.express(current.members)
			if (!current.members.length && lastPresent == null) { report(`${profile.title} — waiting for players`); return }
			if (!current.members.length && now() - lastPresent > 3000 && !ending) ending = true
			if (finished) return
			const duration = 60 / bpm * profile.beats / profile.steps
			const horizon = at + Math.max(0, Math.min(0.15, lookahead))
			if (nextAt == null) nextAt = Math.max(audioNow + 0.005, horizon)
			if (lastDuration && lastDuration !== duration) nextAt = horizon + Math.max(0, nextAt - horizon) * duration / lastDuration
			lastDuration = duration
			if (nextAt < audioNow - 0.03) {
				const missed = Math.ceil((audioNow + 0.005 - nextAt) / duration)
				step += missed; nextAt += missed * duration
			}
			let budget = 32
			while (nextAt <= horizon + 1e-6 && budget-- > 0) {
				const bar = Math.floor(step / profile.steps), local = step % profile.steps
				if (bar !== planBar) {
					if (endingBar != null && bar > endingBar) {
						finished = true; reset(); finished = true
						report(`${profile.title} — finished. Choose New piece to begin again.`); return
					}
					if (ending) endingBar = bar
					planBar = bar
				}
				const activeInput = current.members.length ? current : lastEnsemble
				const slice = composeFactoryStep({
					profile, bar, step:local, root:getPitchClassForKey(settings.key ?? 0),
					ensemble:activeInput, identities, seed, ending, playerState
				})
				lastSection = slice.section
				for (const event of slice.events) {
					const eventTime = nextAt + (event.step - local) * duration
					const eventDuration = event.length * duration
					player.play(event, eventTime, eventDuration)
					if (event.person != null) {
						playerState.set(event.person, {sounding:true, lastPitch:event.pitch, lastStep:step})
					}
				}
				if (local === 0 || slice.events.length > 0) {
					if (ending) {
						report(`${profile.title} · ${slice.section}`)
					} else if (!current.active) {
						report(`${profile.title} · open mouth or move head to play`)
					} else {
						const count = current.activeMembers.length
						const who = slice.lead == null ? '' : ` · Player ${slice.lead + 1} leads`
						report(`${profile.title} · ${slice.section} · ${count} player${count === 1 ? '' : 's'}${who}`)
					}
				}
				step++; nextAt += duration
			}
		},
		finish() { if (enabled && lastPresent != null) ending = true },
		pause(value) { paused = value; if (paused) reset() },
		stop:reset,
		destroy() { enabled = false; paused = true; reset(); player.destroy(); slots.clear(); identities.clear(); frozenIdentities.clear() },
		getState:() => ({enabled, genre:profile.id, seed:factoryHash(seed), step, section:lastSection, players:ensemble.members.map(member => member.id), activePlayers:ensemble.activeMembers.map(member => member.id), finished})
	}
}
