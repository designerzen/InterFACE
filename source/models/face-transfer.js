// Send the mesh once, even though the application exposes two aliases for it.
 // Only the binary scratch space is recycled. Lost players retain their last
 // prediction during fade-out and must never see another person's points.
export const packFaces = (people, buffer) => {
	let count = 0
	for (const person of people) count += person.keypoints.length
	const stride = 4
	const size = count * stride
	const mesh = buffer?.byteLength >= size * 4 ? new Float32Array(buffer) : new Float32Array(size)
	let i = 0
	const faces = people.map(({keypoints, faceLandmarks, ...fields}) => {
		for (const point of keypoints) {
			mesh[i++] = point.x
			mesh[i++] = point.y
			mesh[i++] = point.z
			mesh[i++] = point.visibility ?? NaN
		}
		return {fields, count:keypoints.length}
	})
	return {faces, mesh}
}

export const unpackFaces = ({faces, mesh}) => {
	let offset = 0
	return faces.map(({fields, count}) => {
		const points = new Array(count)
		for (let i = 0; i < count; i++) {
			const point = {x:mesh[offset++], y:mesh[offset++], z:mesh[offset++]}
			const visibility = mesh[offset++]
			if (Number.isFinite(visibility)) point.visibility = visibility
			points[i] = point
		}
		fields.keypoints = fields.faceLandmarks = points
		return fields
	})
}
