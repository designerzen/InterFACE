import { createGnmFitter, fitPose } from '../source/tests/gnm-fitter.js'
import { mediaPipeNameFor } from '../source/tests/gnm-blendshape-panel.js'

// A small random head in metres, shaped like GNM's: template, identity and expression offsets per point
const createHead = (count = 120, identityCount = 6, expressionCount = 10) => {
	let seed = 11
	const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
	const fill = (length, size) => Float32Array.from({ length }, () => (random() - 0.5) * size)
	return {
		count,
		template: fill(count * 3, 0.2),
		identity: fill(identityCount * count * 3, 0.006),
		identityCount,
		expression: fill(expressionCount * count * 3, 0.03),
		expressionCount,
		names: Array.from({ length: expressionCount }, (_, i) => `shape_${i}`),
		isEye: new Uint8Array(count),
		isNeck: new Uint8Array(count)
	}
}

const rotation = (yaw, pitch) => {
	const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch)
	return [[cy, 0, sy], [sy * sp, cp, -cy * sp]]
}

const render = (head, weights, identity, rows, scale = 1000, translation = [224, 230]) => {
	const points = new Float32Array(head.count * 2)
	for (let i = 0; i < head.count; i++) {
		const X = [0, 1, 2].map(k => {
			let value = head.template[i * 3 + k]
			identity.forEach((c, s) => { value += c * head.identity[(s * head.count + i) * 3 + k] })
			weights.forEach((w, b) => { value += w * head.expression[(b * head.count + i) * 3 + k] })
			return value
		})
		for (let r = 0; r < 2; r++) points[i * 2 + r] = scale * rows[r].reduce((sum, v, k) => sum + v * X[k], 0) + translation[r]
	}
	return points
}

describe('GNM fitter', () => {
	it('recovers a scaled orthographic camera', () => {
		const head = createHead()
		const rows = rotation(0.3, -0.2)
		const points = render(head, [], [], rows, 900, [100, 50])
		const pose = fitPose(head.template, points, new Float32Array(head.count).fill(1), head.count)
		expect(pose.scale).toBeCloseTo(900, 0)
		expect(pose.translation[0]).toBeCloseTo(100, 1)
		pose.rows.forEach((row, r) => row.forEach((value, k) => expect(value).toBeCloseTo(rows[r][k], 3)))
	})

	it('reads blendshape weights from projected points', () => {
		const head = createHead()
		// without the priors that trade accuracy for steadiness on real faces
		const fitter = createGnmFitter(head, { expressionSparsity: 0, temporalPrior: 0 })
		const identity = [0.5, -0.8, 0.2, 0, 1, -0.3]
		const sigmas = new Float32Array(head.count).fill(1)
		let result
		// the same face over several frames, as from a camera, so identity settles
		for (let frame = 0; frame < 12; frame++) {
			const weights = Array.from({ length: head.expressionCount }, (_, b) => b === frame % 4 ? 0.8 : b === 7 ? 0.4 : 0)
			result = fitter.fit(render(head, weights, identity, rotation(0.1 * (frame % 3), 0.05)), sigmas)
			if (frame === 11) weights.forEach((w, b) => expect(result.weights[b]).toBeCloseTo(w, 1))
		}
		expect(result.error).toBeLessThan(1)
		result.weights.forEach(w => {
			expect(w).toBeGreaterThanOrEqual(0)
			expect(w).toBeLessThanOrEqual(1)
		})
	})

	it('leaves unused blendshapes at exactly zero by default', () => {
		const head = createHead()
		const fitter = createGnmFitter(head)
		const weights = Array.from({ length: head.expressionCount }, (_, b) => b === 2 ? 0.7 : 0)
		let result
		for (let frame = 0; frame < 6; frame++) result = fitter.fit(render(head, weights, [], rotation(0.1, 0)), new Float32Array(head.count).fill(1))
		expect(result.weights[2]).toBeGreaterThan(0.5)
		weights.forEach((w, b) => { if (!w) expect(result.weights[b]).toBe(0) })
	})
})

describe('GNM blendshape names', () => {
	it.each([
		['lip_corner_puller_l', 'mouthSmileLeft'],
		['eyes_closed_r', 'eyeBlinkRight'],
		['eyes_look_left_r', 'eyeLookInRight'],
		['eyes_look_left_l', 'eyeLookOutLeft'],
		['lip_funneler_rt', 'mouthFunnel'],
		['lip_suck_lb', 'mouthRollLower'],
		['jaw_drop', 'jawOpen'],
		['tongue_out', null],
		['tongue_left', null],
		['cheek_suck_l', null]
	])('pairs %s with %s', (name, expected) => {
		expect(mediaPipeNameFor(name)).toBe(expected)
	})
})
