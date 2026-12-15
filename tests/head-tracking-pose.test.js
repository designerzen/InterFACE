import { readFileSync } from 'node:fs'
import {
	estimateHeadPoseFromLandmarks,
	extractHeadPoseFromMatrix,
	solveHeadPose
} from '../source/models/head-pose.js'
import { enhanceFaceLandmarksModelPrediction } from '../source/models/face-landmarks-calculations.js'
import HeadPoseTracker, { OneEuroFilter } from '../source/people/head-pose-filter.js'
import { normaliseHeadPitchForRange, normaliseHeadYawForRange } from '../source/people/head-note-range.js'

const DEG = Math.PI / 180

// Build a column-major 4x4 rotation matrix R = Ry(yaw) * Rx(-pitchUp) * Rz(roll)
// matching OpenGL camera space (+X right, +Y up, +Z toward viewer).
const makeRotationMatrix4 = (yawDeg, pitchUpDeg, rollDeg, scale = 1) => {
	const psi = yawDeg * DEG
	const theta = -pitchUpDeg * DEG
	const phi = rollDeg * DEG
	const cp = Math.cos(psi), sp = Math.sin(psi)
	const ct = Math.cos(theta), st = Math.sin(theta)
	const cf = Math.cos(phi), sf = Math.sin(phi)

	const r00 = cp * cf + sp * st * sf
	const r10 = ct * sf
	const r20 = -sp * cf + cp * st * sf

	const r01 = -cp * sf + sp * st * cf
	const r11 = ct * cf
	const r21 = sp * sf + cp * st * cf

	const r02 = sp * ct
	const r12 = -st
	const r22 = cp * ct

	return {
		rows: 4,
		columns: 4,
		data: [
			r00 * scale, r10 * scale, r20 * scale, 0,
			r01 * scale, r11 * scale, r21 * scale, 0,
			r02 * scale, r12 * scale, r22 * scale, 0,
			10, -5, -60, 1
		]
	}
}

// Project a rigid synthetic 3D canonical skull into MediaPipe normalised image coords
// (x / width, y / height downward, z / width into screen) for any camera aspect ratio.
const makeSyntheticLandmarks = ({
	yawDeg = 0,
	pitchUpDeg = 0,
	rollDeg = 0,
	width = 640,
	height = 480,
	chinDropY = 0,
	chinBackZ = 0
} = {}) => {
	const aspect = height / width
	const m = makeRotationMatrix4(yawDeg, pitchUpDeg, rollDeg).data
	const rotate = (x, y, z) => [
		m[0] * x + m[4] * y + m[8] * z,
		m[1] * x + m[5] * y + m[9] * z,
		m[2] * x + m[6] * y + m[10] * z
	]
	const toImage = (x, y, z) => {
		const [rx, ry, rz] = rotate(x, y, z)
		return {
			x: 0.5 + rx,
			y: 0.5 - ry / aspect,
			z: -rz
		}
	}

	const points = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }))
	// Place forehead slightly behind subnasale to match real human skull geometry (~0.085 rad).
	const slopeZ = -Math.sin(0.085) * 0.14
	const slopeY = Math.cos(0.085) * 0.14
	points[10] = toImage(0, slopeY, slopeZ)               // forehead
	points[2] = toImage(0, 0, 0)                          // subnasale (nose base, rigid maxilla)
	points[4] = toImage(0, 0.02, 0.05)                    // nose tip
	points[9] = toImage(0, 0.08, 0.01)                    // glabella
	points[0] = toImage(0, -0.02, 0.01)                   // philtrum
	points[152] = toImage(0, -0.14 - chinDropY, -0.02 - chinBackZ) // moving chin (jaw)
	points[33] = toImage(-0.07, 0.06, 0)                  // right eye outer
	points[133] = toImage(-0.03, 0.06, 0.01)              // right eye inner
	points[362] = toImage(0.03, 0.06, 0.01)               // left eye inner
	points[263] = toImage(0.07, 0.06, 0)                  // left eye outer
	points[234] = toImage(-0.11, 0.03, -0.04)             // right temple
	points[454] = toImage(0.11, 0.03, -0.04)              // left temple
	points[447] = toImage(0.11, 0.03, -0.04)
	points[61] = toImage(-0.04, -0.05, 0)                 // mouth left
	points[291] = toImage(0.04, -0.05, 0)                 // mouth right
	points[13] = toImage(0, -0.045, 0.01)                 // upper inner lip
	points[14] = toImage(0, -0.055, 0.01)                 // lower inner lip
	return points
}

const makeBlendshapes = (overrides = {}) => ({
	categories: Object.entries(overrides).map(([categoryName, score], index) => ({
		index,
		categoryName,
		score
	}))
})

describe('3D head pose solver', () => {
	test('extracts exact decoupled yaw, pitch and roll from MediaPipe transformation matrices', () => {
		const matrix = makeRotationMatrix4(-24, 18, 15, 1.25)
		const mirrored = extractHeadPoseFromMatrix(matrix, true)
		expect(mirrored.source).toBe('matrix')
		expect(mirrored.headYawRadians / DEG).toBeCloseTo(24, 3)
		expect(mirrored.headPitchRadians / DEG).toBeCloseTo(18, 3)
		expect(mirrored.headRollRadians / DEG).toBeCloseTo(-15, 3)

		const unmirrored = extractHeadPoseFromMatrix(matrix, false)
		expect(unmirrored.headYawRadians / DEG).toBeCloseTo(-24, 3)
		expect(unmirrored.headPitchRadians / DEG).toBeCloseTo(18, 3)
		expect(unmirrored.headRollRadians / DEG).toBeCloseTo(15, 3)

		// Neutral level pose stays at 0° regardless of mirror mode (no ±π wrap bug)
		const neutral = makeRotationMatrix4(0, 0, 0)
		expect(extractHeadPoseFromMatrix(neutral, true).headRollRadians).toBeCloseTo(0, 6)
		expect(extractHeadPoseFromMatrix(neutral, false).headRollRadians).toBeCloseTo(0, 6)
	})

	test('3D skull-frame fallback is immune to jaw opening and aspect-ratio distortion', () => {
		const closedJaw = estimateHeadPoseFromLandmarks(
			makeSyntheticLandmarks({ yawDeg: -15, pitchUpDeg: 12, rollDeg: 20, width: 1280, height: 720, chinDropY: 0 }),
			true,
			{ width: 1280, height: 720 }
		)
		const wideOpenJaw = estimateHeadPoseFromLandmarks(
			makeSyntheticLandmarks({ yawDeg: -15, pitchUpDeg: 12, rollDeg: 20, width: 1280, height: 720, chinDropY: 0.12, chinBackZ: 0.06 }),
			true,
			{ width: 1280, height: 720 }
		)

		expect(closedJaw.headPitchRadians / DEG).toBeCloseTo(12, 1)
		expect(closedJaw.headYawRadians / DEG).toBeCloseTo(15, 1)
		expect(closedJaw.headRollRadians / DEG).toBeCloseTo(-20, 1)
		// Dropping the chin must not shift pitch at all
		expect(wideOpenJaw.headPitchRadians).toBeCloseTo(closedJaw.headPitchRadians, 6)

		// Identical physical 30° roll across 16:9, 4:3, 1:1 and 9:16 portrait frames
		for (const [width, height] of [[1280, 720], [640, 480], [512, 512], [720, 1280]]) {
			const pose = estimateHeadPoseFromLandmarks(
				makeSyntheticLandmarks({ rollDeg: 30, pitchUpDeg: 0, width, height }),
				true,
				{ width, height }
			)
			expect(pose.headRollRadians / DEG).toBeCloseTo(-30, 1)
			expect(Math.abs(pose.headPitchRadians / DEG)).toBeLessThan(0.5)
		}
	})

	test('agrees closely with MediaPipe matrix on real recorded face fixture', () => {
		const raw = JSON.parse(readFileSync('source/tests/test.face-stream.json', 'utf8'))
		const frames = (Array.isArray(raw) ? raw : Object.values(raw).flat())
			.filter(frame => frame?.facialTransformationMatrixes?.data && frame?.keypoints?.length >= 468)
		const sample = frames[0]
		const unflippedLandmarks = sample.keypoints.map(point => ({
			...point,
			x: sample.flipped ? 1 - point.x : point.x
		}))

		const fromMatrix = solveHeadPose({
			landmarks: unflippedLandmarks,
			matrix: sample.facialTransformationMatrixes,
			flipHorizontally: true
		})
		const fromLandmarks = estimateHeadPoseFromLandmarks(unflippedLandmarks, true, { width: 640, height: 480 })

		expect(fromMatrix.source).toBe('matrix')
		expect(Math.sign(fromLandmarks.headYawRadians)).toBe(Math.sign(fromMatrix.headYawRadians))
		expect(Math.sign(fromLandmarks.headPitchRadians)).toBe(Math.sign(fromMatrix.headPitchRadians))
		expect(Math.sign(fromLandmarks.headRollRadians)).toBe(Math.sign(fromMatrix.headRollRadians))
		expect(Math.abs(fromLandmarks.headRollRadians - fromMatrix.headRollRadians) / DEG).toBeLessThan(5)
		expect(Math.abs(fromLandmarks.headPitchRadians - fromMatrix.headPitchRadians) / DEG).toBeLessThan(5)
	})
})

describe('eye gaze and true-radian range fixes', () => {
	test('computes centred, symmetric horizontal and vertical eye gaze from all look blendshapes', () => {
		const straight = enhanceFaceLandmarksModelPrediction(
			makeSyntheticLandmarks(),
			makeBlendshapes({}),
			makeRotationMatrix4(0, 0, 0),
			100,
			true,
			{ width: 640, height: 480 }
		)
		expect(straight.eyesHorizontal).toBe(0)
		expect(straight.eyesVertical).toBe(0)
		expect(straight.gazeHorizontal).toBeCloseTo(0.5)
		expect(straight.gazeVertical).toBeCloseTo(0.5)

		const lookRightMirrored = enhanceFaceLandmarksModelPrediction(
			makeSyntheticLandmarks(),
			makeBlendshapes({ eyeLookOutRight: 0.8, eyeLookInLeft: 0.8 }),
			makeRotationMatrix4(0, 0, 0),
			110,
			true,
			{ width: 640, height: 480 }
		)
		const lookLeftMirrored = enhanceFaceLandmarksModelPrediction(
			makeSyntheticLandmarks(),
			makeBlendshapes({ eyeLookInRight: 0.8, eyeLookOutLeft: 0.8 }),
			makeRotationMatrix4(0, 0, 0),
			120,
			true,
			{ width: 640, height: 480 }
		)
		expect(lookRightMirrored.eyesHorizontal).toBeCloseTo(0.8)
		expect(lookLeftMirrored.eyesHorizontal).toBeCloseTo(-0.8)
		expect(lookRightMirrored.isLookingRight).toBe(true)
		expect(lookLeftMirrored.isLookingRight).toBe(false)

		const lookUp = enhanceFaceLandmarksModelPrediction(
			makeSyntheticLandmarks(),
			makeBlendshapes({ eyeLookUpLeft: 0.75, eyeLookUpRight: 0.75 }),
			makeRotationMatrix4(0, 0, 0),
			130,
			true
		)
		const lookDown = enhanceFaceLandmarksModelPrediction(
			makeSyntheticLandmarks(),
			makeBlendshapes({ eyeLookDownLeft: 0.75, eyeLookDownRight: 0.75 }),
			makeRotationMatrix4(0, 0, 0),
			140,
			true
		)
		expect(lookUp.eyesVertical).toBeCloseTo(-0.75)
		expect(lookDown.eyesVertical).toBeCloseTo(0.75)
	})

	test('normalises pitch and yaw from true radians when available', () => {
		expect(normaliseHeadPitchForRange({ headPitchRadians: 22.5 * DEG, pitch: 0 }, 90, 0)).toBeCloseTo(0.5, 4)
		expect(normaliseHeadPitchForRange({ headPitchRadians: 10 * DEG, pitch: 0 }, 90, 10)).toBeCloseTo(0, 4)
		expect(normaliseHeadYawForRange({ headYawRadians: 30 * DEG, yaw: 0 }, 60)).toBeCloseTo(1, 4)
		expect(normaliseHeadYawForRange({ headYawRadians: -15 * DEG, yaw: 0 }, 60)).toBeCloseTo(-0.5, 4)
	})
})

describe('One-Euro jitter filter and 3D neutral pose calibration', () => {
	test('suppresses resting jitter while staying responsive to fast head sweeps', () => {
		const filter = new OneEuroFilter({ minCutoff: 1.4, beta: 2.5 })
		const jitterAmp = 1.5 * DEG
		const restingOutputs = []
		for (let i = 0; i < 30; i++) {
			const noisy = (i % 2 === 0 ? 1 : -1) * jitterAmp
			restingOutputs.push(filter.filter(noisy, 1000 + i * 33))
		}
		const peakResting = Math.max(...restingOutputs.slice(6).map(Math.abs))
		expect(peakResting).toBeLessThan(jitterAmp * 0.4)

		// Rapid 40° nod over 120ms tracks closely with low lag
		let tracked = 0
		for (let step = 1; step <= 4; step++) {
			tracked = filter.filter((step / 4) * 40 * DEG, 2000 + step * 30)
		}
		expect(tracked / DEG).toBeGreaterThan(28)
	})

	test('calibrates an off-centre 3D resting head pose to zero and measures relative motion cleanly', () => {
		const tracker = new HeadPoseTracker()
		const neutralMatrix = makeRotationMatrix4(-18, -12, 10)
		const restingPrediction = enhanceFaceLandmarksModelPrediction(
			makeSyntheticLandmarks(),
			makeBlendshapes({}),
			neutralMatrix,
			1000,
			true
		)

		const beforeCal = tracker.update(restingPrediction, 1000, { filter: false })
		expect(beforeCal.headYawRadians / DEG).toBeCloseTo(18, 2)
		expect(beforeCal.headPitchRadians / DEG).toBeCloseTo(-12, 2)
		expect(beforeCal.headRollRadians / DEG).toBeCloseTo(-10, 2)

		expect(tracker.calibrate(beforeCal)).toBe(true)
		expect(tracker.isCalibrated).toBe(true)

		// Holding the same off-centre resting pose now reads (0, 0, 0)
		const centred = tracker.update(restingPrediction, 1033, { filter: false })
		expect(Math.abs(centred.headYawRadians / DEG)).toBeLessThan(0.1)
		expect(Math.abs(centred.headPitchRadians / DEG)).toBeLessThan(0.1)
		expect(Math.abs(centred.headRollRadians / DEG)).toBeLessThan(0.1)

		// Repeating calibrate on an already-calibrated prediction still uses rawPose
		expect(tracker.calibrate(centred)).toBe(true)
		const stillCentred = tracker.update(restingPrediction, 1066, { filter: false })
		expect(Math.abs(stillCentred.headPitchRadians / DEG)).toBeLessThan(0.1)

		// Clearing calibration restores the true camera pose
		tracker.clearCalibration()
		expect(tracker.isCalibrated).toBe(false)
		const restored = tracker.update(restingPrediction, 1100, { filter: false })
		expect(restored.headYawRadians / DEG).toBeCloseTo(18, 2)
	})
})
