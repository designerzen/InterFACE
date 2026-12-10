const EMPTY_LANDMARKS = Object.freeze([])

export const isFiniteLandmark = point => Boolean(point &&
	Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z ?? 0))

export const getPredictionLandmarks = prediction => {
	if (!prediction)
	{
		return EMPTY_LANDMARKS
	}

	const faceLandmarks = prediction.faceLandmarks
	if (Array.isArray(faceLandmarks) && faceLandmarks.length) return faceLandmarks
	const keypoints = prediction.keypoints
	if (Array.isArray(keypoints) && keypoints.length) return keypoints
	const landmarks = prediction.landmarks
	if (Array.isArray(landmarks) && landmarks.length) return landmarks
	const allKeypoints = prediction.allKeypoints
	return Array.isArray(allKeypoints) && allKeypoints.length ? allKeypoints : EMPTY_LANDMARKS
}

export const getDisplayColourAlpha = (colours = {}, options = {}) => {
	const alpha = (typeof options.alpha === 'number' ? options.alpha : undefined) ?? colours.a ?? options.opacity ?? 1
	return Number.isFinite(alpha) ? Math.max(0, Math.min(1, alpha)) : 1
}

export const getHolographicDisplayOpacity = person => {
	const percentageDead = Number.isFinite(person?.percentageDead) ? person.percentageDead : 0
	return Math.max(0, Math.min(1, 1 - percentageDead))
}
