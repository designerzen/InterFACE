import { MOUTH_CROP_SIZE, mouthCropTransform } from '../source/tests/mouth-crop.js'
import { augment, balance, createMouthDataset, splitByRuns, standardise, TONGUE_OUT } from '../source/tests/tongue-model.js'

const SIZE = MOUTH_CROP_SIZE
const seeded = (seed = 7) => () => (seed = (seed * 16807) % 2147483647) / 2147483647

// jsdom's Blob has no arrayBuffer()
const bytesOf = blob => new Promise(resolve => {
	const reader = new FileReader()
	reader.onload = () => resolve(reader.result)
	reader.readAsArrayBuffer(blob)
})

const apply = ([a, b, c, d, e, f], [x, y]) => [a * x + c * y + e, b * x + d * y + f]

// A crop of skin with a dark mouth, and with a tongue hanging below it when out
const drawMouth = (tongueOut, random) => {
	const crop = new Uint8Array(SIZE * SIZE * 3)
	const shade = 0.7 + random() * 0.6
	for (let y = 0; y < SIZE; y++) {
		for (let x = 0; x < SIZE; x++) {
			const mouth = ((x - 24) / 11) ** 2 + ((y - 16) / 4) ** 2 < 1
			const tongue = tongueOut && ((x - 24) / 6) ** 2 + ((y - 24) / 9) ** 2 < 1
			const colour = tongue ? [215, 95, 110] : mouth ? [30, 12, 14] : [190, 145, 120]
			crop.set(colour.map(value => value * shade + (random() - 0.5) * 20), (y * SIZE + x) * 3)
		}
	}
	return crop
}

describe('mouth crop', () => {
	it('levels the mouth corners and centres the crop below them', () => {
		const points = Array.from({ length: 478 }, () => [0, 0])
		// a mouth 40 px wide, tilted by 30°
		const angle = Math.PI / 6
		points[61] = [100, 100]
		points[291] = [100 + 40 * Math.cos(angle), 100 + 40 * Math.sin(angle)]
		const transform = mouthCropTransform(points)
		const [left, right] = [apply(transform, points[61]), apply(transform, points[291])]
		expect(left[1]).toBeCloseTo(right[1], 6)
		expect((left[0] + right[0]) / 2).toBeCloseTo(SIZE / 2, 6)
		// the corners sit above the centre, leaving room below for a tongue
		expect(left[1]).toBeLessThan(SIZE / 2)
		expect(right[0] - left[0]).toBeCloseTo(SIZE / 2.2, 6)
	})

	it('gives nothing for a mouth with no width', () => {
		expect(mouthCropTransform(Array.from({ length: 478 }, () => [5, 5]))).toBeNull()
	})
})

describe('mouth crop dataset', () => {
	it('saves and loads crops with their labels', async () => {
		const random = seeded()
		const dataset = createMouthDataset()
		dataset.add(drawMouth(true, random), 0.8)
		dataset.add(drawMouth(false, random), 0.05)
		const copy = createMouthDataset()
		expect(copy.load(await bytesOf(dataset.toBlob()))).toBe(2)
		expect(copy.labels[0]).toBeCloseTo(0.8, 6)
		expect(copy.crops[1]).toEqual(dataset.crops[1])
		expect(copy.positives).toBe(1)
	})

	it('refuses a file that is not mouth crops', () => {
		expect(() => createMouthDataset().load(new Uint32Array([1, 2, 3]).buffer)).toThrow()
	})

	it('validates on whole runs of neighbouring frames', () => {
		const { training, validation } = splitByRuns(200, 20, 5)
		expect(validation).toEqual(Array.from({ length: 40 }, (_, i) => (i < 20 ? 80 : 180) + i % 20))
		expect(training.length + validation.length).toBe(200)
	})

	it('repeats tongue-out frames until they are a fair share', () => {
		const labels = Array.from({ length: 100 }, (_, i) => i < 5 ? 0.9 : 0)
		const indices = labels.map((_, i) => i)
		const balanced = balance(indices, labels, 0.35)
		expect(balanced.filter(i => labels[i] > TONGUE_OUT).length / balanced.length).toBeGreaterThanOrEqual(0.35)
	})

	it('removes brightness and colour cast before the network sees a crop', () => {
		const random = seeded()
		const crop = drawMouth(true, random)
		const dim = crop.map((value, i) => value * (i % 3 === 2 ? 0.4 : 0.6))
		const [a, b] = [standardise(crop), standardise(dim)]
		a.forEach((value, i) => expect(b[i]).toBeCloseTo(value, 0))
	})

	it('keeps augmented crops the same size and in range', () => {
		const crop = drawMouth(true, seeded())
		const changed = augment(crop, seeded(3))
		expect(changed.length).toBe(crop.length)
		expect(changed).not.toEqual(crop)
	})
})
