/** Increase point density without loading a 3D engine or avatar assets. */
// Settings can arrive as strings; an infinite count would never finish
const isSubdividable = (keypoints, subdivisions) =>
	Boolean(keypoints) && !(subdivisions <= 0) && Number(subdivisions) !== Infinity

const subdivideInto = (keypoints, subdivisions, levels) => {
	if (!isSubdividable(keypoints, subdivisions)) return keypoints
	let current = keypoints
	for (let sub = 0; sub < subdivisions; sub++) {
		const length = Math.max(0, current.length * 2 - 1)
		const subdivided = levels[sub] ?? (levels[sub] = [])
		subdivided.length = length
		for (let i = 0; i < current.length; i++) {
			const point = current[i]
			const index = i * 2
			subdivided[index] = point
			if (i < current.length - 1) {
				const next = current[i + 1]
				const interpolated = subdivided[index + 1] ?? (subdivided[index + 1] = {})
				interpolated.x = (point.x + next.x) * .5
				interpolated.y = (point.y + next.y) * .5
				if (point.z !== undefined && next.z !== undefined) interpolated.z = (point.z + next.z) * .5
				else if (interpolated.z !== undefined) delete interpolated.z
			}
		}
		current = subdivided
	}
	return current
}

export const subdivideKeypoints = (keypoints, subdivisions = 0) => subdivideInto(keypoints, subdivisions, [])

// For synchronous renderers: the returned points are borrowed until the next call.
// Keep one instance per face/buffer so concurrent faces cannot overwrite each other.
export const createKeypointSubdivider = () => {
	const levels = []
	return (keypoints, subdivisions = 0) => subdivideInto(keypoints, subdivisions, levels)
}
