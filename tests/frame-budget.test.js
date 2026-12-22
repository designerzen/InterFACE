import {createFrameBudget, createMatchCache, createVisualMesh} from '../source/display/frame-budget.js'
import {BLENDSHAPE_NAMES, packFaces, unpackFaces} from '../source/models/face-transfer.js'

const face = x => ({keypoints:[{x,y:.25,z:-.1,visibility:0}], time:x})

test('recycled mesh buffers preserve aliases, visibility and the lost player snapshot', () => {
	const packet = packFaces([face(.25),face(.75)])
	const [a,b] = unpackFaces(packet)
	expect(a.keypoints).toBe(a.faceLandmarks)
	expect(a.time).toBe(.25)
	expect(b.keypoints[0].visibility).toBe(0)
	const next = packFaces([face(.5)],packet.mesh.buffer)
	expect(next.mesh.buffer).toBe(packet.mesh.buffer)
	expect(unpackFaces(next)).toHaveLength(1)
	expect(a.keypoints[0].x).toBe(.25)
	expect(unpackFaces(packFaces([],next.mesh.buffer))).toEqual([])
})

test('standard blendshapes are packed into the transferable mesh buffer', () => {
	const categories = BLENDSHAPE_NAMES.slice(0, 52).map((categoryName, index) => ({
		index,
		score: (index + 1) / 100,
		categoryName,
		displayName: ''
	}))
	const person = {
		...face(.3),
		faceBlendshapes: { categories, headIndex: -1, headName: '' }
	}
	const packet = packFaces([person])
	expect(packet.faces[0].fields.faceBlendshapes).toBeUndefined()
	expect(packet.faces[0].blendshapes).toEqual({ count: 52, headIndex: -1, headName: '' })
	const [unpacked] = unpackFaces(packet)
	expect(unpacked.faceBlendshapes.categories).toHaveLength(52)
	expect(unpacked.faceBlendshapes.categories[0]).toEqual({ index: 0, score: expect.closeTo(.01), categoryName: '_neutral', displayName: '' })
	expect(unpacked.faceBlendshapes.categories[25].categoryName).toBe('jawOpen')
	expect(unpacked.faceBlendshapes.categories[25].score).toBeCloseTo(.26)

	// Custom/non-standard blendshapes fall back to fields untouched
	const custom = { ...face(.4), faceBlendshapes: { categories: [{ index: 0, score: .5, categoryName: 'custom', displayName: 'Custom' }] } }
	const customPacket = packFaces([custom])
	expect(customPacket.faces[0].blendshapes).toBeUndefined()
	expect(unpackFaces(customPacket)[0].faceBlendshapes.categories[0].categoryName).toBe('custom')
})

test('duplicate refreshes reuse matches until the roster or result changes', () => {
	const manager = {people:[{}], matchPredictionsToPeople:jest.fn(() => [])}
	const match = createMatchCache(manager)
	const people = [face(.5)]
	expect(match(people)).toBe(match(people))
	manager.people[0] = {}
	match(people)
	match([])
	expect(manager.matchPredictionsToPeople).toHaveBeenCalledTimes(3)
})

test('visual easing keeps the raw point untouched and skips jumps, gaps and reduced motion', () => {
	const mesh = createVisualMesh()
	const person = {}
	expect(mesh(person,face(.4),0,true)).toBeNull()
	const next = face(.45)
	const sample = mesh(person,next,33,true)
	expect(sample.keypoints[0].x).toBeGreaterThan(.4)
	expect(sample.keypoints[0].x).toBeLessThan(.45)
	expect(next.keypoints[0].x).toBe(.45)
	expect(mesh(person,next,50,true)).toBeNull()
	expect(mesh(person,face(.7),66,true)).toBeNull()
	expect(mesh(person,face(.71),166,true)).toBeNull()
	expect(mesh(person,face(.72),199,false)).toBeNull()
	expect(mesh(person,face(.73),232,true)).toBeNull()
})

test('decorative quality ignores isolated pauses, backs off and gradually recovers', () => {
	const budget = createFrameBudget()
	let now = 0, level = budget(now)
	const tick = (n,dt) => {
		for(let i=0;i<n;i++) level = budget(now += dt)
		return level
	}
	tick(1,90)
	expect(tick(90,16)).toBe(0)
	expect(tick(100,32)).toBe(2)
	expect(tick(1,4500)).toBe(2)
	expect(tick(290,16)).toBe(1)
	expect(tick(290,16)).toBe(0)
})

test('new audio underruns reduce decorative load even when display frames are steady', () => {
	const budget = createFrameBudget()
	for (let i = 0; i <= 100; i++) expect(budget(i * 16, 12)).toBe(0)
	for (let i = 101; i <= 190; i++) budget(i * 16, 14)
	expect(budget(191 * 16,14)).toBe(1)
})
