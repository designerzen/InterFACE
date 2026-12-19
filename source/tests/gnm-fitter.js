/**
 * Fits Google's GNM head (OpenXR variant) to GLR's 729 dense landmarks and
 * reads the 68 OpenXR blendshape weights straight off the fit.
 * https://github.com/google/GNM (Apache 2.0)
 *
 * gnm_openxr_head.npz stores the head as a linear model: a template, 126
 * identity shapes and 68 expression shapes, one per OpenXR blendshape, each
 * a per-vertex offset in metres at weight 1. GLR's metadata names the mesh
 * vertex under each landmark, so only those 729 rows are kept.
 *
 * Each frame, with points in GLR crop pixels:
 * 1. pose: a scaled orthographic camera from the current 3D shape
 * 2. expression: 68 weights in [0, 1] by box-constrained least squares
 * 3. identity: 126 coefficients from normal equations summed over frames,
 *    since the face's own shape does not change while expressions do
 * Points are weighted by GLR's own variance. Eyeball points follow the eye
 * joints, which this fit does not model, so they are left out; neck points
 * follow the neck joint, so they are left out too.
 *
 * Much simpler than GNM's own fitter (Adam over identity, expression, joint
 * rotations and camera, 2000 steps a frame, with collision and temporal
 * terms): no joint rotations, so no gaze, and an orthographic camera.
 */
import { unzipSync } from 'fflate'

export const EXPRESSION_COUNT = 68

export const FIT_DEFAULTS = Object.freeze({
	// GLR's spread (crop px) added to every point so one very sure point cannot dominate
	sigmaFloor: 1,
	// neck points follow a joint this fit does not turn
	neckWeight: 0,
	// ridge on the expression weights, as a share of the mean diagonal of the normal matrix
	expressionPrior: 0.002,
	// cost per unit of each weight, the same way: unused blendshapes settle at exactly 0
	expressionSparsity: 0.03,
	// pull towards last frame's weights, the same way; steadies the jitter between frames
	temporalPrior: 0.02,
	// ridge on the identity coefficients, in frames' worth of evidence: one frame cannot set the identity alone
	identityPrior: 1,
	// share of the identity evidence kept from one frame to the next
	identityMemory: 0.98,
	poseRounds: 3,
	sweeps: 40
})

/**
 * Minimal .npy reader for the little-endian float32, int32 and unicode arrays GNM ships
 */
const readNpy = bytes => {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
	const major = bytes[6]
	const headerLength = major === 1 ? view.getUint16(8, true) : view.getUint32(8, true)
	const start = major === 1 ? 10 : 12
	const header = new TextDecoder().decode(bytes.subarray(start, start + headerLength))
	const descr = header.match(/'descr':\s*'([^']+)'/)[1]
	const shape = header.match(/'shape':\s*\(([^)]*)\)/)[1].split(',').map(part => part.trim()).filter(Boolean).map(Number)
	if (/'fortran_order':\s*True/.test(header)) throw new Error('Fortran-ordered arrays are not supported')
	// copy so the data is aligned for typed arrays
	const body = bytes.slice(start + headerLength)
	if (descr === '<f4') return { shape, data: new Float32Array(body.buffer) }
	if (descr === '<i4') return { shape, data: new Int32Array(body.buffer) }
	const text = descr.match(/^<U(\d+)$/)
	if (text) {
		const width = Number(text[1])
		const codes = new Uint32Array(body.buffer)
		const strings = []
		for (let i = 0; i < codes.length; i += width) {
			strings.push(String.fromCodePoint(...Array.from(codes.subarray(i, i + width)).filter(Boolean)))
		}
		return { shape, data: strings }
	}
	throw new Error(`Unsupported .npy type ${descr}`)
}

const NEEDED = ['template_vertex_positions', 'vertex_identity_basis', 'expression_basis', 'expression_names', 'skinning_weights', 'joint_names']

/**
 * Keep the rows of the GNM OpenXR head that sit under GLR's landmarks
 * @param {Uint8Array} npzBytes gnm_openxr_head.npz
 * @param {ArrayLike<Number>} landmarkIndices mesh vertex under each landmark, from GLR's metadata
 */
export const loadLandmarkHead = (npzBytes, landmarkIndices) => {
	const files = unzipSync(npzBytes, { filter: file => NEEDED.includes(file.name.replace(/\.npy$/, '')) })
	const arrays = Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name.replace(/\.npy$/, ''), readNpy(bytes)]))
	for (const name of NEEDED) if (!arrays[name]) throw new Error(`${name} is missing from the GNM head`)

	const vertexCount = arrays.template_vertex_positions.shape[0]
	const count = landmarkIndices.length
	const gather = ({ data, shape }) => {
		const shapes = shape.length === 3 ? shape[0] : 1
		const out = new Float32Array(shapes * count * 3)
		for (let s = 0; s < shapes; s++) for (let i = 0; i < count; i++) {
			const from = (s * vertexCount + landmarkIndices[i]) * 3
			out.set(data.subarray(from, from + 3), (s * count + i) * 3)
		}
		return out
	}
	const joints = arrays.joint_names.data
	const skinning = arrays.skinning_weights.data
	const jointWeight = (name, i) => skinning[joints.indexOf(name) * vertexCount + landmarkIndices[i]] ?? 0
	const isEye = Uint8Array.from({ length: count }, (_, i) => jointWeight('left_eye', i) + jointWeight('right_eye', i) > 0.5)
	const isNeck = Uint8Array.from({ length: count }, (_, i) => jointWeight('neck', i) > 0.5)

	return {
		count,
		template: gather(arrays.template_vertex_positions),
		identity: gather(arrays.vertex_identity_basis),
		identityCount: arrays.vertex_identity_basis.shape[0],
		expression: gather(arrays.expression_basis),
		expressionCount: arrays.expression_basis.shape[0],
		names: arrays.expression_names.data,
		isEye,
		isNeck
	}
}

// Solve the symmetric positive definite system A x = b in place (Cholesky); A is n×n row-major
const solveSymmetric = (A, b, n) => {
	for (let j = 0; j < n; j++) {
		let diagonal = A[j * n + j]
		for (let k = 0; k < j; k++) diagonal -= A[j * n + k] ** 2
		if (diagonal <= 0) return false
		const root = Math.sqrt(diagonal)
		A[j * n + j] = root
		for (let i = j + 1; i < n; i++) {
			let sum = A[i * n + j]
			for (let k = 0; k < j; k++) sum -= A[i * n + k] * A[j * n + k]
			A[i * n + j] = sum / root
		}
	}
	for (let i = 0; i < n; i++) {
		let sum = b[i]
		for (let k = 0; k < i; k++) sum -= A[i * n + k] * b[k]
		b[i] = sum / A[i * n + i]
	}
	for (let i = n - 1; i >= 0; i--) {
		let sum = b[i]
		for (let k = i + 1; k < n; k++) sum -= A[k * n + i] * b[k]
		b[i] = sum / A[i * n + i]
	}
	return true
}

const invert3 = m => {
	const [a, b, c, d, e, f, g, h, i] = m
	const A = e * i - f * h, B = f * g - d * i, C = d * h - e * g
	const det = a * A + b * B + c * C
	if (Math.abs(det) < 1e-18) return null
	return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d].map(v => v / det)
}

/**
 * Scaled orthographic camera: image = scale * (rows · X) + translation
 * from a weighted affine fit, then the nearest pair of orthonormal rows
 */
export const fitPose = (shape, points, weights, count) => {
	let total = 0
	const mean3 = [0, 0, 0], mean2 = [0, 0]
	for (let i = 0; i < count; i++) {
		const w = weights[i]
		total += w
		for (let k = 0; k < 3; k++) mean3[k] += w * shape[i * 3 + k]
		mean2[0] += w * points[i * 2]
		mean2[1] += w * points[i * 2 + 1]
	}
	for (let k = 0; k < 3; k++) mean3[k] /= total
	mean2[0] /= total
	mean2[1] /= total

	const XX = new Float64Array(9), YX = new Float64Array(6)
	for (let i = 0; i < count; i++) {
		const w = weights[i]
		if (!w) continue
		const x = [shape[i * 3] - mean3[0], shape[i * 3 + 1] - mean3[1], shape[i * 3 + 2] - mean3[2]]
		const y = [points[i * 2] - mean2[0], points[i * 2 + 1] - mean2[1]]
		for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) XX[r * 3 + c] += w * x[r] * x[c]
		for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) YX[r * 3 + c] += w * y[r] * x[c]
	}
	const inverse = invert3(XX)
	if (!inverse) return null
	const m = [0, 1].map(r => [0, 1, 2].map(c => YX[r * 3] * inverse[c] + YX[r * 3 + 1] * inverse[3 + c] + YX[r * 3 + 2] * inverse[6 + c]))

	const length = v => Math.hypot(...v)
	const scale = (length(m[0]) + length(m[1])) / 2
	// symmetric orthonormalisation: split the angle error between the two rows
	const a = m[0].map(v => v / length(m[0])), b = m[1].map(v => v / length(m[1]))
	const sum = a.map((v, k) => v + b[k]), difference = a.map((v, k) => v - b[k])
	const s = sum.map(v => v / length(sum)), d = difference.map(v => v / length(difference))
	const row0 = s.map((v, k) => (v + d[k]) / Math.SQRT2)
	const row1 = s.map((v, k) => (v - d[k]) / Math.SQRT2)
	const row2 = [row0[1] * row1[2] - row0[2] * row1[1], row0[2] * row1[0] - row0[0] * row1[2], row0[0] * row1[1] - row0[1] * row1[0]]
	const translation = [0, 1].map(r => mean2[r] - scale * [row0, row1][r].reduce((acc, v, k) => acc + v * mean3[k], 0))
	return { scale, rows: [row0, row1], depth: row2, translation }
}

const project = (pose, x, y, z) => [
	pose.scale * (pose.rows[0][0] * x + pose.rows[0][1] * y + pose.rows[0][2] * z) + pose.translation[0],
	pose.scale * (pose.rows[1][0] * x + pose.rows[1][1] * y + pose.rows[1][2] * z) + pose.translation[1]
]

/**
 * @param {ReturnType<typeof loadLandmarkHead>} head
 */
export const createGnmFitter = (head, options = {}) => {
	const settings = { ...FIT_DEFAULTS, ...options }
	const { count, template, identity, identityCount, expression, expressionCount } = head
	// eyeballs turn with the eye joints, which this fit does not model
	const pointWeights = Float32Array.from({ length: count }, (_, i) => head.isEye?.[i] ? 0 : head.isNeck?.[i] ? settings.neckWeight : 1)
	const weights = new Float32Array(expressionCount)
	const coefficients = new Float64Array(identityCount)
	const identityNormal = new Float64Array(identityCount * identityCount)
	const identityRight = new Float64Array(identityCount)
	const neutral = new Float32Array(count * 3)
	const shape = new Float32Array(count * 3)
	const pointWeight = new Float64Array(count)
	const jacobian = new Float64Array(count * 2 * Math.max(expressionCount, identityCount))
	let pose = null

	const buildNeutral = () => {
		neutral.set(template)
		for (let s = 0; s < identityCount; s++) {
			const c = coefficients[s]
			if (!c) continue
			const offset = s * count * 3
			for (let i = 0; i < count * 3; i++) neutral[i] += c * identity[offset + i]
		}
	}

	const buildShape = () => {
		shape.set(neutral)
		for (let b = 0; b < expressionCount; b++) {
			const w = weights[b]
			if (!w) continue
			const offset = b * count * 3
			for (let i = 0; i < count * 3; i++) shape[i] += w * expression[offset + i]
		}
	}

	// d(image)/d(coefficient) for every point and basis shape, under the current pose
	const fillJacobian = (basis, shapes) => {
		const { scale, rows } = pose
		for (let b = 0; b < shapes; b++) {
			const offset = b * count * 3
			for (let i = 0; i < count; i++) {
				const x = basis[offset + i * 3], y = basis[offset + i * 3 + 1], z = basis[offset + i * 3 + 2]
				jacobian[(b * count + i) * 2] = scale * (rows[0][0] * x + rows[0][1] * y + rows[0][2] * z)
				jacobian[(b * count + i) * 2 + 1] = scale * (rows[1][0] * x + rows[1][1] * y + rows[1][2] * z)
			}
		}
	}

	// J^T C J and J^T C r over the points, for `shapes` columns of the Jacobian
	const normalEquations = (residual, shapes) => {
		const normal = new Float64Array(shapes * shapes)
		const right = new Float64Array(shapes)
		for (let a = 0; a < shapes; a++) {
			const ja = a * count * 2
			let g = 0
			for (let i = 0; i < count; i++) {
				const w = pointWeight[i]
				g += w * (jacobian[ja + i * 2] * residual[i * 2] + jacobian[ja + i * 2 + 1] * residual[i * 2 + 1])
			}
			right[a] = g
			for (let b = a; b < shapes; b++) {
				const jb = b * count * 2
				let h = 0
				for (let i = 0; i < count; i++) {
					h += pointWeight[i] * (jacobian[ja + i * 2] * jacobian[jb + i * 2] + jacobian[ja + i * 2 + 1] * jacobian[jb + i * 2 + 1])
				}
				normal[a * shapes + b] = normal[b * shapes + a] = h
			}
		}
		return { normal, right }
	}

	const residualFrom = (base, points) => {
		const residual = new Float64Array(count * 2)
		for (let i = 0; i < count; i++) {
			const [u, v] = project(pose, base[i * 3], base[i * 3 + 1], base[i * 3 + 2])
			residual[i * 2] = points[i * 2] - u
			residual[i * 2 + 1] = points[i * 2 + 1] - v
		}
		return residual
	}

	const meanDiagonal = (normal, n) => {
		let sum = 0
		for (let i = 0; i < n; i++) sum += normal[i * n + i]
		return sum / n || 1
	}

	// min ½wᵀHw - gᵀw + ½λ|w|² + ½μ|w - previous|², 0 ≤ w ≤ 1, by projected Gauss-Seidel
	const solveExpression = (points, previous) => {
		fillJacobian(expression, expressionCount)
		const { normal, right } = normalEquations(residualFrom(neutral, points), expressionCount)
		const scale = meanDiagonal(normal, expressionCount)
		const ridge = settings.expressionPrior * scale
		const temporal = previous ? settings.temporalPrior * scale : 0
		const sparsity = settings.expressionSparsity * scale
		for (let sweep = 0; sweep < settings.sweeps; sweep++) {
			for (let j = 0; j < expressionCount; j++) {
				let g = right[j] + temporal * (previous?.[j] ?? 0) - sparsity
				for (let k = 0; k < expressionCount; k++) if (k !== j) g -= normal[j * expressionCount + k] * weights[k]
				weights[j] = Math.min(1, Math.max(0, g / (normal[j * expressionCount + j] + ridge + temporal)))
			}
		}
	}

	// identity from the evidence of every frame so far, fading old frames
	const updateIdentity = points => {
		const expressed = new Float32Array(template)
		for (let b = 0; b < expressionCount; b++) {
			const w = weights[b]
			if (!w) continue
			const offset = b * count * 3
			for (let i = 0; i < count * 3; i++) expressed[i] += w * expression[offset + i]
		}
		fillJacobian(identity, identityCount)
		const { normal, right } = normalEquations(residualFrom(expressed, points), identityCount)
		// normalise each frame's evidence so the prior means the same at any face size
		const frameScale = 1 / meanDiagonal(normal, identityCount)
		const memory = settings.identityMemory
		for (let i = 0; i < normal.length; i++) identityNormal[i] = identityNormal[i] * memory + normal[i] * frameScale
		for (let i = 0; i < identityCount; i++) identityRight[i] = identityRight[i] * memory + right[i] * frameScale

		const A = Float64Array.from(identityNormal)
		const b = Float64Array.from(identityRight)
		for (let i = 0; i < identityCount; i++) A[i * identityCount + i] += settings.identityPrior
		if (solveSymmetric(A, b, identityCount)) coefficients.set(b)
	}

	return {
		names: head.names,
		/**
		 * @param {Float32Array} points 729 (x, y) in GLR crop pixels
		 * @param {Float32Array} sigmas GLR's spread for each point, crop pixels
		 */
		fit(points, sigmas) {
			for (let i = 0; i < count; i++) pointWeight[i] = pointWeights[i] / (sigmas[i] ** 2 + settings.sigmaFloor ** 2)
			const previous = pose ? Float32Array.from(weights) : null
			buildNeutral()
			buildShape()
			for (let round = 0; round < settings.poseRounds; round++) {
				const next = fitPose(shape, points, pointWeight, count)
				if (!next) return null
				pose = next
				solveExpression(points, previous)
				buildShape()
			}
			updateIdentity(points)
			buildNeutral()
			buildShape()

			let error = 0, total = 0
			for (let i = 0; i < count; i++) {
				if (!pointWeights[i]) continue
				const [u, v] = project(pose, shape[i * 3], shape[i * 3 + 1], shape[i * 3 + 2])
				error += Math.hypot(points[i * 2] - u, points[i * 2 + 1] - v)
				total++
			}
			return { weights: Float32Array.from(weights), pose, error: error / total }
		},
		// landmarks of the fitted head in crop pixels, for drawing
		project() {
			const out = new Float32Array(count * 2)
			for (let i = 0; i < count; i++) out.set(project(pose, shape[i * 3], shape[i * 3 + 1], shape[i * 3 + 2]), i * 2)
			return out
		},
		reset() {
			weights.fill(0)
			coefficients.fill(0)
			identityNormal.fill(0)
			identityRight.fill(0)
			pose = null
		}
	}
}
