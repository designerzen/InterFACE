jest.mock('../source/audio/instrument-factory.js', () => ({ createInstrumentFromData: jest.fn() }))
jest.mock('../source/audio/sound-font-instruments.js', () => ({}))
jest.mock('../source/dom/person-report-dialog.js', () => ({ openPersonReportDialog: jest.fn() }))

import { createFaceInference } from '../source/people/face-inference.js'
import { PredictionMatcher } from '../packages/photosynth/src/matcher.js'
import { PlayerProfileStore, applyProfileToPerson, snapshotPersonProfileSettings } from '../source/people/face-profiles.js'
import { extractCompactAppearance, createLiveAppearanceSampler } from '../source/people/face-appearance.js'
import { createProfileActions } from '../source/people/profile-actions.js'
import { createMatchCache } from '../source/display/frame-budget.js'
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
		for (const person of people) person.trackingInfo = () => actions.info(person)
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

	test('manual controls update the group, lock, swap and undo without changing setups', async () => {
		const { actions, find, people, show, personManager } = await setup()
		const [first, second] = people
		show([face(ALICE, 0.2), face(BOB, 0.8)])
		expect(find(first, 'trackingMode').value).toBe('performance')
		await actions.handle('trackingMode', first, 'automatic')
		expect(find(second, 'trackingMode').value).toBe('automatic')
		await actions.handle('playerLock', first, true)
		expect(actions.info(first).locked).toBe(true)
		await actions.handle('swap', second, '0')
		expect(personManager.getSlotState(0).cx).toBeCloseTo(0.8)
		expect(find(first, 'undoSwap').disabled).toBe(false)
		await actions.handle('undoSwap', first)
		expect(personManager.getSlotState(0).cx).toBeCloseTo(0.2)
		expect(find(second, 'undoSwap').disabled).toBe(true)
	})

	test('restricted storage reports session-only use', async () => {
		const { actions, people, profiles, show, notify } = await setup()
		profiles.storage.setItem = () => { throw new Error('quota') }
		show([face(ALICE, 0.2)])
		people[0].setDisplayName('Alice')
		await actions.handle('save', people[0])
		expect(notify).toHaveBeenLastCalledWith(expect.stringContaining('session only'))
	})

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

	test('Forget all clears every saved profile and unlinks all players', async () => {
		const { actions, find, names, notify, people, profiles, show } = await setup()
		show([face(ALICE, 0.25), face(BOB, 0.75)])
		people[0].setDisplayName('Alice')
		people[1].setDisplayName('Bob')
		await actions.handle('save', people[0])
		await actions.handle('save', people[1])
		expect(profiles.list()).toHaveLength(2)
		expect(find(people[0], 'forgetAllProfiles').disabled).toBe(false)

		expect(await actions.handle('forgetAll', people[0])).toBe(true)
		expect(profiles.list()).toHaveLength(0)
		expect(people.map(p => p.matchedProfileId)).toEqual([null, null])
		expect(people.map(p => p.displayName)).toEqual(['', ''])
		expect(names[people[0].storageKey]).toBe('')
		expect(names[people[1].storageKey]).toBe('')
		expect(find(people[0], 'forgetProfile').disabled).toBe(true)
		expect(find(people[0], 'forgetAllProfiles').disabled).toBe(true)
		expect(find(people[1], 'assignProfile').options).toHaveLength(1)
		expect(notify).toHaveBeenLastCalledWith('Forgot all saved profiles.')
	})
})

describe('anti-lockout, EMA convergence, appearance bounds and multi-player swap', () => {
	test('a solo player handover within the 2.5 s grace window does not lock out the newcomer', () => {
		const aliceApp = Int8Array.from({ length: 46 }, (_, i) => (i < 23 ? 100 : -20))
		const bobApp = Int8Array.from({ length: 46 }, (_, i) => (i < 23 ? -20 : 100))
		const { matcher, show, wait } = createStage(1)
		show([{ ...face(ALICE, 0.15), appearanceInt8: aliceApp }], 10)
		matcher.bindProfileToSlot(0, { id: 'alice', name: 'Alice', templates: [{ g: ALICE, a: aliceApp }] })
		wait(1500)
		expect(show([{ ...face(BOB, 0.85), appearanceInt8: bobApp }])).toEqual([0])
		expect(matcher.getSlotState(0)).toMatchObject({ profileId: null, profileName: '' })
	})

	test('two players shifting far away after >450 ms reclaim slots instead of going silent, while a 1-frame blink stays protected', () => {
		const { matcher, show, wait } = createStage(2)
		show([face(ALICE, 0.15, 0.2), face(BOB, 0.3, 0.2)], 10)
		// 1-frame blink for Alice with a 3rd face far away: Alice's slot stays protected
		const duringBlink = show([face(BOB, 0.3, 0.2), face(LOOKALIKE, 0.88, 0.82)])
		expect(duringBlink[0]).toBe(1)
		expect(duringBlink[1]).toBeUndefined()
		// After >450 ms with both away, two visible faces reclaim both slots cleanly
		wait(1200)
		const reclaimed = show([face(LOOKALIKE, 0.85, 0.82), face(BOB, 0.72, 0.82)])
		expect(reclaimed.every(idx => idx === 0 || idx === 1)).toBe(true)
		expect(new Set(reclaimed).size).toBe(2)
		expect(matcher.getSlotState(0).active).toBe(true)
	})

	test('slow EMA template updates converge accurately instead of stalling on Int8 rounding', () => {
		const matcher = new PredictionMatcher()
		const people = createPeople(1)
		const shifted = Int8Array.from(ALICE, v => v + 5)
		let now = 1000
		matcher.matchPredictionsToPeople([face(ALICE, 0.5)], people, { now })
		for (let i = 0; i < 80; i++) {
			now += 1600
			matcher.matchPredictionsToPeople([face(shifted, 0.5)], people, { now })
		}
		expect(Array.from(matcher.getSlotState(0).geom)).toEqual(Array.from(shifted))
	})

	test('out-of-frame hair and torso bands stay zeroed instead of sampling a 1-px border', () => {
		const w = 80, h = 60
		const rgba = new Uint8Array(w * h * 4)
		for (let y = 0; y < h; y++) {
			for (let x = 0; x < w; x++) {
				const idx = (y * w + x) * 4
				if (y === 0) { rgba[idx] = 255; rgba[idx + 1] = 0; rgba[idx + 2] = 0 }
				else if (y === h - 1) { rgba[idx] = 0; rgba[idx + 1] = 0; rgba[idx + 2] = 255 }
				else { rgba[idx] = 128; rgba[idx + 1] = 128; rgba[idx + 2] = 128 }
				rgba[idx + 3] = 255
			}
		}
		const bottom = extractCompactAppearance(rgba, w, h, { xMin: 0.4, xMax: 0.6, yMin: 0.75, yMax: 0.98 })
		expect(Array.from(bottom.slice(20, 30))).toEqual(Array(10).fill(0))
		const top = extractCompactAppearance(rgba, w, h, { xMin: 0.4, xMax: 0.6, yMin: 0.01, yMax: 0.24 })
		expect(Array.from(top.slice(0, 10)).some(v => v !== 0)).toBe(true) // includes yMin..yMin+0.08*h forehead edge
		const fullyAbove = extractCompactAppearance(rgba, w, h, { xMin: 0.4, xMax: 0.6, yMin: -0.2, yMax: 0.05 })
		expect(Array.from(fullyAbove.slice(0, 10))).toEqual(Array(10).fill(0))
	})

	test('live appearance sampler invalidates cache when media source changes at t=0 or reset() is called', () => {
		let draws = 0
		const makeCanvas = () => ({
			width: 80,
			height: 60,
			getContext: () => ({
				drawImage: () => { draws++ },
				getImageData: () => ({ data: new Uint8ClampedArray(80 * 60 * 4).fill(120) })
			})
		})
		const origOffscreen = globalThis.OffscreenCanvas
		globalThis.OffscreenCanvas = function () { return makeCanvas() }
		try {
			let source = { videoWidth: 640, videoHeight: 480, currentTime: 0, readyState: 2 }
			const sampler = createLiveAppearanceSampler(() => source, 80)
			const pred = { box: { xMin: 0.3, xMax: 0.5, yMin: 0.3, yMax: 0.55 } }
			sampler(pred, 100)
			expect(draws).toBe(1)
			sampler(pred, 100)
			expect(draws).toBe(1)
			// Switch to a different video element also at currentTime=0
			source = { videoWidth: 640, videoHeight: 480, currentTime: 0, readyState: 2 }
			sampler(pred, 100)
			expect(draws).toBe(2)
			sampler.reset()
			sampler(pred, 100)
			expect(draws).toBe(3)
		} finally {
			globalThis.OffscreenCanvas = origOffscreen
		}
	})

	test('profiles save and restore accessibility calibration settings and dirty open drawers', async () => {
		const source = {
			displayName: 'Alex',
			instrumentType: 'composite',
			activePresetIndex: 5,
			inputMode: 'head-strum',
			noteSequence: 'pentatonic-major',
			options: {
				playMode: 'strum',
				octaveLow: 3,
				octaveHigh: 5,
				mouthDynamicsOverride: 'gentle',
				lipRangeOverride: 42,
				headNoteRangeOverride: 30,
				headVerticalRangeOverride: 22,
				headPoseSmoothing: false,
				strumRootController: 'eyebrows',
				strumStrings: 8,
				strumQuantise: true
			}
		}
		const snapshot = snapshotPersonProfileSettings(source)
		expect(snapshot).toMatchObject({
			mouthDynamicsOverride: 'gentle',
			lipRangeOverride: 42,
			headNoteRangeOverride: 30,
			headVerticalRangeOverride: 22,
			headPoseSmoothing: false,
			strumRootController: 'eyebrows',
			strumStrings: 8,
			strumQuantise: true
		})

		const refresh = jest.fn(async () => true)
		const target = {
			displayName: '',
			instrumentType: 'composite',
			activePresetIndex: 5, // identical instrument & preset!
			inputMode: 'mouth',
			noteSequence: 'major',
			isFormShowing: true,
			isInstrumentPanelDirty: false,
			options: { playMode: 'chord', octaveLow: 2, octaveHigh: 6 },
			setDisplayName(v) { this.displayName = v },
			setOptions(o) { Object.assign(this.options, o) },
			setNoteSequence(s) { this.noteSequence = s },
			setPlayMode(m) { this.options.playMode = m },
			refreshInstrumentPanelIfDirty: refresh
		}
		await applyProfileToPerson(target, { id: 'p1', name: 'Alex', settings: snapshot })
		expect(target.isInstrumentPanelDirty).toBe(true)
		expect(refresh).toHaveBeenCalledTimes(1)
		expect(target.options).toMatchObject({
			mouthDynamicsOverride: 'gentle',
			lipRangeOverride: 42,
			headNoteRangeOverride: 30,
			headVerticalRangeOverride: 22,
			headPoseSmoothing: false,
			strumRootController: 'eyebrows',
			strumStrings: 8,
			strumQuantise: true
		})
	})

	test('3-player swap cycles to the next alive player and invalidates motion, pose and match cache', async () => {
		const personManager = new PersonManager()
		const makePlayer = index => ({
			personIndex: index,
			playerNumber: index,
			storageKey: `p-${index + 1}`,
			displayName: `P${index + 1}`,
			alive: true,
			matchedProfileId: null,
			controls: null,
			motion: { invalidate: jest.fn() },
			poseTracker: { invalidate: jest.fn() },
			eyeInstrumentGesture: { reset: jest.fn() },
			setDisplayName(v) { this.displayName = v }
		})
		const people = [makePlayer(0), makePlayer(1), makePlayer(2)]
		Object.defineProperty(personManager, 'people', { value: people })
		const matchCache = createMatchCache(personManager)
		const swapSpy = jest.spyOn(personManager, 'swapPeopleSlots')
		const onSwap = jest.fn(() => matchCache.invalidate())

		const actions = createProfileActions({
			profiles: createStore(),
			personManager,
			sampleAppearance: () => null,
			frameSize: { width: 640, height: 480 },
			saveName: () => {},
			notify: () => {},
			refreshControls: () => {},
			onSwap
		})

		const preds = [face(ALICE, 0.2), face(BOB, 0.5), face(LOOKALIKE, 0.8)]
		const before = matchCache(preds, { now: 1000 })
		expect(matchCache(preds, { now: 1000 })).toBe(before)

		// P1 swaps with P2 (NOT P0!)
		await actions.handle('swap', people[1])
		expect(swapSpy).toHaveBeenCalledWith(1, 2)
		expect(people[1].motion.invalidate).toHaveBeenCalledTimes(1)
		expect(people[2].motion.invalidate).toHaveBeenCalledTimes(1)
		expect(people[1].poseTracker.invalidate).toHaveBeenCalledTimes(1)
		expect(people[2].eyeInstrumentGesture.reset).toHaveBeenCalledTimes(1)
		expect(onSwap).toHaveBeenCalledTimes(1)

		// Cache was invalidated so even the same predictions array re-matches with the swapped slots
		const after = matchCache(preds, { now: 1033 })
		expect(after).not.toBe(before)
		expect(after.find(m => m.prediction === preds[1]).personIndex).toBe(2)
		expect(after.find(m => m.prediction === preds[2]).personIndex).toBe(1)

		// P2 cycles around to P0
		await actions.handle('swap', people[2])
		expect(swapSpy).toHaveBeenLastCalledWith(2, 0)
	})
})

describe('instrument ownership', () => {
	test('without neural input, a newcomer cannot take a blinking musician’s slot', () => {
		const { matcher, show } = createStage(4)
		show([face(ALICE, 0.15), face(BOB, 0.45)], 6)
		show([face(BOB, 0.45)])
		const newcomer = face(BOB.map(v => v + 20), 0.85)
		expect(show([face(BOB, 0.45), newcomer])).toEqual([1, 2])
		expect(matcher.ownership(0, 4).status).toBe('Away')
		expect(show([newcomer, face(ALICE, 0.15), face(BOB, 0.45)])).toEqual([2, 0, 1])
	})
	test.each(['individual', 'locked'])('%s reserves an instrument across a long absence', mode => {
		const { matcher, show, wait } = createStage(1)
		expect(matcher.ownership(0, 1).status).toBe('Available')
		show([face(ALICE, 0.3)], 4)
		if (mode === 'individual') matcher.lockedSlots.add(0)
		else matcher.trackingMode = mode
		show([])
		expect(matcher.ownership(0, 1).status).toBe('Away')
		expect(show([face(BOB, 0.3)])).toEqual([undefined])
		wait(5000)
		expect(show([face(BOB, 0.3)])).toEqual([undefined])
		expect(show([face(ALICE, 0.8)])).toEqual([0])
		expect(matcher.ownership(0, 1).status).toBe('Uncertain')
		show([face(ALICE, 0.8)], 3)
		expect(matcher.ownership(0, 1).status).toBe('Playing')
		expect(matcher.recalibrate(0)).toBe(true)
		show([face(ALICE, 0.8)], 4)
		expect(matcher.getSlotState(0).hasGeom).toBe(true)
	})
	test('performance requires three consistent observations to replace a recent owner', () => {
		const { matcher, show, wait } = createStage(1)
		matcher.trackingMode = 'performance'
		show([face(ALICE, 0.4)], 5)
		wait(600)
		expect(show([face(BOB, 0.4)], 2)).toEqual([undefined])
		expect(show([face(BOB, 0.4)])).toEqual([0])
	})
	test('neural results follow the crop across changes of detector order and expire on reset', async () => {
		const vector = new Float32Array([1, 0])
		const model = { embed: async () => ({vector}), close: jest.fn() }
		const engine = createFaceInference(model, jest.fn())
		const a = face(ALICE, 0.15), b = face(BOB, 0.8)
		engine.update({}, [a,b], 1000)
		await Promise.resolve()
		engine.update({}, [b,a], 1033)
		expect(engine.sample(a)).toBe(vector)
		expect(engine.sample(b)).toBeUndefined()
		engine.reset()
		expect(engine.sample(a)).toBeUndefined()
		engine.close()
	})
})

test('ambiguous returns stay uncertain until confirmed or manually swapped', () => {
	const { matcher, show, wait } = createStage(2)
	const pair = [face(ALICE, 0.2), face(ALICE, 0.8)]
	show(pair, 5)
	wait(4000)
	show(pair, 6)
	expect(matcher.ownership(0, 2)).toMatchObject({ status: 'Uncertain', needsConfirmation: true })
	expect(matcher.ownership(1, 2).needsConfirmation).toBe(true)
	expect(matcher.confirmOwner(0)).toBe(true)
	show(pair, 4)
	expect(matcher.ownership(0, 2).status).toBe('Playing')
	expect(matcher.ownership(1, 2).status).toBe('Uncertain')
	matcher.swapSlots(0, 1)
	expect(matcher.ownership(0, 2).needsConfirmation).toBe(false)
})
