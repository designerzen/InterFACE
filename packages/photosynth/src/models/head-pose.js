import { clamp, ONE_DEGREE_IN_RADIANS } from "../maths/maths.js"

const NORMALISED_ANGLE_RANGE_RADIANS = 45 * ONE_DEGREE_IN_RADIANS
const INV_NORMALISED_ANGLE_RANGE = 1 / NORMALISED_ANGLE_RANGE_RADIANS
// Rigid upper-skull vector from subnasale (2) to forehead (10) leans slightly back
// relative to MediaPipe's canonical upright face axis.
const ANATOMICAL_SKULL_PITCH_OFFSET_RADIANS = 0.085
const COS_SKULL_OFFSET = Math.cos(ANATOMICAL_SKULL_PITCH_OFFSET_RADIANS)
const SIN_SKULL_OFFSET = Math.sin(ANATOMICAL_SKULL_PITCH_OFFSET_RADIANS)

const finite = value => Number.isFinite(value) ? value : 0

/**
 * Extract a clean 3×3 column-major rotation matrix [r00, r10, r20, r01, r11, r21, r02, r12, r22]
 * from a 16-element column-major 4×4 matrix or 9-element 3×3 rotation matrix.
 * Writes into `out` when provided to avoid per-frame allocations.
 */
export const extractRotationMatrix3 = (matrix, out = null) => {
	const data = matrix?.data ?? matrix
	if (!data) return null
	const length = data.length
	if (length !== 16 && length !== 9) return null

	const stride = length === 16 ? 4 : 3
	const c0x = data[0], c0y = data[1], c0z = data[2]
	const l0 = Math.hypot(c0x, c0y, c0z)
	if (!Number.isFinite(l0) || l0 < 1e-7) return null

	const c1x = data[stride], c1y = data[stride + 1], c1z = data[stride + 2]
	const l1 = Math.hypot(c1x, c1y, c1z)
	if (!Number.isFinite(l1) || l1 < 1e-7) return null

	const c2x = data[stride * 2], c2y = data[stride * 2 + 1], c2z = data[stride * 2 + 2]
	const l2 = Math.hypot(c2x, c2y, c2z)
	if (!Number.isFinite(l2) || l2 < 1e-7) return null

	const inv0 = 1 / l0
	const inv1 = 1 / l1
	const inv2 = 1 / l2
	if (out)
	{
		out[0] = c0x * inv0; out[1] = c0y * inv0; out[2] = c0z * inv0
		out[3] = c1x * inv1; out[4] = c1y * inv1; out[5] = c1z * inv1
		out[6] = c2x * inv2; out[7] = c2y * inv2; out[8] = c2z * inv2
		return out
	}
	return [
		c0x * inv0, c0y * inv0, c0z * inv0,
		c1x * inv1, c1y * inv1, c1z * inv1,
		c2x * inv2, c2y * inv2, c2z * inv2
	]
}

/**
 * Multiply transpose(A) * B for 3×3 column-major rotation matrices (computes relative rotation A^-1 * B).
 * Writes into `out` when provided to avoid per-frame allocations.
 */
export const multiplyTransposeRotation3 = (a, b, out = null) => {
	const target = out ?? new Float32Array(9)
	const a0 = a[0], a1 = a[1], a2 = a[2]
	const a3 = a[3], a4 = a[4], a5 = a[5]
	const a6 = a[6], a7 = a[7], a8 = a[8]

	const b0 = b[0], b1 = b[1], b2 = b[2]
	target[0] = a0 * b0 + a1 * b1 + a2 * b2
	target[1] = a3 * b0 + a4 * b1 + a5 * b2
	target[2] = a6 * b0 + a7 * b1 + a8 * b2

	const b3 = b[3], b4 = b[4], b5 = b[5]
	target[3] = a0 * b3 + a1 * b4 + a2 * b5
	target[4] = a3 * b3 + a4 * b4 + a5 * b5
	target[5] = a6 * b3 + a7 * b4 + a8 * b5

	const b6 = b[6], b7 = b[7], b8 = b[8]
	target[6] = a0 * b6 + a1 * b7 + a2 * b8
	target[7] = a3 * b6 + a4 * b7 + a5 * b8
	target[8] = a6 * b6 + a7 * b7 + a8 * b8
	return target
}

/**
 * Extract decoupled YXZ Euler head angles in radians from a 3×3 column-major rotation matrix
 * in right-handed OpenGL camera space (+X camera-right, +Y up, +Z toward viewer).
 *
 * Conventions (screen-aligned):
 * - headPitchRadians: positive = looking UP, negative = looking DOWN
 * - headYawRadians:   positive = facing screen-RIGHT, negative = facing screen-LEFT
 * - headRollRadians:  negative = tilted clockwise (screen-RIGHT), positive = counter-clockwise (screen-LEFT)
 */
export const extractEulerFromRotationMatrix3 = (r, flipHorizontally = true, out = null) => {
	const r10 = r[1]
	const r11 = r[4]
	const r02 = r[6]
	const r12 = r[7]
	const r22 = r[8]

	const headPitchRadians = Math.atan2(r12, Math.hypot(r10, r11))
	const cameraYaw = Math.atan2(r02, r22)
	const cameraRoll = Math.atan2(r10, r11)

	const headYawRadians = flipHorizontally ? -cameraYaw : cameraYaw
	const headRollRadians = flipHorizontally ? -cameraRoll : cameraRoll

	const yaw = clamp(headYawRadians * INV_NORMALISED_ANGLE_RANGE, -1, 1)
	const pitch = clamp(headPitchRadians * INV_NORMALISED_ANGLE_RANGE, -1, 1)
	const roll = clamp(headRollRadians * INV_NORMALISED_ANGLE_RANGE, -1, 1)

	if (out)
	{
		out.headYawRadians = headYawRadians
		out.headPitchRadians = headPitchRadians
		out.headRollRadians = headRollRadians
		out.yaw = yaw
		out.pitch = pitch
		out.roll = roll
		return out
	}

	return {
		headYawRadians,
		headPitchRadians,
		headRollRadians,
		yaw,
		pitch,
		roll
	}
}

export const extractHeadPoseFromMatrix = (matrix, flipHorizontally = true) => {
	const rotationMatrix = extractRotationMatrix3(matrix)
	if (!rotationMatrix) return null
	const r10 = rotationMatrix[1]
	const r11 = rotationMatrix[4]
	const r02 = rotationMatrix[6]
	const r12 = rotationMatrix[7]
	const r22 = rotationMatrix[8]

	const headPitchRadians = Math.atan2(r12, Math.hypot(r10, r11))
	const cameraYaw = Math.atan2(r02, r22)
	const cameraRoll = Math.atan2(r10, r11)
	const headYawRadians = flipHorizontally ? -cameraYaw : cameraYaw
	const headRollRadians = flipHorizontally ? -cameraRoll : cameraRoll

	return {
		headYawRadians,
		headPitchRadians,
		headRollRadians,
		yaw: clamp(headYawRadians * INV_NORMALISED_ANGLE_RANGE, -1, 1),
		pitch: clamp(headPitchRadians * INV_NORMALISED_ANGLE_RANGE, -1, 1),
		roll: clamp(headRollRadians * INV_NORMALISED_ANGLE_RANGE, -1, 1),
		rotationMatrix,
		source: "matrix"
	}
}

/**
 * Build a 3D rigid orthonormal skull frame from wide-baseline, non-jaw MediaPipe landmarks
 * in unmirrored camera space (before horizontal mirroring is applied).
 * Pure scalar arithmetic with zero intermediate vector allocations.
 */
export const estimateHeadPoseFromLandmarks = (landmarks, flipHorizontally = true, frameSize = null) => {
	if (!Array.isArray(landmarks)) return null

	const rightEyeOuter = landmarks[33] ?? landmarks[133]
	const leftEyeOuter = landmarks[263] ?? landmarks[362]
	const forehead = landmarks[10]
	const noseBase = landmarks[2] ?? landmarks[1] ?? landmarks[4]
	if (!rightEyeOuter || !leftEyeOuter || !forehead || !noseBase) return null

	const width = frameSize ? Number(frameSize.width) : 0
	const height = frameSize ? Number(frameSize.height) : 0
	const aspect = (Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) ?
		height / width :
		1

	// Isotropic right-handed OpenGL camera space: (x, -y * aspect, -z)
	let rightX = finite(leftEyeOuter.x) - finite(rightEyeOuter.x)
	let rightY = (finite(rightEyeOuter.y) - finite(leftEyeOuter.y)) * aspect
	let rightZ = finite(rightEyeOuter.z) - finite(leftEyeOuter.z)

	const rightTemple = landmarks[234]
	const leftTemple = landmarks[454] ?? landmarks[447]
	if (rightTemple && leftTemple)
	{
		rightX += finite(leftTemple.x) - finite(rightTemple.x)
		rightY += (finite(rightTemple.y) - finite(leftTemple.y)) * aspect
		rightZ += finite(rightTemple.z) - finite(leftTemple.z)
	}

	const rxLen = Math.hypot(rightX, rightY, rightZ)
	if (!Number.isFinite(rxLen) || rxLen < 1e-7) return null
	const rxInv = 1 / rxLen
	const rx0x = rightX * rxInv, rx0y = rightY * rxInv, rx0z = rightZ * rxInv

	const upX = finite(forehead.x) - finite(noseBase.x)
	const upY = (finite(noseBase.y) - finite(forehead.y)) * aspect
	const upZ = finite(noseBase.z) - finite(forehead.z)
	const ryLen = Math.hypot(upX, upY, upZ)
	if (!Number.isFinite(ryLen) || ryLen < 1e-7) return null
	const ryInv = 1 / ryLen
	const ry0x = upX * ryInv, ry0y = upY * ryInv, ry0z = upZ * ryInv

	// Gram-Schmidt orthonormal basis: rz = normalize(rx0 × ry0)
	let rzx = rx0y * ry0z - rx0z * ry0y
	let rzy = rx0z * ry0x - rx0x * ry0z
	let rzz = rx0x * ry0y - rx0y * ry0x
	const rzLen = Math.hypot(rzx, rzy, rzz)
	if (!Number.isFinite(rzLen) || rzLen < 1e-7) return null
	const rzInv = 1 / rzLen
	rzx *= rzInv; rzy *= rzInv; rzz *= rzInv

	// ry = normalize(rz × rx0)
	let ryx = rzy * rx0z - rzz * rx0y
	let ryy = rzz * rx0x - rzx * rx0z
	let ryz = rzx * rx0y - rzy * rx0x
	const ryOrthLen = Math.hypot(ryx, ryy, ryz)
	if (!Number.isFinite(ryOrthLen) || ryOrthLen < 1e-7) return null
	const ryOrthInv = 1 / ryOrthLen
	ryx *= ryOrthInv; ryy *= ryOrthInv; ryz *= ryOrthInv

	// rx = ry × rz (already unit length since ry ⟂ rz)
	const rxx = ryy * rzz - ryz * rzy
	const rxy = ryz * rzx - ryx * rzz
	const rxz = ryx * rzy - ryy * rzx

	// Compensate anatomical backward slope between subnasale (2) and forehead (10)
	const ryCalX = ryx * COS_SKULL_OFFSET + rzx * SIN_SKULL_OFFSET
	const ryCalY = ryy * COS_SKULL_OFFSET + rzy * SIN_SKULL_OFFSET
	const ryCalZ = ryz * COS_SKULL_OFFSET + rzz * SIN_SKULL_OFFSET
	const rzCalX = -ryx * SIN_SKULL_OFFSET + rzx * COS_SKULL_OFFSET
	const rzCalY = -ryy * SIN_SKULL_OFFSET + rzy * COS_SKULL_OFFSET
	const rzCalZ = -ryz * SIN_SKULL_OFFSET + rzz * COS_SKULL_OFFSET

	const rotationMatrix = [
		rxx, rxy, rxz,
		ryCalX, ryCalY, ryCalZ,
		rzCalX, rzCalY, rzCalZ
	]

	const headPitchRadians = Math.atan2(rzCalY, Math.hypot(rxy, ryCalY))
	const cameraYaw = Math.atan2(rzCalX, rzCalZ)
	const cameraRoll = Math.atan2(rxy, ryCalY)
	const headYawRadians = flipHorizontally ? -cameraYaw : cameraYaw
	const headRollRadians = flipHorizontally ? -cameraRoll : cameraRoll

	return {
		headYawRadians,
		headPitchRadians,
		headRollRadians,
		yaw: clamp(headYawRadians * INV_NORMALISED_ANGLE_RANGE, -1, 1),
		pitch: clamp(headPitchRadians * INV_NORMALISED_ANGLE_RANGE, -1, 1),
		roll: clamp(headRollRadians * INV_NORMALISED_ANGLE_RANGE, -1, 1),
		rotationMatrix,
		source: "landmarks"
	}
}

/**
 * Solve 3D head pose using MediaPipe's Procrustes transformation matrix when available,
 * falling back to the rigid 3D skull-frame landmark solver otherwise (e.g. LiteRT WebGPU).
 */
export const solveHeadPose = ({
	landmarks = null,
	matrix = null,
	flipHorizontally = true,
	frameSize = null
} = {}) => {
	return extractHeadPoseFromMatrix(matrix, flipHorizontally) ??
		estimateHeadPoseFromLandmarks(landmarks, flipHorizontally, frameSize) ?? {
			headYawRadians: 0,
			headPitchRadians: 0,
			headRollRadians: 0,
			yaw: 0,
			pitch: 0,
			roll: 0,
			rotationMatrix: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]),
			source: "fallback"
		}
}
