jest.mock('../source/audio/instrument-factory.js', () => ({ createInstrumentFromData: jest.fn() }))
jest.mock('../source/audio/sound-font-instruments.js', () => ({}))
jest.mock('../source/dom/person-report-dialog.js', () => ({ openPersonReportDialog: jest.fn() }))

import { PredictionMatcher } from '../packages/photosynth/src/matcher.js'
import { PlayerProfileStore } from '../source/people/face-profiles.js'
import { createProfileActions } from '../source/people/profile-actions.js'
import { PersonManager } from '../source/people/person-manager.js'
import Person from '../source/people/person.js'
import { populateInstrumentPanel, updateProfileControls } from '../source/dom/ui.panel-instruments.js'

// 16 face proportions per person, in the Int8 units the matcher compares
const ALICE = Int8Array.from([-85, -98, -92, -70, -97, -112, -58, 17, 5, -47, -72, -82, -84, -47, -40, -74])
const BOB = Int8Array.from([-70, -84, -76, -52, -78, -98, -74, 44, 30, -20, -50, -64, -68, -66, -58, -56])
// Close enough to Alice to share her seat, too different to be sure it is her
const LOOKALIKE = ALICE.map((value, i) => value + (i % 2 ? 4 : -4))

const face = (geometryInt8, x, y = 0.45) => ({
	geometryInt8,
	box: { xMin: x - 0.07, xMax: x + 0.07, yMin: y - 0.1, yMax: y + 0.1 }
})

const createStorage = () => {
	const data = new Map()
	return {
		getItem: key => data.get(key) ?? null,
		setItem: (key, value) => data.set(key, value),
		removeItem: key => data.delete(key)
	}
}
const createStore = () => new PlayerProfileStore({ storage: createStorage(), saveDebounceMs: 0 })
const createPeople = count => Array.from({ length: count }, (_, i) => ({ id: i, boundingBox: null }))

/** Plays frames against one matcher with a clock that only moves when told to */
const createStage = (count, context = {}) => {
	const matcher = new PredictionMatcher()
	const people = createPeople(count)
	let now = 1000
	const show = (faces, frames = 1) => {
		let matches = []
		for (let i = 0; i < frames; i++) {
			now += 33
			matches = matcher.matchPredictionsToPeople(faces, people, { now, ...context })
		}
		return faces.map(prediction => matches.find(match => match.prediction === prediction)?.personIndex)
	}
	return { matcher, show, wait: ms => { now += ms } }
}

describe('players who leave and come back', () => {
	test.each([1000, 2600, 60000, 600000])('a solo player keeps their instrument after %i ms away', gap => {
		const { show, wait } = createStage(4)
		show([face(ALICE, 0.5)], 30)
		wait(gap)
		expect(show([face(ALICE, 0.5)])).toEqual([0])
		wait(gap)
		expect(show([face(ALICE, 0.85)])).toEqual([0])
	})

	test('a solo player keeps their instrument when only a face box is available', () => {
		const { show, wait } = createStage(4)
		show([face(undefined, 0.5)], 30)
		wait(5000)
		expect(show([face(undefined, 0.8)])).toEqual([0])
	})

	test('two players who return in each other\'s seats keep their own instruments', () => {
		const { show, wait } = createStage(4)
		show([face(ALICE, 0.25), face(BOB, 0.75)], 30)
		wait(10000)
		expect(show([face(BOB, 0.25), face(ALICE, 0.75)])).toEqual([1, 0])
	})

	test('a newcomer elsewhere gets an unused slot, so the absent player can still return', () => {
		const { show, wait } = createStage(4)
		show([face(ALICE, 0.2), face(BOB, 0.5)], 30)
		show([face(BOB, 0.5)], 1)
		wait(5000)
		expect(show([face(BOB, 0.5), face(LOOKALIKE, 0.85)])).toEqual([1, 2])
		expect(show([face(BOB, 0.5), face(LOOKALIKE, 0.85), face(ALICE, 0.2)])).toEqual([1, 2, 0])
	})
})

describe('profile links belong to the person, not the seat', () => {
	const linkAlice = count => {
		const stage = createStage(count)
		stage.show([face(ALICE, 0.5)], 30)
		stage.matcher.bindProfileToSlot(0, { id: 'alice', name: 'Alice', templates: [{ g: ALICE }] })
		stage.wait(600000)
		return stage
	}

	test('Alice is still linked when she returns', () => {
		const { matcher, show } = linkAlice(4)
		expect(show([face(ALICE, 0.5)])).toEqual([0])
		expect(matcher.getSlotState(0).profileId).toBe('alice')
	})

	test('a stranger in the same seat becomes a new player', () => {
		const { matcher, show } = linkAlice(4)
		expect(show([face(BOB, 0.5)])).toEqual([1])
		expect(matcher.getSlotState(1).profileId).toBeNull()
		expect(matcher.getSlotState(0).profileId).toBe('alice')
	})

	test('a stranger who has to reuse the only slot does not inherit the profile', () => {
		const { matcher, show } = linkAlice(1)
		expect(show([face(BOB, 0.9)])).toEqual([0])
		expect(matcher.getSlotState(0)).toMatchObject({ profileId: null, profileName: '' })
		expect(Array.from(matcher.getSlotState(0).geom)).toEqual(Array.from(BOB))
	})

	test('a face that might be Alice keeps the instrument but not the name', () => {
		const { matcher, show } = linkAlice(4)
		expect(show([face(LOOKALIKE, 0.5)])).toEqual([0])
		expect(matcher.getSlotState(0).profileId).toBeNull()
	})

	test('linking a profile does not overwrite what the camera currently sees', () => {
		const { matcher, show } = createStage(2)
		show([face(BOB, 0.5)], 5)
		matcher.bindProfileToSlot(0, { id: 'alice', name: 'Alice', templates: [{ g: ALICE }] })
		expect(Array.from(matcher.getSlotState(0).geom)).toEqual(Array.from(BOB))
	})
})

describe('swapping two players', () => {
	test('faces change places while profiles stay with their instruments', () => {
		const { matcher, show } = createStage(2)
		const faces = [face(ALICE, 0.25), face(BOB, 0.75)]
		show(faces, 5)
		// The accident being corrected: each face sits on the other's instrument
		matcher.bindProfileToSlot(0, { id: 'bob', name: 'Bob' })
		matcher.bindProfileToSlot(1, { id: 'alice', name: 'Alice' })
		matcher.swapSlots(0, 1)
		expect(show(faces, 60)).toEqual([1, 0])
		expect(matcher.getSlotState(0).profileId).toBe('bob')
		expect(matcher.getSlotState(1).profileId).toBe('alice')
	})

	test('a guest does not pick up the other player\'s profile, even with recognition on', () => {
		const store = createStore()
		const { profile } = store.saveProfile({ name: 'Alice', sample: { geometryInt8: ALICE } })
		const { matcher, show } = createStage(2, { profileStore: store })
		const faces = [face(ALICE, 0.25), face(BOB, 0.75)]
		show(faces, 5)
		expect(matcher.getSlotState(0).profileId).toBe(profile.id)
		matcher.swapSlots(0, 1)
		expect(show(faces, 90)).toEqual([1, 0])
		expect(matcher.getSlotState(0).profileId).toBe(profile.id)
		expect(matcher.getSlotState(1).profileId).toBeNull()
	})
})

describe('choosing Guest', () => {
	test('sticks until that person leaves', () => {
		const store = createStore()
		const { profile } = store.saveProfile({ name: 'Alice', sample: { geometryInt8: ALICE } })
		const { matcher, show, wait } = createStage(1, { profileStore: store })
		show([face(ALICE, 0.5)], 5)
		expect(matcher.getSlotState(0).profileId).toBe(profile.id)

		matcher.unbindProfileFromSlot(0)
		show([face(ALICE, 0.5)], 300)
		expect(matcher.getSlotState(0).profileId).toBeNull()
		wait(1000)
		show([face(ALICE, 0.5)], 90)
		expect(matcher.getSlotState(0).profileId).toBeNull()

		wait(10000)
		show([face(BOB, 0.5)], 5)
		wait(10000)
		show([face(ALICE, 0.5)], 5)
		expect(matcher.getSlotState(0).profileId).toBe(profile.id)
	})
})

describe('saving faces', () => {
	test('one name never merges two different faces', () => {
		const store = createStore()
		const { profile } = store.saveProfile({ name: 'Sam', sample: { geometryInt8: ALICE } })
		expect(() => store.saveProfile({ name: 'sam', sample: { geometryInt8: BOB } })).toThrow('A different face is saved as Sam')
		expect(store.list()).toHaveLength(1)
		expect(profile.templates).toHaveLength(1)
	})

	test('the same face under the same name updates the profile', () => {
		const store = createStore()
		const first = store.saveProfile({ name: 'Sam', sample: { geometryInt8: ALICE } })
		const again = store.saveProfile({ name: 'Sam', sample: { geometryInt8: ALICE } })
		expect(again).toEqual({ profile: first.profile, updated: true })
	})

	test('a linked player can add a new look or a new name', () => {
		const store = createStore()
		const { profile } = store.saveProfile({ name: 'Sam', sample: { geometryInt8: ALICE } })
		store.saveProfile({ id: profile.id, name: 'Sam', sample: { geometryInt8: BOB } })
		expect(profile.templates).toHaveLength(2)
		store.saveProfile({ id: profile.id, name: 'Samira', sample: { geometryInt8: ALICE } })
		expect(store.list().map(({ name }) => name)).toEqual(['Samira'])
	})

	test('a new name with a new face makes a new profile and leaves the linked one alone', () => {
		const store = createStore()
		const { profile } = store.saveProfile({ name: 'Alice', sample: { geometryInt8: ALICE } })
		const saved = store.saveProfile({ id: profile.id, name: 'Bob', sample: { geometryInt8: BOB } })
		expect(saved.updated).toBe(false)
		expect(saved.profile.id).not.toBe(profile.id)
		expect(store.list().map(({ name }) => name)).toEqual(['Alice', 'Bob'])
		expect(profile.templates).toHaveLength(1)
	})
})

describe('profile controls in the player menu', () => {
	const setup = async () => {
		document.body.innerHTML = ['a', 'b'].map(id => `<div id="person-${id}" hidden>
			<button class="face-button"></button><button class="emoji-button"></button>
			<div class="emoji-controls"></div><button class="note-button"></button><button class="mode-button"></button>
		</div><form class="person-${id}-controls"></form>`).join('')
		const profiles = createStore()
		const personManager = new PersonManager()
		const people = [new Person(0), new Person(1)]
		Object.defineProperty(personManager, 'people', { value: people })
		people.forEach((person, index) => {
			Object.defineProperty(person, 'personIndex', { value: index })
			person.getSavedProfiles = () => profiles.list()
			person.canSwapPlayerSlot = () => true
		})
		const names = {}
		const notify = jest.fn()
		const actions = createProfileActions({
			profiles, personManager, notify,
			sampleAppearance: () => null,
			frameSize: { width: 640, height: 480 },
			saveName: (person, name) => { names[person.storageKey] = name },
			refreshControls: person => updateProfileControls(person.controls, person)
		})
		for (const person of people) await populateInstrumentPanel(person.controls, { name: 'Oscillator', getPresets: async () => [] }, person)

		let now = 1000
		const show = faces => {
			now += 33
			const matches = personManager.matchPredictionsToPeople(faces, people, { now })
			for (const { prediction, person } of matches) {
				person.data = prediction
				person.createdAt = now
				actions.syncPerson(person)
			}
		}
		const find = (person, action) => person.controls.querySelector(`[data-person-action="${action}"]`)
		return { actions, find, names, notify, people, personManager, profiles, show, wait: ms => { now += ms } }
	}

	test('asks for a name before remembering an unnamed player', async () => {
		const { actions, find, notify, people: [person], profiles, show } = await setup()
		show([face(ALICE, 0.5)])
		for (const name of ['', 'Player 1']) {
			person.setDisplayName(name)
			expect(await actions.handle('save', person)).toBeNull()
		}
		expect(profiles.list()).toHaveLength(0)
		expect(document.activeElement).toBe(find(person, 'displayName'))
		expect(notify).toHaveBeenLastCalledWith(expect.stringContaining('Type a name'))
	})

	test('will not save somebody who has already left', async () => {
		const { actions, people: [person], profiles, show } = await setup()
		show([face(ALICE, 0.5)])
		person.setDisplayName('Alice')
		person.createdAt = -2000
		expect(await actions.handle('save', person)).toBeNull()
		expect(profiles.list()).toHaveLength(0)
	})

	test('explains why a second face cannot use the same name', async () => {
		const { actions, notify, people: [first, second], profiles, show } = await setup()
		show([face(ALICE, 0.25), face(BOB, 0.75)])
		first.setDisplayName('Sam')
		second.setDisplayName('Sam')
		await actions.handle('save', first)
		expect(await actions.handle('save', second)).toBeNull()
		expect(notify).toHaveBeenLastCalledWith(expect.stringContaining('A different face is saved as Sam'))
		expect(profiles.list()).toHaveLength(1)
	})

	test('updates every menu straight away and keeps keyboard focus', async () => {
		const { actions, find, people: [first, second], show } = await setup()
		show([face(ALICE, 0.25), face(BOB, 0.75)])
		first.setDisplayName('Alice')
		const button = find(first, 'saveProfile')
		button.focus()
		const profile = await actions.handle('save', first)
		expect(document.activeElement).toBe(button)
		expect(find(first, 'assignProfile').value).toBe(profile.id)
		expect(find(first, 'forgetProfile').disabled).toBe(false)
		expect(find(second, 'assignProfile').value).toBe('')
		expect(find(second, 'assignProfile').options).toHaveLength(2)

		await actions.handle('forget', first)
		expect(find(first, 'forgetProfile').disabled).toBe(true)
		expect(find(second, 'assignProfile').options).toHaveLength(1)
	})

	test('a stranger in Alice\'s seat loses her name as well as her profile', async () => {
		const { actions, find, names, people, profiles, show, wait } = await setup()
		show([face(ALICE, 0.25), face(BOB, 0.75)])
		people[0].setDisplayName('Alice')
		await actions.handle('save', people[0])
		wait(60000)
		show([face(LOOKALIKE, 0.25), face(BOB, 0.75)])
		expect(people[0]).toMatchObject({ matchedProfileId: null, displayName: '' })
		expect(names[people[0].storageKey]).toBe('')
		expect(find(people[0], 'assignProfile').value).toBe('')
		expect(profiles.list()).toHaveLength(1)
	})

	test('swap changes who plays, not whose profile each instrument has', async () => {
		const { actions, people, show } = await setup()
		const faces = [face(ALICE, 0.25), face(BOB, 0.75)]
		show(faces)
		people[0].setDisplayName('Alice')
		people[1].setDisplayName('Bob')
		const alice = await actions.handle('save', people[0])
		const bob = await actions.handle('save', people[1])
		await actions.handle('swap', people[0])
		show(faces)
		expect(people[0].data).toBe(faces[1])
		expect(people.map(person => person.matchedProfileId)).toEqual([alice.id, bob.id])
		expect(people.map(person => person.displayName)).toEqual(['Alice', 'Bob'])
	})
})
