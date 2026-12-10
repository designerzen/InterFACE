import { subdivideKeypoints, createKeypointSubdivider } from '../source/models/keypoint-subdivision.js'

const referenceSubdivide = (points, count) => {
	for (let sub = 0; sub < count; sub++) {
		const result = []
		for (let i = 0; i < points.length; i++) {
			result.push(points[i])
			if (i + 1 < points.length) {
				const point = { x:(points[i].x + points[i + 1].x) * .5, y:(points[i].y + points[i + 1].y) * .5 }
				if (points[i].z !== undefined && points[i + 1].z !== undefined) point.z = (points[i].z + points[i + 1].z) * .5
				result.push(point)
			}
		}
		points = result
	}
	return points
}

describe('keypoint subdivision', () => {
	test.each([0, 1, 2, 3, 1.5])('preserves midpoint calculations and original references at %s levels', levels => {
		const points = [{ x:.13, y:.97, z:.17 }, { x:.21, y:.66 }, { x:.88, y:.32, z:.28 }]
		const actual = subdivideKeypoints(points, levels)
		expect(actual).toEqual(referenceSubdivide(points, levels))
		for (let i = 0; i < points.length; i++) expect(actual[i * 2 ** Math.ceil(levels)]).toBe(points[i])
	})

	test('reuses interpolation arrays and objects while updating moving input', () => {
		const subdivide = createKeypointSubdivider()
		const first = subdivide([{ x:0, y:0, z:0 }, { x:1, y:1, z:1 }], 2)
		const midpoint = first[1]
		const points = [{ x:2, y:4, z:6 }, { x:10, y:12, z:14 }]
		const second = subdivide(points, 2)
		expect(second).toBe(first)
		expect(second[1]).toBe(midpoint)
		expect(second).toEqual(referenceSubdivide(points, 2))
	})

	test('clears stale depth and supports changes in point count and subdivision levels', () => {
		const subdivide = createKeypointSubdivider()
		subdivide([{ x:0, y:0, z:1 }, { x:1, y:1, z:2 }], 3)
		const points = [{ x:2, y:3 }, { x:4, y:5 }, { x:6, y:7 }]
		expect(subdivide(points, 1)).toEqual(referenceSubdivide(points, 1))
		expect(subdivide(points, 3)).toEqual(referenceSubdivide(points, 3))
		expect(subdivide([], 2)).toEqual([])
		expect(subdivide([points[0]], 2)).toEqual([points[0]])
		expect(subdivide(points, 0)).toBe(points)
	})

	test('keeps independently allocated results and face workspaces isolated', () => {
		const points = [{ x:0, y:0 }, { x:1, y:1 }]
		const first = subdivideKeypoints(points, 2)
		const second = subdivideKeypoints(points, 2)
		expect(first).not.toBe(second)
		expect(first[1]).not.toBe(second[1])
		const a = createKeypointSubdivider()
		const b = createKeypointSubdivider()
		expect(a(points, 2)[1]).not.toBe(b(points, 2)[1])
	})

	test.each([Infinity, NaN, -1])('disables invalid subdivision count %s', count => {
		const points = [{ x:0, y:0 }]
		expect(subdivideKeypoints(points, count)).toBe(points)
		expect(createKeypointSubdivider()(points, count)).toBe(points)
	})
})
