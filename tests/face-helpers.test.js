import { memoize, pickOptions } from '../packages/photosynth/src/utils/utils.js'
import { drawLipOverlay } from '../packages/photosynth/src/visual/lip-styles.js'
import { eyebrowPasses } from '../packages/photosynth/src/visual/eyebrow-styles.js'
import { MESH_ANNOTATIONS } from '../packages/photosynth/src/models/face-landmark-constants.js'
import { createDirections } from '../source/models/directions.js'

test('memoize caches single primitive inputs and recomputes anything else', () => {
	const method = jest.fn((a, b) => ({ a, b }))
	const memoised = memoize(method)
	expect(memoised(1)).toBe(memoised(1))
	expect(method).toHaveBeenCalledTimes(1)
	const object = {}
	expect(memoised(object)).not.toBe(memoised(object))
	expect(memoised(1, 2)).not.toBe(memoised(1, 2))
})

test('picked options match the same keys of a spread merge', () => {
	const base = { a:1, b:2, c:3 }
	const overrides = { b:undefined }
	const extra = { c:4 }
	expect(pickOptions(['a', 'b', 'c', 'missing'], base, overrides, extra)).toStrictEqual({ a:1, b:undefined, c:4 })
	expect(pickOptions(['a'], base, null)).toStrictEqual({ a:1 })
})

test('lips are traced along the upper edge and back along the lower edge', () => {
	const landmarks = Array.from({ length:478 }, (_, index) => ({ x:index / 1000, y:index / 2000 }))
	const traced = []
	const context = {
		canvas:{ width:1000, height:2000 },
		save() {}, restore() {}, beginPath() {}, closePath() {}, fill() {}, stroke() {},
		moveTo:(x, y) => traced.push([Math.round(x), Math.round(y)]),
		lineTo:(x, y) => traced.push([Math.round(x), Math.round(y)])
	}
	expect(drawLipOverlay(context, { data:{ faceLandmarks:landmarks } }, { lipStyle:'red' })).toBe(true)
	const loop = (upper, lower) => [...upper, ...[...lower].reverse()].map(index => [index, index])
	expect(traced).toEqual([
		...loop(MESH_ANNOTATIONS.lipsUpperOuter, MESH_ANNOTATIONS.lipsLowerOuter),
		...loop(MESH_ANNOTATIONS.lipsUpperInner, MESH_ANNOTATIONS.lipsLowerInner)
	])
})

test('eyebrow stroke passes are shared and cannot be edited', () => {
	for (const style of ['classic', 'bend', 'space', 'filter', 'echo', 'squish']) {
		expect(eyebrowPasses(style)).toBe(eyebrowPasses(style))
		expect(Object.isFrozen(eyebrowPasses(style))).toBe(true)
		expect(eyebrowPasses(style).every(Object.isFrozen)).toBe(true)
	}
	expect(eyebrowPasses('filter')).toEqual([{ y:0, alpha:1, width:5 }])
	expect(eyebrowPasses('classic')).toEqual([{ y:0, alpha:1, width:3 }])
})

test('replaying expressions each frame does not redo completed directions', () => {
	const now = jest.fn(() => 0)
	const engine = createDirections([{ id:'smile', message:'Smile', expects:{ type:'expression', emoji:['🙂'] } }], { now })
	const person = {}
	engine.setPeople([person])
	engine.observeExpression('🙂', person)
	const personal = engine.progress.getPersonProgress(person)
	expect(personal.hasCompleted('smile')).toBe(true)
	const complete = jest.spyOn(personal, 'complete')
	engine.setPeople([person])
	expect(complete).not.toHaveBeenCalled()
	// A reset forgets the completion, so it can be earned again
	engine.resetPerson(person)
	engine.observeExpression('🙂', person)
	expect(personal.hasCompleted('smile')).toBe(true)
})
