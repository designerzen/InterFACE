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
export const createProfileActions = ({ profiles, personManager, sampleAppearance, frameSize, saveName, notify, refreshControls }) => {

	const setStatus = (person, message) => {
		const status = person.controls?.querySelector('[data-profile-status]')
		if (status) status.textContent = message
		notify(message)
	}

	const refreshAllControls = () => personManager.people.forEach(person => person && refreshControls(person))

	const rename = (person, name) => {
		person.setDisplayName(name)
		saveName(person, name)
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
					embeddingInt8: slot?.hasEmb ? slot.emb : null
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
		setStatus(person, updated
			? `Updated ${profile.name} (${count} pose${count === 1 ? '' : 's'} saved locally, no photo stored).`
			: `Remembered ${profile.name} locally (no photo stored).`)
		return profile
	}

	const detachFromOthers = (person, profileId) => personManager.people.forEach(other => {
		if (other && other !== person && other.matchedProfileId === profileId)
		{
			other.matchedProfileId = null
			personManager.unbindProfileFromSlot(other.personIndex)
		}
	})

	const assign = async (person, profileId) => {
		if (!profileId)
		{
			person.matchedProfileId = null
			personManager.unbindProfileFromSlot(person.personIndex)
			refreshAllControls()
			setStatus(person, 'Unlinked profile (Guest).')
			return null
		}
		const profile = profiles.get(profileId)
		if (!profile) return null
		detachFromOthers(person, profile.id)
		personManager.bindProfileToSlot(person.personIndex, profile)
		await applyProfileToPerson(person, profile)
		saveName(person, profile.name)
		refreshAllControls()
		setStatus(person, `Loaded profile ${profile.name}.`)
		return profile
	}

	const forget = person => {
		const id = person.matchedProfileId
		if (!id) return false
		const name = profiles.get(id)?.name
		profiles.remove(id)
		personManager.clearProfileBindings(id)
		personManager.people.forEach(other => {
			if (other?.matchedProfileId === id) other.matchedProfileId = null
		})
		refreshAllControls()
		setStatus(person, name ? `Forgot ${name}.` : 'Forgot saved profile.')
		return true
	}

	const swap = person => {
		const { people } = personManager
		if (people.length < 2) return false
		const from = person.personIndex
		// Prefer swapping with another currently visible face, otherwise the next slot
		const other = people.find(candidate => candidate && candidate !== person && candidate.alive) ?? people[(from + 1) % people.length]
		personManager.swapPeopleSlots(from, other.personIndex)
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
		syncPerson,
		handle: async (action, person, value) => {
			switch (action)
			{
				case 'save': return save(person)
				case 'assign': return assign(person, value)
				case 'forget': return forget(person)
				case 'swap': return swap(person)
				default: return null
			}
		}
	}
}
