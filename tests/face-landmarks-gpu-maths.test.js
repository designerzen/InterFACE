import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { unzipSync } from 'fflate'
import {
	createBlazeFaceAnchors, pinDynamicDimensions, getShapeSignatures, getLetterbox, decodeDetections, intersectionOverUnion,
	weightedNonMaxSuppression, getRegionFromDetection, getRegionFromLandmarks,
	getRegionCropTransform, projectLandmarks, presenceFromLogit,
	DETECTOR_VALUES_PER_ANCHOR, LANDMARK_RIGHT_EYE, LANDMARK_LEFT_EYE
} from '../source/models/face-landmarks-gpu-maths.js'

// apply a canvas transform {a,b,c,d,e,f} to an image point
const transform = (m, x, y) => ({ x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f })

const detection = (score, xMin, yMin, width, height, eyes = [[0.4, 0.5], [0.6, 0.5]]) => ({
	score, xMin, yMin, width, height,
	keypoints: [...eyes, [0.5, 0.6], [0.5, 0.7], [0.3, 0.5], [0.7, 0.5]].map(([x, y]) => ({ x, y }))
})

describe('BlazeFace anchors', () => {
	test('short range produces 896 anchors in model output order', () => {
		const anchors = createBlazeFaceAnchors()
		expect(anchors.length).toBe(896 * 2)
		// first grid is 16x16 with 2 anchors per cell
		expect(anchors[0]).toBeCloseTo(0.5 / 16)
		expect(anchors[2]).toBeCloseTo(0.5 / 16)
		expect(anchors[4]).toBeCloseTo(1.5 / 16)
		// the three stride-16 layers merge onto one 8x8 grid with 6 anchors per cell
		expect(anchors[512 * 2]).toBeCloseTo(0.5 / 8)
		expect(anchors[(512 + 6) * 2]).toBeCloseTo(1.5 / 8)
		expect(anchors[895 * 2]).toBeCloseTo(7.5 / 8)
		expect(anchors[895 * 2 + 1]).toBeCloseTo(7.5 / 8)
	})
})

describe('letterboxing and decoding', () => {
	test('a landscape camera is padded top and bottom', () => {
		const box = getLetterbox(640, 480, 128)
		expect(box.scale).toBeCloseTo(0.2)
		expect(box.width).toBeCloseTo(128)
		expect(box.height).toBeCloseTo(96)
		expect(box.padX).toBeCloseTo(0)
		expect(box.padY).toBeCloseTo(0.125)
	})

	test('decodes a confident anchor into image coordinates and skips weak ones', () => {
		const anchors = Float32Array.from([0.5, 0.5, 0.25, 0.25])
		const boxes = new Float32Array(2 * DETECTOR_VALUES_PER_ANCHOR)
		// anchor 0: centred on the anchor, 32px square in a 128px input
		boxes[2] = 32
		boxes[3] = 32
		boxes[4] = -8 // right eye 8px left of centre
		boxes[6] = 8 // left eye 8px right of centre
		const scores = Float32Array.from([5, -5])
		const letterbox = getLetterbox(640, 480, 128)
		const [face, ...rest] = decodeDetections(boxes, scores, anchors, letterbox, 0.5, 128)
		expect(rest).toHaveLength(0)
		expect(face.score).toBeCloseTo(presenceFromLogit(5))
		expect(face.width).toBeCloseTo(0.25)
		// 0.25 of the detector height is a third of the 75% the image occupies
		expect(face.height).toBeCloseTo(0.25 / 0.75)
		expect(face.xMin + face.width / 2).toBeCloseTo(0.5)
		expect(face.yMin + face.height / 2).toBeCloseTo(0.5)
		expect(face.keypoints[0].x).toBeCloseTo(0.5 - 8 / 128)
		expect(face.keypoints[1].x).toBeCloseTo(0.5 + 8 / 128)
	})

	test('scores are clipped rather than overflowing', () => {
		expect(presenceFromLogit(1e6)).toBeCloseTo(1)
		expect(presenceFromLogit(-1e6)).toBeCloseTo(0)
		expect(Number.isFinite(presenceFromLogit(-1e6))).toBe(true)
	})
})

describe('weighted non-max suppression', () => {
	test('merges overlapping boxes by score and keeps separate faces', () => {
		const strong = detection(0.9, 0.1, 0.1, 0.2, 0.2)
		const weak = detection(0.3, 0.12, 0.1, 0.2, 0.2)
		const other = detection(0.6, 0.6, 0.6, 0.2, 0.2)
		expect(intersectionOverUnion(strong, weak)).toBeGreaterThan(0.3)
		const results = weightedNonMaxSuppression([weak, other, strong])
		expect(results).toHaveLength(2)
		expect(results[0].score).toBe(0.9)
		expect(results[0].xMin).toBeCloseTo((0.1 * 0.9 + 0.12 * 0.3) / 1.2)
		expect(results[1].xMin).toBeCloseTo(0.6)
	})

	test('stops at the requested number of faces', () => {
		const faces = [detection(0.9, 0, 0, 0.1, 0.1), detection(0.8, 0.5, 0.5, 0.1, 0.1)]
		expect(weightedNonMaxSuppression(faces, 1)).toHaveLength(1)
	})
})

describe('region of interest', () => {
	const W = 640, H = 480, SIZE = 256

	test('a level face gives no rotation and a 1.5x square', () => {
		const region = getRegionFromDetection(detection(1, 0.4, 0.4, 0.2, 0.2), W, H)
		expect(region.rotation).toBeCloseTo(0)
		expect(region.centreX).toBeCloseTo(320)
		expect(region.centreY).toBeCloseTo(240)
		expect(region.size).toBeCloseTo(0.2 * W * 1.5)
	})

	test.each([[0.45], [0.55]])('the crop levels tilted eyes and keeps the right eye on the left (left eye y %s)', leftEyeY => {
		const face = detection(1, 0.4, 0.4, 0.2, 0.2, [[0.4, 0.5], [0.6, leftEyeY]])
		const region = getRegionFromDetection(face, W, H)
		const crop = getRegionCropTransform(region, SIZE)
		const right = transform(crop, face.keypoints[0].x * W, face.keypoints[0].y * H)
		const left = transform(crop, face.keypoints[1].x * W, face.keypoints[1].y * H)
		expect(right.y).toBeCloseTo(left.y)
		expect(right.x).toBeLessThan(left.x)
	})

	test('the crop centre lands on the region centre', () => {
		const region = { centreX: 300, centreY: 200, size: 180, rotation: 0.4 }
		const centre = transform(getRegionCropTransform(region, SIZE), 300, 200)
		expect(centre.x).toBeCloseTo(SIZE / 2)
		expect(centre.y).toBeCloseTo(SIZE / 2)
	})

	test('projecting crop points inverts the crop transform', () => {
		const region = { centreX: 310, centreY: 230, size: 200, rotation: -0.35 }
		const crop = getRegionCropTransform(region, SIZE)
		const points = [[250, 190], [360, 260], [310, 230]]
		const values = new Float32Array(points.length * 3)
		points.forEach(([x, y], i) => {
			const p = transform(crop, x, y)
			values.set([p.x, p.y, SIZE / 4], i * 3)
		})
		const landmarks = projectLandmarks(values, region, SIZE, W, H)
		points.forEach(([x, y], i) => {
			expect(landmarks[i].x).toBeCloseTo(x / W)
			expect(landmarks[i].y).toBeCloseTo(y / H)
		})
		// z keeps MediaPipe's scale: crop pixels to image pixels, over image width
		expect(landmarks[0].z).toBeCloseTo(SIZE / 4 * (200 / SIZE) / W)
	})

	test('projectLandmarks reuses a caller-provided target pool in place', () => {
		const region = { centreX: 320, centreY: 240, size: 256, rotation: 0 }
		const pool = []
		const first = projectLandmarks(Float32Array.of(128, 128, 10, 148, 108, 20), region, SIZE, W, H, 2, pool)
		expect(first).toBe(pool)
		const firstPointRef = pool[0]
		const second = projectLandmarks(Float32Array.of(138, 138, 30, 158, 118, 40), region, SIZE, W, H, 2, pool)
		expect(second).toBe(pool)
		expect(pool[0]).toBe(firstPointRef)
		expect(pool[0].x).toBeCloseTo(330 / W)
		expect(pool[0].y).toBeCloseTo(250 / H)
	})

	test('landmarks track the face for the next frame', () => {
		const landmarks = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }))
		landmarks[0] = { x: 0.4, y: 0.3 }
		landmarks[1] = { x: 0.6, y: 0.7 }
		landmarks[LANDMARK_RIGHT_EYE] = { x: 0.45, y: 0.45 }
		landmarks[LANDMARK_LEFT_EYE] = { x: 0.55, y: 0.45 }
		const region = getRegionFromLandmarks(landmarks, W, H)
		expect(region.centreX).toBeCloseTo(320)
		expect(region.centreY).toBeCloseTo(240)
		expect(region.size).toBeCloseTo(Math.max(0.2 * W, 0.4 * H) * 1.5)
		expect(region.rotation).toBeCloseTo(0)
		expect(getRegionFromLandmarks(landmarks.slice(0, 10), W, H)).toBeNull()
	})
})

describe('shipped models', () => {
	const models = unzipSync(readFileSync(resolve(__dirname, '../source/models/tasks/face_landmarker.task')))
	const isDynamic = shape => shape.some(size => size < 0)

	test('pins the dynamic batch of the landmark model so LiteRT.js can run it', () => {
		const bytes = models['face_landmarks_detector.tflite'].slice()
		const before = getShapeSignatures(bytes)
		expect(before[0]).toEqual([-1, 256, 256, 3])
		expect(pinDynamicDimensions(bytes)).toBeGreaterThan(0)
		const after = getShapeSignatures(bytes)
		expect(after).toHaveLength(before.length)
		expect(after.filter(isDynamic)).toHaveLength(0)
		expect(after[0]).toEqual([1, 256, 256, 3])
		// only the -1 values change; the file keeps its size
		expect(bytes.length).toBe(models['face_landmarks_detector.tflite'].length)
	})

	test.each(['face_detector.tflite', 'face_blendshapes.tflite'])('leaves the static %s untouched', name => {
		const bytes = models[name].slice()
		expect(pinDynamicDimensions(bytes)).toBe(0)
		expect(bytes).toEqual(models[name])
	})
})
