import { NOTE_FEEDBACK_MAX_OPACITY } from '../settings/palette.js'

const EMPTY_LANDMARKS = Object.freeze([])

// Face dots stay readable over any camera image; hovering or selecting a
// player only brightens them from here up to fully opaque
export const LANDMARK_MIN_OPACITY = 0.6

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

/**
 * Opacity for a player's face dots. colours.a is the faint note feedback
 * opacity (0.05 at rest), far too dim for the dots themselves, so it only adds
 * emphasis on top of a readable floor. The dots fade out as the face is lost,
 * and an explicit numeric options.alpha still wins.
 */
export const getLandmarkOpacity = (person, colours = {}, options = {}) => {
	if (typeof options.alpha === 'number') return getDisplayColourAlpha(colours, options)
	if (!Number.isFinite(colours.a)) return getDisplayColourAlpha(colours, options) * getHolographicDisplayOpacity(person)
	const emphasis = Math.max(0, Math.min(1, colours.a / NOTE_FEEDBACK_MAX_OPACITY))
	return getHolographicDisplayOpacity(person) * (LANDMARK_MIN_OPACITY + (1 - LANDMARK_MIN_OPACITY) * emphasis)
}
