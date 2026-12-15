import { easeOutExpo, easeOutSine } from '../maths/easing.js';
import { clamp, hypoteneuse2D } from '../maths/maths.js';


import { MOUTH_SHAPE_CLOSED, MOUTH_SHAPE_O, MOUTH_SHAPE_E, MOUTH_SHAPE_I, MOUTH_SHAPE_U } from './face-model-constants.js';
import { createBlendshapeScoreReader, inferExpressionParameters } from './blendshapes.js'
import { solveHeadPose } from './head-pose.js'

/*
const drawingUtils = new DrawingUtils(canvasCtx);

// TODO: Check out 
FaceLandmarker.FACE_LANDMARKS_TESSELATION
drawingUtils.drawConnectors(
	landmarks,
	FaceLandmarker.FACE_LANDMARKS_TESSELATION,
	{ color: "#C0C0C070", lineWidth: 1 }
  );
*/


// FACE_LANDMARKS_LIPS: Connection[];
// /** Landmark connections to draw the connection between a face's left eye. */
//  FACE_LANDMARKS_LEFT_EYE: Connection[];
// /**
//  * Landmark connections to draw the connection between a face's left eyebrow.
//  */
// FACE_LANDMARKS_LEFT_EYEBROW: Connection[];
// /** Landmark connections to draw the connection between a face's left iris. */
// FACE_LANDMARKS_LEFT_IRIS: Connection[];
// /** Landmark connections to draw the connection between a face's right eye. */
// FACE_LANDMARKS_RIGHT_EYE: Connection[];
// /**
//  * Landmark connections to draw the connection between a face's right
//  * eyebrow.
//  */
// FACE_LANDMARKS_RIGHT_EYEBROW: Connection[];
// /**
//  * Landmark connections to draw the connection between a face's right iris.
//  */
// FACE_LANDMARKS_RIGHT_IRIS: Connection[];
// /** Landmark connections to draw the face's oval. */
// FACE_LANDMARKS_FACE_OVAL: Connection[];
// /** Landmark connections to draw the face's contour. */
// FACE_LANDMARKS_CONTOURS: Connection[];
// /** Landmark connections to draw the face's tesselation. */
// FACE_LANDMARKS_TESSELATION: Connection[];


// ** === ^ == Math.pow in ECMA22
const {PI, abs, sqrt, atan2, tan} = Math

const MIN_MOUTH_VALUE = 0.0105
const MOUTH_GEOMETRY_CLOSED_RATIO = 0.035
const MOUTH_GEOMETRY_OPEN_RATIO = 0.18
const EYEBROW_DEVIATION_THRESHOLD = 0.7
const EYEBROW_DEVIATION_FACTOR = 1 / (1 - EYEBROW_DEVIATION_THRESHOLD)

/**
 * TODO: Implement a cache of eyes so that we can learn on the go
 * @param {Object} prediction - ML vision-kit model
 * @param {Number} time - time elapsed
 * @param {Boolean} flipHorizontally - are we flipping the data?
 * @returns {Object} enhanced prediction with extra info and data
 */
export const enhanceFaceLandmarksModelPrediction = ( faceLandmarks, faceBlendshapes, facialTransformationMatrixes, time, flipHorizontally = true, frameSize = null) => {

	// Blendshapes infor courtesy of 
	// https://developer.apple.com/documentation/arkit/arfaceanchor/blendshapelocation/
	const keypoints = faceLandmarks
	const landmarks = faceBlendshapes.categories
	// Category order is an implementation detail of the MediaPipe model. Read by
	// name first so model updates cannot silently wire one facial action to
	// another, while retaining the legacy index as a compatibility fallback.
	const blendshape = createBlendshapeScoreReader(landmarks)
	const expressionParameters = inferExpressionParameters(blendshape)

	// Solve 3D head pose BEFORE mirroring landmarks in place so both MediaPipe's
	// facialTransformationMatrixes and the 3D rigid skull fallback share one camera frame.
	const headPose = solveHeadPose({
		landmarks: keypoints,
		matrix: facialTransformationMatrixes,
		flipHorizontally,
		frameSize
	})
	const aspect = (Number(frameSize?.width) > 0 && Number(frameSize?.height) > 0) ?
		Number(frameSize.height) / Number(frameSize.width) :
		1

	if(	flipHorizontally )
	{
		faceLandmarks.forEach( faceLandmark => {
			faceLandmark.x = 1 - faceLandmark.x	
		})
		
	}else{

	}
	
	const prediction = {
		flipped:flipHorizontally,
		keypoints,
		faceBlendshapes,
		faceLandmarks,
		facialTransformationMatrixes
	}

	// first create an output that contains everything then overwrite it
	// you can remove this for speed reasons if you are providing a full options config
	// options = { ...DEFAULT_OPTIONS, ...options }
	
	// This is a virtual line from the top of the head to the bottom...
	// we can use this and the eyes to determine face roll, pitch, yaw
	// we can use the bounding box or actual face mesh coords
	let topOfHead = 0
	let bottomOfHead = Number.POSITIVE_INFINITY

	let referenceTopOfHead
	let referenceBottomOfHead 

	let pointApexOfHead = keypoints[152]
	let pointBottomOfChin  = keypoints[10]

	// FIXME:
	let pointLeftOfFace  = keypoints[234]
	// let pointRightOfFace  = keypoints[454]
	// let pointRightOfFace  = keypoints[356]
	let pointRightOfFace  = keypoints[447]

	// Head ------------------------------------------------------
	
	// 1, 4, 5, 195, 197 are all nose based
	const pointNoseTip = keypoints[4]
	const pointForehead = keypoints[9]
	const pointFeltrum = keypoints[0]

	// const pointTopOfHead = keypoints[109]
	// const pointBottomOfHead = keypoints[400]
	// const centerOfHead = keypoints[168]
	// const forehead = keypoints[10]
	
	// Calculate some sizes : size of head from chin to top (aspect-corrected when frameSize provided)
	const headHeight = Math.hypot(
		pointApexOfHead.x - pointBottomOfChin.x,
		(pointApexOfHead.y - pointBottomOfChin.y) * aspect
	)
	prediction.headHeight = headHeight
	//console.error("head", {topOfHead: pointTopOfHead, bottomOfHead: pointBottomOfHead}, headHeight )
	
	// Eyes ------------------------------------------------------
	
	// Which way are we facing?
	// const eyeDirection = widthLeftEye / widthRightEye

	// eye blink!
	const leftBlink = blendshape('eyeBlinkLeft', 9)
	const rightBlink = blendshape('eyeBlinkRight', 10)

	// eye blink!
	const leftSquint = blendshape('eyeSquintLeft', 19)
	const rightSquint = blendshape('eyeSquintRight', 20)
	const leftEyeWide = blendshape('eyeWideLeft', 21)
	const rightEyeWide = blendshape('eyeWideRight', 22)

	// eye directions!
	const leftEyeLookDown = blendshape('eyeLookDownLeft', 11)
	const rightEyeLookDown = blendshape('eyeLookDownRight', 12)

	const leftEyeLookIn = blendshape('eyeLookInLeft', 13)
	const rightEyeLookIn = blendshape('eyeLookInRight', 14)

	const leftEyeLookOut = blendshape('eyeLookOutLeft', 15)
	const rightEyeLookOut = blendshape('eyeLookOutRight', 16)

	const leftEyeLookUp = blendshape('eyeLookUpLeft', 17)
	const rightEyeLookUp = blendshape('eyeLookUpRight', 18)

	const pointLeftEyeSocketOuter = keypoints[362]
	const pointLeftEyeCaruncle = keypoints[263]

	const pointRightEyeSocketOuter = keypoints[133]
	const pointRightEyeCaruncle = keypoints[33]
	
	const leftEyeSocketWidth = hypoteneuse2D( pointLeftEyeSocketOuter, pointLeftEyeCaruncle)
	const rightEyeSocketWidth = hypoteneuse2D( pointRightEyeSocketOuter, pointRightEyeCaruncle )

	// Gaze direction in [-1, 1] aligned to screen coordinates:
	// - eyesHorizontal: -1 = screen left, 0 = straight ahead, +1 = screen right
	// - eyesVertical:   -1 = looking up,  0 = straight ahead, +1 = looking down
	const gazeMirrorSign = flipHorizontally ? 1 : -1
	prediction.rightEyeDirection = clamp(gazeMirrorSign * (rightEyeLookOut - rightEyeLookIn), -1, 1)
	prediction.leftEyeDirection = clamp(gazeMirrorSign * (leftEyeLookIn - leftEyeLookOut), -1, 1)

	prediction.leftEyeVertical = clamp(leftEyeLookDown - leftEyeLookUp, -1, 1)
	prediction.rightEyeVertical = clamp(rightEyeLookDown - rightEyeLookUp, -1, 1)

	// -1 -> +1
	prediction.eyesHorizontal = 0.5 * ( prediction.rightEyeDirection + prediction.leftEyeDirection )
	prediction.eyeDirection = prediction.eyesHorizontal
	
	// 0 -> 1  
	prediction.gazeHorizontal = ( 0.5 * prediction.eyeDirection ) + 0.5
	
	// -1 -> +1:
	prediction.eyesVertical =  0.5 * ( prediction.leftEyeVertical + prediction.rightEyeVertical )
	prediction.eyeVertical = prediction.eyesVertical
	
	// 0 -> 1  
	prediction.gazeVertical =  ( 0.5 * prediction.eyesVertical ) + 0.5
	
	prediction.isLookingRight = prediction.eyeDirection > 0
	prediction.lookingRight = prediction.isLookingRight
	
	// before an eye blink is the squint!
	prediction.eyeSquintLeft = leftSquint
	prediction.eyeSquintRight = rightSquint
	prediction.eyeWideLeft = leftEyeWide
	prediction.eyeWideRight = rightEyeWide

	//	
	prediction.leftEyeClosedBy = leftBlink
	prediction.rightEyeClosedBy = rightBlink 

	// how much is considered open????
	prediction.leftEyeClosed = leftBlink > 0.6
	prediction.rightEyeClosed = rightBlink > 0.6

	// both together
	prediction.eyesClosed = prediction.leftEyeClosed && prediction.rightEyeClosed

	// console.error("eyes", {pointBetweenTheEyes,distanceBetweenIrises,leftEyeSocketHeight,rightEyeSocketHeight, l:annotations.leftEye, r:annotations.rightEye, leftEyeSocketWidth, rightEyeSocketWidth }, eyes )

	
	// - EYEBROWS ---------------------------------------------------
	
	const browInnerUp = blendshape('browInnerUp', 3)

	const browDownRight = blendshape('browDownRight', 2)
	const browOuterUpRight = blendshape('browOuterUpRight', 5)

	const browDownLeft = blendshape('browDownLeft', 1)
	const browOuterUpLeft = blendshape('browOuterUpLeft', 4)
	
	const browDown = Math.max(browDownRight, browDownLeft)
	// as brows are a bit fiddly we use a power law to make them more linear
	const browPwer = 2
	const browUp = Math.max( browInnerUp, browOuterUpRight, browOuterUpLeft ) 
	// const browUp = Math.pow( browPwer, Math.max( browOuterUpRight, browOuterUpLeft) ) - 1

	// -1 -> +1
	prediction.leftEyebrowRaisedBy = browOuterUpLeft - browDownLeft
	prediction.rightEyebrowRaisedBy = browOuterUpRight - browDownRight
	// -1 -> +1
	prediction.eyebrows = browDown > 0.01 ? -browDown : browUp
	// UP
	prediction.eyebrowsInnerRaisedBy = browInnerUp
	prediction.eyebrowsRaisedBy = browUp
	// DOWN
	prediction.eyebrowsLoweredBy = browDown
	// normalised and extended
	prediction.eyebrowExtents = browUp > EYEBROW_DEVIATION_THRESHOLD ? 
	EYEBROW_DEVIATION_FACTOR * (browUp - EYEBROW_DEVIATION_THRESHOLD) + 1  :
		browDown > EYEBROW_DEVIATION_THRESHOLD ? 
		1 - (EYEBROW_DEVIATION_FACTOR * (browDown - EYEBROW_DEVIATION_THRESHOLD)) :
				1

	// console.log("EYEBROWS", prediction.eyebrowExtents, {browUp, browDown} )
	// - MOUTH ------------------------------------------------------
	

	// mouth roll (can be used instead of jaw!)
	// this is when you suck in your lips
	const mouthRollUpper = blendshape('mouthRollUpper', 41)
	const mouthRollLower = blendshape('mouthRollLower', 40)
	const mouthFrownLeft = blendshape('mouthFrownLeft', 30)
	const mouthFrownRight = blendshape('mouthFrownRight', 31)

	// smirking
	const mouthSmileLeft = blendshape('mouthSmileLeft', 44)
	const mouthSmileRight = blendshape('mouthSmileRight', 45)
	const cheekSquintLeft = blendshape('cheekSquintLeft', 7)
	const cheekSquintRight = blendshape('cheekSquintRight', 8)

	// gurning
	const mouthStretchLeft = blendshape('mouthStretchLeft', 46)
	const mouthStretchRight = blendshape('mouthStretchRight', 47)

	const jawOpeness = blendshape('jawOpen', 25)
	const jawCloseness = 1 - jawOpeness
	const mouthCloseness = blendshape('mouthClose', 27)
	const mouthOpeness = 1 - mouthCloseness

	// The inner-lip gap is measured from the actual face mesh (aspect-corrected). It remains
	// reliable when jawOpen/mouthClose blendshapes momentarily lose a smile.
	const mouthWidth = Math.hypot(
		keypoints[61].x - keypoints[291].x,
		(keypoints[61].y - keypoints[291].y) * aspect
	)
	const mouthOpening = Math.hypot(
		keypoints[13].x - keypoints[14].x,
		(keypoints[13].y - keypoints[14].y) * aspect
	)
	const mouthGeometryRatio = mouthWidth > 0 ? mouthOpening / mouthWidth : 0
	const mouthGeometryScore = clamp(
		(mouthGeometryRatio - MOUTH_GEOMETRY_CLOSED_RATIO) / (MOUTH_GEOMETRY_OPEN_RATIO - MOUTH_GEOMETRY_CLOSED_RATIO),
		0,
		1
	)

	// Use the stronger of the blendshape and face-geometry opening signals.
	const mouthRatio = Math.max(
		Math.min(Math.min(jawOpeness, mouthOpeness) * 0.8, 1),
		mouthGeometryScore
	)

	// mouth may be closed whilst jaw is open

	// ooooooo
	const mouthFunnel = blendshape('mouthFunnel', 32)
	// kissing
	const mouthPucker = blendshape('mouthPucker', 38)

	
	// Calculate some mouth info :
	// how seperated are the lips from one another (or how much is the bottom lip furled)
	// const mouthOpeness = Math.max( jawOpeness, mouthRollLower)
	const isMouthOpen = mouthRatio > MIN_MOUTH_VALUE
	// is wider than tall?
	const isMouthWide = mouthFunnel > jawOpeness
	const remaining = Math.max( 0, mouthRatio - MIN_MOUTH_VALUE)
	prediction.mouthVolumeRatio = remaining
	// TODO: JawLeft and jawRight for FALSETTO
	// prediction.mouthRatio = easeOutExpo(remaining)
	prediction.mouthRatio = easeOutExpo( easeOutSine(remaining) ) 
	prediction.mouthPucker = mouthPucker
	prediction.mouthFunnel = mouthFunnel
	prediction.mouthGeometryRatio = mouthGeometryRatio
	prediction.mouthGeometryScore = mouthGeometryScore
	prediction.mouthStretchLeft = mouthStretchLeft
	prediction.mouthStretchRight = mouthStretchRight
	prediction.mouthFrownLeft = mouthFrownLeft
	prediction.mouthFrownRight = mouthFrownRight

	// console.info("mouth", {isMouthOpen,isMouthWide,remaining }, prediction.mouthRatio )


	prediction.isMouthOpen = isMouthOpen
	prediction.leftSmirk = mouthSmileLeft
	prediction.rightSmirk = mouthSmileRight
	
	prediction.mouthSmileLeft = mouthSmileLeft
	prediction.mouthSmileRight = mouthSmileRight
	prediction.cheekSquintLeft = cheekSquintLeft
	prediction.cheekSquintRight = cheekSquintRight
	prediction.mouthSmile = expressionParameters.mouthSmile
	prediction.smileEvidence = expressionParameters.happiness
	prediction.smile = expressionParameters.happiness
	prediction.happiness = expressionParameters.happiness
	prediction.sadness = expressionParameters.sadness
	prediction.anger = expressionParameters.anger
	prediction.fear = expressionParameters.fear
	prediction.surprise = expressionParameters.surprise
	prediction.disgust = expressionParameters.disgust
	prediction.neutralExpression = expressionParameters.neutral
	prediction.tongueOut = blendshape('tongueOut', 52)



	// TODO: FIXME: mouth shape fixing
	// if it is wider than tall - E
	// if it is about the same width as height - O
	prediction.mouthShape = isMouthOpen ? 
								(isMouthWide ? 
									MOUTH_SHAPE_O : 
									mouthRollUpper > 0.1 ?  
										MOUTH_SHAPE_U :
										mouthFunnel > 0.1 ? MOUTH_SHAPE_I : 
											MOUTH_SHAPE_E )
												: MOUTH_SHAPE_CLOSED
							
	// - NOSE! -------------------------------------------------------
	
	prediction.noseSneerLeft = blendshape('noseSneerLeft', 50)
	prediction.noseSneerRight = blendshape('noseSneerRight', 51)

	// - BOUNDING BOX ------------------------------------------------
	
	prediction.box = {
		xMin:flipHorizontally ? 1 - pointLeftOfFace.x : pointLeftOfFace.x,
		xMax:flipHorizontally ? 1 - pointRightOfFace.x : pointRightOfFace.x,
		yMin:pointBottomOfChin.y,
		yMax:pointApexOfHead.y,
	}

	// - ORIENTATION ------------------------------------------------
	// Decoupled 3D head pose solved from MediaPipe's Procrustes transformation matrix
	// when available, or from the aspect-corrected rigid 3D skull landmark frame otherwise.
	prediction.headYawRadians = headPose.headYawRadians
	prediction.headPitchRadians = headPose.headPitchRadians
	prediction.headRollRadians = headPose.headRollRadians
	prediction.headPoseMatrix = headPose.rotationMatrix
	prediction.headPoseSource = headPose.source

	prediction.pitch = headPose.pitch
	prediction.roll = headPose.roll
	prediction.yaw = headPose.yaw
	prediction.isFacingRight = headPose.yaw > 0

	// useful sometimes (different time to audio context?)
	prediction.time = time	

	return prediction
}
