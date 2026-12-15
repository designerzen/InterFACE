import { clamp, rangeRounded } from "../maths/maths.js"
import {
	normaliseHeadPitchForRange,
	normaliseHeadRollForRange,
	normaliseHeadYawForRange,
	resolveHeadNoteRangeDegrees,
	resolveHeadVerticalRangeDegrees
} from "./head-note-range.js"
import {
	createHeadStrumState,
	evaluateHeadStrum,
	resetHeadStrumState
} from "./head-strum.js"

const EYE_GAZE_GAIN = 1.4

/**
 * Read a normalised face control axis in [-1, 1] from a tracking prediction.
 */
export const readFaceControllerValue = (prediction = {}, controller = "roll", options = {}) => {
	switch (controller)
	{
		case "roll":
			return normaliseHeadRollForRange(
				prediction,
				resolveHeadNoteRangeDegrees(options.headNoteRangeDegrees, options.headNoteRangeOverride)
			)
		case "pitch":
			return normaliseHeadPitchForRange(
				prediction,
				resolveHeadVerticalRangeDegrees(options.headVerticalRangeDegrees, options.headVerticalRangeOverride),
				options.headVerticalOffsetDegrees
			)
		case "yaw":
			return normaliseHeadYawForRange(
				prediction,
				resolveHeadNoteRangeDegrees(options.headNoteRangeDegrees, options.headNoteRangeOverride)
			)
		case "eyesHorizontal":
		case "eyeDirection":
			return clamp((Number(prediction?.eyesHorizontal ?? prediction?.eyeDirection) || 0) * EYE_GAZE_GAIN, -1, 1)
		case "eyesVertical":
		case "eyeVertical":
			// eyeLookDown is positive in face-landmarks-calculations; invert so looking up raises octave/note.
			return clamp(-(Number(prediction?.eyesVertical ?? prediction?.eyeVertical) || 0) * EYE_GAZE_GAIN, -1, 1)
		case "eyebrows":
			return clamp(Number(prediction?.eyebrows) || 0, -1, 1)
		case "eyebrowsRaisedBy":
			return clamp((Number(prediction?.eyebrowsRaisedBy) || 0) * 2 - 1, -1, 1)
		case "none":
			return 0
		default:
			return Number.isFinite(Number(prediction?.[controller])) ? clamp(Number(prediction[controller]), -1, 1) : 0
	}
}

/**
 * Read the gate / expression level in [0, 1] for a gate-driven face input mode.
 */
export const readFaceGateSignal = (prediction = {}, gateController = "mouth") => {
	switch (gateController)
	{
		case "none":
			return 0
		case "eyebrows":
		case "eyebrowsRaisedBy":
			return clamp(Number(prediction?.eyebrowsRaisedBy ?? Math.max(0, Number(prediction?.eyebrows) || 0)) || 0, 0, 1)
		case "mouth":
		default:
			return clamp(Math.max(Number(prediction?.mouthRatio) || 0, Number(prediction?.happiness) || 0), 0, 1)
	}
}

/**
 * Default head/face control input mechanism.
 * Maps configured face controllers to note position, octave, sharp flag and pitch bend.
 * @param {Object} prediction
 * @param {Object} options
 * @returns
 */
export const convertHeadOrientationIntoNoteData = (prediction, options = {}) => {
	const octaveNumber = readFaceControllerValue(prediction, options.octaveController ?? "pitch", options)
	const noteNumber = readFaceControllerValue(prediction, options.noteController ?? "roll", options)
	const newOctave = rangeRounded(octaveNumber, -1, 1, options.octaveLow ?? 2, options.octaveHigh ?? 6)
	const isSharp = Boolean(prediction?.[options.sharpController ?? "isFacingRight"])
	const afterTouch = 0
	const eyebrowExtents = Number.isFinite(Number(prediction?.eyebrowExtents)) ? Number(prediction.eyebrowExtents) : 1
	const pitchBend = 0.5 + eyebrowExtents / 2

	return {
		octaveNumber,
		noteNumber,
		newOctave,
		afterTouch,
		pitchBend,
		isSharp
	}
}

export const PERSON_INPUT_MODE_HEAD_UP_DOWN_OCTAVE = 0
export const PERSON_INPUT_MODE_HEAD_LEFT_RIGHT_OCTAVE = 1
export const PERSON_INPUT_MODE_HEAD_STRUM = 2
export const PERSON_INPUT_MODE_EYE_GAZE_NOTES = 3
export const PERSON_INPUT_MODE_EYE_GAZE_FULL = 4
export const PERSON_INPUT_MODE_HEAD_PAN_NOTES = 5
export const PERSON_INPUT_MODE_EYEBROW_OCTAVE = 6
export const PERSON_INPUT_MODE_EYEBROW_GATE = 7

const createGateInputMode = ({
	id,
	name,
	label,
	description,
	noteController,
	octaveController,
	gateController = "mouth",
	sharpController = "isFacingRight"
}) => Object.freeze({
	id,
	name,
	label,
	description,
	kind: "gate",
	tracking: Object.freeze(["face"]),
	usesMouthGate: gateController === "mouth",
	hud: Object.freeze({
		noteArc: true,
		sideRail: "octaves"
	}),
	controlMode: convertHeadOrientationIntoNoteData,
	createState: () => ({}),
	resetState: state => state ?? {},
	options: Object.freeze({
		noteController,
		octaveController,
		gateController,
		pitchbendController: "leftSmirk",
		aftertouchController: "rightSmirk",
		sharpController
	})
})

export const PERSON_INPUT_MODE_DATA = Object.freeze([
	createGateInputMode({
		id: "head-roll-pitch",
		name: "UD",
		label: "Head tilt notes · nod octave",
		description: "Head up/down controls octave",
		noteController: "roll",
		octaveController: "pitch",
		gateController: "mouth"
	}),
	createGateInputMode({
		id: "head-pitch-roll",
		name: "LR",
		label: "Head nod notes · tilt octave",
		description: "Head left/right controls octave",
		noteController: "pitch",
		octaveController: "roll",
		gateController: "mouth"
	}),
	Object.freeze({
		id: "head-strum",
		name: "STRUM",
		label: "Head nod strum",
		description: "Head up/down strums strings; expressions set mood",
		kind: "strum",
		tracking: Object.freeze(["face"]),
		usesMouthGate: false,
		hud: Object.freeze({
			noteArc: false,
			sideRail: "strings"
		}),
		controlMode: convertHeadOrientationIntoNoteData,
		createState: createHeadStrumState,
		resetState: resetHeadStrumState,
		evaluate: evaluateHeadStrum,
		options: Object.freeze({
			noteController: "roll",
			octaveController: "pitch",
			gateController: "none",
			pitchbendController: "leftSmirk",
			aftertouchController: "rightSmirk",
			sharpController: "isFacingRight"
		})
	}),
	createGateInputMode({
		id: "eye-gaze-notes",
		name: "EYE",
		label: "Eye gaze notes · nod octave",
		description: "Eyes left/right choose notes; nod chooses octave",
		noteController: "eyesHorizontal",
		octaveController: "pitch",
		gateController: "mouth"
	}),
	createGateInputMode({
		id: "eye-gaze-full",
		name: "GAZE",
		label: "Eyes notes & octave",
		description: "Eyes left/right choose notes; eyes up/down choose octave",
		noteController: "eyesHorizontal",
		octaveController: "eyesVertical",
		gateController: "mouth"
	}),
	createGateInputMode({
		id: "head-pan-notes",
		name: "PAN",
		label: "Head turn notes · nod octave",
		description: "Head turn left/right chooses notes; nod chooses octave",
		noteController: "yaw",
		octaveController: "pitch",
		gateController: "mouth"
	}),
	createGateInputMode({
		id: "eyebrow-octave",
		name: "BROW",
		label: "Head tilt notes · eyebrow octave",
		description: "Head tilt chooses notes; eyebrows shift octave",
		noteController: "roll",
		octaveController: "eyebrows",
		gateController: "mouth"
	}),
	createGateInputMode({
		id: "eyebrow-gate",
		name: "BROW+",
		label: "Raise eyebrows to play · head notes",
		description: "Raise eyebrows to play; head tilt and nod choose notes",
		noteController: "roll",
		octaveController: "pitch",
		gateController: "eyebrows"
	})
])

const INPUT_MODE_INDEX_BY_ID = new Map(
	PERSON_INPUT_MODE_DATA.map((mode, index) => [mode.id, index])
)

export const PERSON_INPUT_MODE_OPTIONS = Object.freeze(
	PERSON_INPUT_MODE_DATA.map((mode, index) => Object.freeze([index, mode.label]))
)

export const normalisePersonInputMode = (inputMode = 0) => {
	if (typeof inputMode === "string")
	{
		const trimmed = inputMode.trim()
		if (INPUT_MODE_INDEX_BY_ID.has(trimmed))
		{
			return INPUT_MODE_INDEX_BY_ID.get(trimmed)
		}
	}
	const parsedMode = Number.parseInt(inputMode, 10)
	const safeMode = Number.isFinite(parsedMode) ? parsedMode : 0
	return ((safeMode % PERSON_INPUT_MODE_DATA.length) + PERSON_INPUT_MODE_DATA.length) % PERSON_INPUT_MODE_DATA.length
}

export const getPersonInputModeData = (inputMode = 0) =>
	PERSON_INPUT_MODE_DATA[normalisePersonInputMode(inputMode)]

export const isStrumInputMode = inputModeOrData => {
	if (inputModeOrData && typeof inputModeOrData === "object")
	{
		return inputModeOrData.kind === "strum" || inputModeOrData.id === "head-strum"
	}
	return getPersonInputModeData(inputModeOrData)?.kind === "strum"
}

const HEAD_ROLL_TO_SCALE_AND_PITCH_TO_OCTAVE_AND_YAW_TO_PITCH = {
	noteController: "pitch",
	octaveController: "pitch",
	gateController: "mouth",
	pitchbendController: "eyebrowsRaisedBy",
	aftertouchController: "rightSmirk",
	sharpController: "isFacingRight"
}

export const convertHeadRollToScaleAndPitchToOctaveAndYawToPitch = (prediction) => {
	return convertHeadOrientationIntoNoteData(prediction, HEAD_ROLL_TO_SCALE_AND_PITCH_TO_OCTAVE_AND_YAW_TO_PITCH)
}

const HEAD_ROLL_TO_OCTAVE_AND_PITCH_TO_SCALE_AND_YAW_TO_PITCH = {
	noteController: "yaw",
	octaveController: "roll",
	gateController: "mouth",
	pitchbendController: "eyebrowsRaisedBy",
	aftertouchController: "leftSmirk",
	sharpController: "isFacingRight"
}

export const convertHeadRollToOctaveAndPitchToScaleAndYawToPitch = (prediction) => {
	return convertHeadOrientationIntoNoteData(prediction, HEAD_ROLL_TO_OCTAVE_AND_PITCH_TO_SCALE_AND_YAW_TO_PITCH)
}
