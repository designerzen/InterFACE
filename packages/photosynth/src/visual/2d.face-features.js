import { EYEBROW_STYLES, getEyebrowStyle } from './eyebrow-styles.js'
import { pickOptions } from '../utils/utils.js'
import { LEFT_EYE_PATH, LEFT_IRIS_PATH, MEDIAPIPE_FACE_MESH_KEYPOINTS_BY_CONTOUR, RIGHT_EYE_PATH, RIGHT_IRIS_PATH } from '../models/face-landmark-constants.js'
import { drawEyebrows } from './2d.eyebrows.js'
import { drawEyes } from './2d.eyes.js'
import { drawLipOverlay, getLipStyle } from './lip-styles.js'

// Which of these features are on, and the style keys that decide it
const ENABLED_OPTION_KEYS = [
	'drawEyes', 'drawMouth', 'lipStyle', 'drawEyebrows', 'eyebrowStyle',
	...EYEBROW_STYLES.map(style => style.effect).filter(Boolean)
]
// Everything drawFaceFeatures and the helpers it calls read from the merged options
const FEATURE_OPTION_KEYS = [
	...ENABLED_OPTION_KEYS,
	'photoSensitive', 'eyeDesign', 'leftEyeIris', 'rightEyeIris', 'irisRadius', 'pupil', 'pupilRadius',
	'scleraRadius', 'eyeRatio', 'lineWidth', 'leftEyebrow', 'rightEyebrow'
]

export const hasEnabledFaceFeatures = (displayOptions = {}, personOptions = {}) => {
	const merged = pickOptions(ENABLED_OPTION_KEYS, displayOptions, personOptions)
	return Boolean(merged.drawEyes) || getLipStyle(merged) !== 'disabled' || getEyebrowStyle(merged) !== 'disabled'
}

const isNormalised = point => Math.abs(point?.x) <= 1.5 && Math.abs(point?.y) <= 1.5

const toCanvasPoints = (points, canvas) => {
	if (!Array.isArray(points) || points.length === 0)
	{
		return []
	}
	const normalized = points.every(isNormalised)
	const scaleX = normalized ? canvas.width : 1
	const scaleY = normalized ? canvas.height : 1
	// the eye and eyebrow renderers only read x and y
	return points.map(point => ({ x: point.x * scaleX, y: point.y * scaleY }))
}

// Pupils keep their other properties, such as a model supplied diameter
const toCanvasPupil = (pupil, canvas) => {
	if (!pupil)
	{
		return undefined
	}
	const normalized = isNormalised(pupil)
	return {
		...pupil,
		x: pupil.x * (normalized ? canvas.width : 1),
		y: pupil.y * (normalized ? canvas.height : 1)
	}
}

const pointsFromLandmarks = (landmarks, indices) =>
	Array.isArray(landmarks) ? indices.map(index => landmarks[index]).filter(Boolean) : []

const getEyePoints = (annotations, landmarks, canvas) => ({
	leftEye: toCanvasPoints(annotations.leftEye ?? annotations.leftEyeSocket ?? pointsFromLandmarks(landmarks, LEFT_EYE_PATH), canvas),
	rightEye: toCanvasPoints(annotations.rightEye ?? annotations.rightEyeSocket ?? pointsFromLandmarks(landmarks, RIGHT_EYE_PATH), canvas),
	leftPupil: toCanvasPupil(annotations.leftPupil ?? annotations.leftIris?.[0] ?? landmarks[LEFT_IRIS_PATH[0]], canvas),
	rightPupil: toCanvasPupil(annotations.rightPupil ?? annotations.rightIris?.[0] ?? landmarks[RIGHT_IRIS_PATH[0]], canvas)
})

const getPupil = (pupil, eye) => {
	if (!pupil)
	{
		return null
	}
	const width = eye.length > 1 ? Math.hypot(eye[0].x - eye[eye.length - 1].x, eye[0].y - eye[eye.length - 1].y) : 12
	return { ...pupil, diameter:pupil.diameter ?? Math.max(8, width * 0.65) }
}

/** Draw the optional facial features for predictions from either face model. */
export const drawFaceFeatures = (canvasContext, person, colours = {}, displayOptions = {}, beatJustPlayed = false) => {
	const prediction = person?.visualData ?? person?.data
	if (!canvasContext || !prediction)
	{
		return false
	}
	const options = pickOptions(FEATURE_OPTION_KEYS, displayOptions, person.options)
	const drawLips = getLipStyle(options) !== 'disabled'
	const drawEyesEnabled = Boolean(options.drawEyes)
	const eyebrowStyle = getEyebrowStyle(options)
	const drawEyebrowsEnabled = eyebrowStyle !== 'disabled'
	if (!drawLips && !drawEyesEnabled && !drawEyebrowsEnabled)
	{
		return false
	}

	if (drawLips)
	{
		drawLipOverlay(canvasContext, person, options, colours, beatJustPlayed)
	}
	if (!drawEyesEnabled && !drawEyebrowsEnabled)
	{
		return true
	}

	const annotations = prediction.annotations ?? {}
	const landmarks = prediction.faceLandmarks ?? prediction.keypoints ?? []
	const canvas = canvasContext.canvas

	if (drawEyesEnabled)
	{
		const features = getEyePoints(annotations, landmarks, canvas)
		const eyeOptions = {
			eyeDesign:options.eyeDesign,
			iris:person.hsl ?? options.leftEyeIris ?? 'rgba(100,255,100,0.8)',
			irisRadius:options.irisRadius ?? 0.8,
			pupil:options.pupil ?? 'rgba(0,0,0,0.8)',
			pupilRadius:options.pupilRadius ?? 0.3,
			sclera:'white',
			scleraRadius:options.scleraRadius ?? 1,
			ratio:options.eyeRatio ?? 0.8,
			scaleX:1,
			scaleY:1
		}
		drawEyes(canvasContext, {
			leftEye:features.leftEye,
			leftPupil:getPupil(features.leftPupil, features.leftEye),
			rightEye:features.rightEye,
			rightPupil:getPupil(features.rightPupil, features.rightEye),
			expression:prediction,
			leftOpen:person.isLeftEyeOpen,
			rightOpen:person.isRightEyeOpen,
			eyeDirection:prediction.eyeDirection ?? 0
		}, { ...eyeOptions, rightIris:person.hsl ?? options.rightEyeIris ?? eyeOptions.iris })
	}

	if (drawEyebrowsEnabled)
	{
		const leftEyebrow = toCanvasPoints(annotations.leftEyebrow ?? annotations.leftEyebrowLower ?? pointsFromLandmarks(landmarks, MEDIAPIPE_FACE_MESH_KEYPOINTS_BY_CONTOUR.leftEyebrow), canvas)
		const rightEyebrow = toCanvasPoints(annotations.rightEyebrow ?? annotations.rightEyebrowLower ?? pointsFromLandmarks(landmarks, MEDIAPIPE_FACE_MESH_KEYPOINTS_BY_CONTOUR.rightEyebrow), canvas)
		const eyebrowOptions = { ...options, eyebrowStyle, eyebrowAmount:prediction.eyebrowsRaisedBy, color:person.hsl ?? 'rgba(0,0,0,0.8)' }
		drawEyebrows(canvasContext, leftEyebrow, true, eyebrowOptions)
		drawEyebrows(canvasContext, rightEyebrow, false, eyebrowOptions)
	}
	return true
}
