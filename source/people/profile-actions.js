import { int8CosineSimilarity } from '../../packages/photosynth/src/matcher.js'
import { applyProfileToPerson, extractProfileGeometryInt8, snapshotPersonProfileSettings } from './face-profiles.js'

const getPlayerLabel = person => person.displayName || `Player ${person.playerNumber + 1}`

// The name field shows "Player 1" until it is edited, which names a seat, not somebody
const isPlaceholderName = name => !name || /^player\s*\d+$/i.test(name.trim())

/**
 * Connects the face profile controls in each player's menu to the saved profiles
 * and to the matcher that decides which face plays which instrument.
 * @param {Object} dependencies
 * @param {PlayerProfileStore} dependencies.profiles
 * @param {PersonManager} dependencies.personManager
 * @param {Function} dependencies.sampleAppearance (prediction, now) => Int8Array|null
 * @param {{width:Number, height:Number}} dependencies.frameSize live camera size
 * @param {Function} dependencies.saveName (person, name) => void
 * @param {Function} dependencies.notify (message) => void
 * @param {Function} dependencies.refreshControls (person) => void
 */
export const createProfileActions = ({ profiles, personManager, sampleAppearance, frameSize, saveName, notify, refreshControls, onSwap, embeddingModel = () => null }) => {

	const setInlineStatus = (person, message) => {
		const status = person.controls?.querySelector('[data-profile-status]')
		if (status) status.textContent = message
	}

	const setStatus = (person, message) => {
		setInlineStatus(person, message)
		notify(message)
	}

	const refreshAllControls = () => personManager.people.forEach(person => person && refreshControls(person))

	const rename = (person, name) => {
		person.setDisplayName(name)
		saveName(person, name)
	}

	const resetPersonTrackingTransientState = person => {
		person?.motion?.invalidate?.()
		person?.poseTracker?.invalidate?.()
		person?.eyeInstrumentGesture?.reset?.()
	}

	const findSwapTarget = person => {
		const { people } = personManager
		const count = people.length
		if (count < 2) return null
		const from = person.personIndex
		// Search cyclically from the next slot so 3–4 players can swap pairwise,
		// preferring the next currently visible face before falling back to the next slot.
		for (let step = 1; step < count; step++)
		{
			const candidate = people[(from + step) % count]
			if (candidate && candidate !== person && candidate.alive) return candidate
		}
		return people[(from + 1) % count] ?? null
	}

	const save = person => {
		const prediction = person.data
		if (!prediction || !person.alive)
		{
			setStatus(person, 'Show your face to the camera first.')
			return null
		}
		if (isPlaceholderName(person.displayName))
		{
			setStatus(person, 'Type a name at the top of this menu, then choose Remember face again.')
			const input = person.controls?.querySelector('[data-person-action="displayName"]')
			input?.focus()
			input?.select?.()
			return null
		}

		const slot = personManager.getSlotState(person.personIndex)
		if (slot?.needsConfirmation) {
			setStatus(person, 'Confirm this player or swap faces before saving.')
			return null
		}
		let result
		try {
			result = profiles.saveProfile({
				id: person.matchedProfileId,
				name: person.displayName,
				preferredSlot: person.personIndex,
				settings: snapshotPersonProfileSettings(person),
				sample: {
					geometryInt8: extractProfileGeometryInt8(prediction, frameSize) ?? (slot?.hasGeom ? slot.geom : null),
					appearanceInt8: sampleAppearance(prediction, performance.now()) ?? (slot?.hasApp ? slot.app : null),
					embeddingInt8: slot?.hasEmb && !slot.missed && slot.stableFrames >= 3 ? slot.emb : null,
					embeddingModel: embeddingModel()
				}
			})
		} catch (error) {
			setStatus(person, error.message)
			return null
		}

		const { profile, updated } = result
		detachFromOthers(person, profile.id)
		person.matchedProfileId = profile.id
		rename(person, profile.name)
		personManager.bindProfileToSlot(person.personIndex, profile)
		refreshAllControls()
		const count = profile.templates.length
		setStatus(person, profiles.persistenceFailed ? 'Profile available for this session only. Local storage is unavailable.' : updated
			? `Updated ${profile.name} (${count} pose${count === 1 ? '' : 's'} saved locally, no photo stored).`
			: `Remembered ${profile.name} locally (no photo stored).`)
		return profile
	}

	const detachFromOthers = (person, profileId) => personManager.people.forEach(other => {
		if (other && other !== person && other.matchedProfileId === profileId)
		{
			other.matchedProfileId = null
			if (other.displayName === profiles.get(profileId)?.name) rename(other, '')
			personManager.unbindProfileFromSlot(other.personIndex)
		}
	})

	const assign = async (person, profileId) => {
		if (!profileId)
		{
			if (person.displayName === profiles.get(person.matchedProfileId)?.name) rename(person, '')
			person.matchedProfileId = null
			personManager.unbindProfileFromSlot(person.personIndex)
			refreshAllControls()
			setStatus(person, 'Unlinked profile (Guest).')
			return null
		}
		const profile = profiles.get(profileId)
		if (!profile) return null
		const slot = personManager.getSlotState(person.personIndex)
		const model = embeddingModel()
		const comparable = model && slot?.hasEmb && !slot.missed && slot.stableFrames >= 3
			? profile.templates.filter(t => t.e && t.m === model) : []
		const mismatch = comparable.length && comparable.every(t =>
			(int8CosineSimilarity(t.e, slot.emb) ?? 0) < profiles.minEmbeddingSim)
		detachFromOthers(person, profile.id)
		personManager.bindProfileToSlot(person.personIndex, profile)
		await applyProfileToPerson(person, profile)
		saveName(person, profile.name)
		refreshAllControls()
		setStatus(person, mismatch
			? `Loaded ${profile.name} manually. Face measurements differ from the saved profile.`
			: `Loaded profile ${profile.name}.`)
		return profile
	}

	const forget = person => {
		const id = person.matchedProfileId
		if (!id) return false
		const name = profiles.get(id)?.name
		profiles.remove(id)
		if (profiles.persistenceFailed) {
			profiles.load()
			setStatus(person, 'Could not delete the saved profile. Check local storage.')
			return false
		}
		personManager.clearProfileBindings(id)
		personManager.people.forEach(other => {
			if (other?.matchedProfileId === id) {
				other.matchedProfileId = null
				if (other.displayName === name) rename(other, '')
			}
		})
		refreshAllControls()
		setStatus(person, name ? `Forgot ${name}.` : 'Forgot saved profile.')
		return true
	}

	const forgetAll = person => {
		const existing = profiles.list()
		if (!existing.length) return false
		const namesById = new Map(existing.map(profile => [profile.id, profile.name]))
		try {
			profiles.clear()
		} catch {
			setStatus(person, 'Could not delete saved profiles. Check local storage.')
			return false
		}
		personManager.people.forEach(other => {
			if (!other) return
			const prevName = other.matchedProfileId ? namesById.get(other.matchedProfileId) : null
			other.matchedProfileId = null
			personManager.unbindProfileFromSlot(other.personIndex)
			if (prevName && other.displayName === prevName) rename(other, '')
		})
		refreshAllControls()
		setStatus(person, 'Forgot all saved profiles.')
		return true
	}

	let lastSwap = null
	const matcher = personManager.matcher
	const info = person => ({
		...matcher.ownership(person.personIndex, personManager.people.length),
		individual: matcher.lockedSlots.has(person.personIndex),
		undo: !!lastSwap?.includes(person),
		targets: personManager.people.flatMap((other, i) => other && other !== person
			? [[i, `Player ${i + 1}${other.displayName ? ' — ' + other.displayName : ''}`]] : [])
	})
	let lastUpdate = -Infinity
	const updateTracking = now => {
		if (now - lastUpdate < 250) return
		lastUpdate = now
		personManager.people.forEach(person => {
			const output = person?.controls?.querySelector('[data-tracking-status]')
			if (!output) return
			const { status, locked, needsConfirmation } = matcher.ownership(person.personIndex, personManager.people.length)
			const confirm = person.controls.querySelector('[data-person-action="confirmOwner"]')
			if (confirm) confirm.hidden = !needsConfirmation || status === 'Away'
			const label = needsConfirmation && status !== 'Away'
				? 'Tracking uncertain. Confirm this player or swap faces.'
				: `Tracking: ${status}${locked ? ' (locked)' : ''}`
			if (output.textContent !== label) output.textContent = label
		})
	}
	const swap = (person, target, undo = false) => {
		const other = target == null || target === '' ? findSwapTarget(person) : personManager.people[Number(target)]
		if (other === person || !personManager.people.includes(person)) return false
		if (!other) return false
		const from = person.personIndex
		personManager.swapPeopleSlots(from, other.personIndex)
		resetPersonTrackingTransientState(person)
		resetPersonTrackingTransientState(other)
		lastSwap = undo ? null : [person, other]
		onSwap?.(person, other)
		refreshAllControls()
		setInlineStatus(other, `Swapped face with ${getPlayerLabel(person)}.`)
		setStatus(person, `Swapped face with ${getPlayerLabel(other)}.`)
		return true
	}

	/**
	 * Keep a player in step with the matcher, which drops the profile link when somebody
	 * else takes the seat and adds one when it recognises a face. Runs every frame.
	 */
	const syncPerson = person => {
		const slot = personManager.getSlotState(person.personIndex)
		if (!slot || slot.profileId === person.matchedProfileId) return

		if (!slot.profileId)
		{
			const previous = profiles.get(person.matchedProfileId)
			person.matchedProfileId = null
			if (previous && person.displayName === previous.name)
			{
				rename(person, '')
				notify(`${getPlayerLabel(person)} is now a guest, no longer linked to ${previous.name}`)
			}
			refreshControls(person)
			return
		}

		const recognised = profiles.get(slot.profileId)
		if (!recognised) return
		applyProfileToPerson(person, recognised).then(() => {
			saveName(person, recognised.name)
			refreshControls(person)
			notify(`${recognised.name} recognised`)
		}).catch(error => console.error('Failed to apply recognised profile', error))
	}

	return {
		info, updateTracking, syncPerson,
		reset: () => { lastSwap = null; refreshAllControls() },
		handle: async (action, person, value) => {
			switch (action)
			{
				case 'save': return save(person)
				case 'assign': return assign(person, value)
				case 'forget': return forget(person)
				case 'forgetAll': return forgetAll(person)
				case 'swap': return swap(person, value)
				case 'undoSwap': {
					if (!lastSwap?.includes(person) || !lastSwap.every(p => personManager.people.includes(p))) return false
					return swap(person, lastSwap.find(p => p !== person).personIndex, true)
				}
				case 'trackingMode':
					if (!['performance', 'automatic', 'locked'].includes(value)) return false
					matcher.trackingMode = value
					refreshAllControls()
					onSwap?.()
					return true
				case 'playerLock':
					if (value === true || value === 'true') matcher.lockedSlots.add(person.personIndex)
					else matcher.lockedSlots.delete(person.personIndex)
					refreshAllControls()
					onSwap?.()
					return true
				case 'confirmOwner': {
					const ok = matcher.confirmOwner(person.personIndex)
					if (ok) {
						setStatus(person, 'Player confirmed.')
						person.controls?.querySelector('[data-person-action="recalibrateFace"]')?.focus()
					}
					return ok
				}
				case 'recalibrateFace': {
					const ok = matcher.recalibrate(person.personIndex)
					setStatus(person, ok ? 'Refreshing face measurements.' : 'Wait until tracking says Playing.')
					return ok
				}
				default: return null
			}
		}
	}
}
