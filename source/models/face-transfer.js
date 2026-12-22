// Canonical MediaPipe FaceLandmarker blendshape order. The bundled model scores
// the first 52; tongueOut is only reported if a newer model adds it.
export const BLENDSHAPE_NAMES = Object.freeze([
	'_neutral', 'browDownLeft', 'browDownRight', 'browInnerUp', 'browOuterUpLeft', 'browOuterUpRight',
	'cheekPuff', 'cheekSquintLeft', 'cheekSquintRight', 'eyeBlinkLeft', 'eyeBlinkRight',
	'eyeLookDownLeft', 'eyeLookDownRight', 'eyeLookInLeft', 'eyeLookInRight', 'eyeLookOutLeft',
	'eyeLookOutRight', 'eyeLookUpLeft', 'eyeLookUpRight', 'eyeSquintLeft', 'eyeSquintRight',
	'eyeWideLeft', 'eyeWideRight', 'jawForward', 'jawLeft', 'jawOpen', 'jawRight', 'mouthClose',
	'mouthDimpleLeft', 'mouthDimpleRight', 'mouthFrownLeft', 'mouthFrownRight', 'mouthFunnel',
	'mouthLeft', 'mouthLowerDownLeft', 'mouthLowerDownRight', 'mouthPressLeft', 'mouthPressRight',
	'mouthPucker', 'mouthRight', 'mouthRollLower', 'mouthRollUpper', 'mouthShrugLower',
	'mouthShrugUpper', 'mouthSmileLeft', 'mouthSmileRight', 'mouthStretchLeft', 'mouthStretchRight',
	'mouthUpperUpLeft', 'mouthUpperUpRight', 'noseSneerLeft', 'noseSneerRight', 'tongueOut'
])

const canPackBlendshapes = categories => {
	if (!Array.isArray(categories) || categories.length > BLENDSHAPE_NAMES.length) return false
	for (let i = 0; i < categories.length; i++) {
		const item = categories[i]
		if (!item || item.index !== i || item.categoryName !== BLENDSHAPE_NAMES[i] || item.displayName) return false
	}
	return true
}

// Send the mesh and standard blendshape scores in one transferable Float32Array,
// avoiding structured cloning of ~530 objects per face per frame.
// Only the binary scratch space is recycled. Lost players retain their last
// prediction during fade-out and must never see another person's points.
export const packFaces = (people, buffer) => {
	const stride = 4
	let size = 0
	const packedFlags = new Array(people.length)
	for (let p = 0; p < people.length; p++) {
		const person = people[p]
		size += person.keypoints.length * stride
		const packable = canPackBlendshapes(person.faceBlendshapes?.categories)
		packedFlags[p] = packable
		if (packable) size += person.faceBlendshapes.categories.length
	}
	const mesh = buffer?.byteLength >= size * 4 ? new Float32Array(buffer) : new Float32Array(size)
	let i = 0
	const faces = people.map((person, p) => {
		const {keypoints, faceLandmarks, faceBlendshapes, ...fields} = person
		for (let k = 0; k < keypoints.length; k++) {
			const point = keypoints[k]
			mesh[i++] = point.x
			mesh[i++] = point.y
			mesh[i++] = point.z
			mesh[i++] = point.visibility ?? NaN
		}
		if (packedFlags[p]) {
			const categories = faceBlendshapes.categories
			for (let b = 0; b < categories.length; b++) mesh[i++] = categories[b].score
			return {
				fields,
				count: keypoints.length,
				blendshapes: {
					count: categories.length,
					headIndex: faceBlendshapes.headIndex ?? -1,
					headName: faceBlendshapes.headName ?? ''
				}
			}
		}
		if (faceBlendshapes !== undefined) fields.faceBlendshapes = faceBlendshapes
		return {fields, count: keypoints.length}
	})
	return {faces, mesh}
}

export const unpackFaces = ({faces, mesh}) => {
	let offset = 0
	return faces.map(({fields, count, blendshapes}) => {
		const points = new Array(count)
		for (let i = 0; i < count; i++) {
			const x = mesh[offset++]
			const y = mesh[offset++]
			const z = mesh[offset++]
			const visibility = mesh[offset++]
			points[i] = Number.isFinite(visibility) ? {x, y, z, visibility} : {x, y, z}
		}
		fields.keypoints = fields.faceLandmarks = points
		if (blendshapes) {
			const categories = new Array(blendshapes.count)
			for (let i = 0; i < blendshapes.count; i++) {
				categories[i] = {index: i, score: mesh[offset++], categoryName: BLENDSHAPE_NAMES[i], displayName: ''}
			}
			fields.faceBlendshapes = {categories, headIndex: blendshapes.headIndex, headName: blendshapes.headName}
		}
		return fields
	})
}
