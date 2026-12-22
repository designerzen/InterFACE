/**
 * Pure maths for the LiteRT face pipeline in face-landmarks-gpu.js, kept free of
 * LiteRT, canvas and DOM so it can be unit tested. It reproduces the parts of
 * MediaPipe's FaceLandmarker graph the raw .tflite models need around them:
 * BlazeFace anchors and decoding, weighted non-max suppression, the rotated
 * square region of interest the landmark model expects, and projecting its
 * output back onto the camera image.
 */

// BlazeFace short range (face_detector.tflite inside face_landmarker.task)
export const DETECTOR_INPUT_SIZE = 128
export const DETECTOR_KEYPOINTS = 6
export const DETECTOR_VALUES_PER_ANCHOR = 16
// Detection keypoints: 0 right eye, 1 left eye (the subject's, so image left/right when not mirrored)
const DETECTOR_RIGHT_EYE = 0
const DETECTOR_LEFT_EYE = 1
// Landmark indices MediaPipe uses to orient the tracked region: eye outer corners
export const LANDMARK_RIGHT_EYE = 33
export const LANDMARK_LEFT_EYE = 263
// MediaPipe enlarges both the detection and the landmark bounds by 1.5 and squares them
export const ROI_SCALE = 1.5
const SCORE_CLIP = 100
const NMS_IOU_THRESHOLD = 0.3

/**
 * SSD anchors for BlazeFace short range: strides [8,16,16,16] on a 128px input,
 * fixed size, centred in each cell. Layers sharing a stride share a grid, giving
 * 16*16*2 + 8*8*6 = 896 anchors in model output order.
 * @returns {Float32Array} interleaved x,y centres in 0-1
 */
export const createBlazeFaceAnchors = (inputSize = DETECTOR_INPUT_SIZE, strides = [8, 16, 16, 16]) => {
	const centres = []
	let layer = 0
	while (layer < strides.length)
	{
		const stride = strides[layer]
		let anchorsPerCell = 0
		// consecutive layers with the same stride are merged onto one grid
		while (layer < strides.length && strides[layer] === stride)
		{
			anchorsPerCell += 2
			layer++
		}
		const cells = Math.ceil(inputSize / stride)
		for (let y = 0; y < cells; y++)
		{
			for (let x = 0; x < cells; x++)
			{
				for (let a = 0; a < anchorsPerCell; a++)
				{
					centres.push((x + 0.5) / cells, (y + 0.5) / cells)
				}
			}
		}
	}
	return Float32Array.from(centres)
}

const sigmoid = value => 1 / (1 + Math.exp(-Math.max(-SCORE_CLIP, Math.min(SCORE_CLIP, value))))

/**
 * Where the camera image sits inside the square detector input when it is
 * letterboxed to keep its aspect ratio (as MediaPipe does)
 */
export const getLetterbox = (imageWidth, imageHeight, inputSize = DETECTOR_INPUT_SIZE) => {
	const scale = Math.min(inputSize / imageWidth, inputSize / imageHeight)
	const width = imageWidth * scale
	const height = imageHeight * scale
	return {
		scale,
		x: (inputSize - width) / 2,
		y: (inputSize - height) / 2,
		width,
		height,
		// fraction of the input taken by padding on each side
		padX: (inputSize - width) / 2 / inputSize,
		padY: (inputSize - height) / 2 / inputSize
	}
}

/**
 * Turn raw BlazeFace outputs into detections in normalised image coordinates
 * @param {Float32Array} boxes regressors, 16 values per anchor
 * @param {Float32Array} scores one logit per anchor
 * @param {Float32Array} anchors from createBlazeFaceAnchors
 * @param {Object} letterbox from getLetterbox
 * @param {Number} minScore minimum detection confidence (0-1)
 * @returns {Array<Object>} {score, xMin, yMin, width, height, keypoints:[{x,y}]}
 */
export const decodeDetections = (boxes, scores, anchors, letterbox, minScore = 0.5, inputSize = DETECTOR_INPUT_SIZE) => {
	const detections = []
	const anchorCount = Math.min(scores.length, anchors.length / 2, boxes.length / DETECTOR_VALUES_PER_ANCHOR)
	const spanX = 1 - letterbox.padX * 2
	const spanY = 1 - letterbox.padY * 2
	// detector space (letterboxed square) back to the camera image
	const toImageX = x => (x - letterbox.padX) / spanX
	const toImageY = y => (y - letterbox.padY) / spanY
	for (let i = 0; i < anchorCount; i++)
	{
		const score = sigmoid(scores[i])
		if (!(score >= minScore)) continue
		const offset = i * DETECTOR_VALUES_PER_ANCHOR
		const anchorX = anchors[i * 2]
		const anchorY = anchors[i * 2 + 1]
		const centreX = boxes[offset] / inputSize + anchorX
		const centreY = boxes[offset + 1] / inputSize + anchorY
		const width = boxes[offset + 2] / inputSize
		const height = boxes[offset + 3] / inputSize
		if (!(width > 0 && height > 0) || !Number.isFinite(centreX + centreY)) continue
		const keypoints = []
		for (let k = 0; k < DETECTOR_KEYPOINTS; k++)
		{
			keypoints.push({
				x: toImageX(boxes[offset + 4 + k * 2] / inputSize + anchorX),
				y: toImageY(boxes[offset + 5 + k * 2] / inputSize + anchorY)
			})
		}
		detections.push({
			score,
			xMin: toImageX(centreX - width / 2),
			yMin: toImageY(centreY - height / 2),
			width: width / spanX,
			height: height / spanY,
			keypoints
		})
	}
	return detections
}

export const intersectionOverUnion = (a, b) => {
	const left = Math.max(a.xMin, b.xMin)
	const top = Math.max(a.yMin, b.yMin)
	const right = Math.min(a.xMin + a.width, b.xMin + b.width)
	const bottom = Math.min(a.yMin + a.height, b.yMin + b.height)
	const intersection = Math.max(0, right - left) * Math.max(0, bottom - top)
	const union = a.width * a.height + b.width * b.height - intersection
	return union > 0 ? intersection / union : 0
}

/**
 * MediaPipe's weighted non-max suppression: overlapping detections are merged
 * into a score-weighted average rather than simply discarded, which steadies
 * the box from frame to frame.
 * @param {Array<Object>} detections from decodeDetections
 * @param {Number} maxResults
 * @returns {Array<Object>} merged detections, strongest first
 */
export const weightedNonMaxSuppression = (detections, maxResults = Infinity, threshold = NMS_IOU_THRESHOLD) => {
	const remaining = detections.slice().sort((a, b) => b.score - a.score)
	const results = []
	while (remaining.length && results.length < maxResults)
	{
		const best = remaining[0]
		const overlapping = []
		const rest = []
		for (const candidate of remaining)
		{
			(intersectionOverUnion(best, candidate) > threshold ? overlapping : rest).push(candidate)
		}
		remaining.length = 0
		remaining.push(...rest)

		let total = 0
		const merged = { score: best.score, xMin: 0, yMin: 0, width: 0, height: 0, keypoints: best.keypoints.map(() => ({ x: 0, y: 0 })) }
		for (const candidate of overlapping)
		{
			const weight = candidate.score
			total += weight
			merged.xMin += candidate.xMin * weight
			merged.yMin += candidate.yMin * weight
			merged.width += candidate.width * weight
			merged.height += candidate.height * weight
			for (let k = 0; k < merged.keypoints.length; k++)
			{
				merged.keypoints[k].x += candidate.keypoints[k].x * weight
				merged.keypoints[k].y += candidate.keypoints[k].y * weight
			}
		}
		merged.xMin /= total
		merged.yMin /= total
		merged.width /= total
		merged.height /= total
		for (const keypoint of merged.keypoints)
		{
			keypoint.x /= total
			keypoint.y /= total
		}
		results.push(merged)
	}
	return results
}

/**
 * Angle that turns the line between two eyes horizontal (MediaPipe's
 * DetectionsToRects rotation with a target angle of 0), in image pixels
 */
const getEyeRotation = (rightEyeX, rightEyeY, leftEyeX, leftEyeY) =>
	-Math.atan2(-(leftEyeY - rightEyeY), leftEyeX - rightEyeX)

/**
 * The rotated square region the landmark model expects, in image pixels
 * @returns {{centreX:Number, centreY:Number, size:Number, rotation:Number}}
 */
export const getRegionFromDetection = (detection, imageWidth, imageHeight, scale = ROI_SCALE) => {
	const right = detection.keypoints[DETECTOR_RIGHT_EYE]
	const left = detection.keypoints[DETECTOR_LEFT_EYE]
	return {
		centreX: (detection.xMin + detection.width / 2) * imageWidth,
		centreY: (detection.yMin + detection.height / 2) * imageHeight,
		size: Math.max(detection.width * imageWidth, detection.height * imageHeight) * scale,
		rotation: getEyeRotation(right.x * imageWidth, right.y * imageHeight, left.x * imageWidth, left.y * imageHeight)
	}
}

/**
 * Region for the next frame from this frame's landmarks, so the detector only
 * runs when a face is lost (MediaPipe's FaceLandmarksToRoi)
 * @param {Array<{x,y}>} landmarks normalised image coordinates
 */
export const getRegionFromLandmarks = (landmarks, imageWidth, imageHeight, scale = ROI_SCALE) => {
	let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
	for (let i = 0; i < landmarks.length; i++)
	{
		const { x, y } = landmarks[i]
		if (x < minX) minX = x
		if (x > maxX) maxX = x
		if (y < minY) minY = y
		if (y > maxY) maxY = y
	}
	const right = landmarks[LANDMARK_RIGHT_EYE]
	const left = landmarks[LANDMARK_LEFT_EYE]
	if (!right || !left || !Number.isFinite(minX + minY + maxX + maxY)) return null
	return {
		centreX: (minX + maxX) / 2 * imageWidth,
		centreY: (minY + maxY) / 2 * imageHeight,
		size: Math.max((maxX - minX) * imageWidth, (maxY - minY) * imageHeight) * scale,
		rotation: getEyeRotation(right.x * imageWidth, right.y * imageHeight, left.x * imageWidth, left.y * imageHeight)
	}
}

/**
 * Canvas transform that draws the camera image so the region fills an
 * inputSize square, upright. Apply with context.setTransform(a,b,c,d,e,f).
 */
export const getRegionCropTransform = (region, inputSize) => {
	const scale = inputSize / region.size
	const cos = Math.cos(-region.rotation) * scale
	const sin = Math.sin(-region.rotation) * scale
	// translate(half) * scale * rotate(-rotation) * translate(-centre)
	return {
		a: cos,
		b: sin,
		c: -sin,
		d: cos,
		e: inputSize / 2 - (cos * region.centreX - sin * region.centreY),
		f: inputSize / 2 - (sin * region.centreX + cos * region.centreY)
	}
}

/**
 * Map the landmark model's crop-space output back to normalised image
 * coordinates, matching MediaPipe's NormalizedLandmark scale for z
 * @param {Float32Array} values x,y,z per landmark in crop pixels
 * @param {Object} region the region the crop was taken from
 * @param {Number} inputSize the landmark model's input width
 * @returns {Array<{x,y,z}>} new objects (callers may mutate them)
 */
export const projectLandmarks = (values, region, inputSize, imageWidth, imageHeight, count = Math.floor(values.length / 3), target = null) => {
	const cos = Math.cos(region.rotation)
	const sin = Math.sin(region.rotation)
	const toPixels = region.size / inputSize
	const landmarks = target ?? new Array(count)
	landmarks.length = count
	for (let i = 0; i < count; i++)
	{
		const u = (values[i * 3] - inputSize / 2) * toPixels
		const v = (values[i * 3 + 1] - inputSize / 2) * toPixels
		const x = (region.centreX + cos * u - sin * v) / imageWidth
		const y = (region.centreY + sin * u + cos * v) / imageHeight
		const z = values[i * 3 + 2] * toPixels / imageWidth
		const point = landmarks[i]
		if (point)
		{
			point.x = x
			point.y = y
			point.z = z
		}
		else
		{
			landmarks[i] = { x, y, z }
		}
	}
	return landmarks
}

export const presenceFromLogit = sigmoid

// TFLite flatbuffer field indices (tensorflow/lite/schema/schema.fbs)
const MODEL_SUBGRAPHS = 2
const SUBGRAPH_TENSORS = 0
const TENSOR_SHAPE = 0
const TENSOR_SHAPE_SIGNATURE = 7

/**
 * Minimal flatbuffer reader: enough to walk Model > SubGraph > Tensor
 */
const createFlatbufferReader = bytes => {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
	// byte position of a table's field, or 0 when the field is absent
	const field = (table, index) => {
		const vtable = table - view.getInt32(table, true)
		const vtableSize = view.getUint16(vtable, true)
		const entry = 4 + index * 2
		if (entry >= vtableSize) return 0
		const offset = view.getUint16(vtable + entry, true)
		return offset ? table + offset : 0
	}
	// {start, length} of a vector field, or null when absent
	const vector = (table, index) => {
		const position = field(table, index)
		if (!position) return null
		const start = position + view.getUint32(position, true)
		return { start: start + 4, length: view.getUint32(start, true) }
	}
	const tables = (table, index) => {
		const list = vector(table, index)
		if (!list) return []
		const result = new Array(list.length)
		for (let i = 0; i < list.length; i++)
		{
			const position = list.start + i * 4
			result[i] = position + view.getUint32(position, true)
		}
		return result
	}
	return { view, vector, tables, root: view.getUint32(0, true) }
}

/**
 * LiteRT.js only runs inputs whose shape matches the model exactly, and cannot
 * make a tensor with a dynamic (-1) dimension, so a model such as MediaPipe's
 * face landmarker (batch -1) can never run. This pins every dynamic dimension
 * in each tensor's shape_signature to the static size in its shape (or 1), in
 * place; nothing moves, so the flatbuffer stays valid.
 * @param {Uint8Array} bytes a .tflite model
 * @returns {Number} how many dimensions were pinned
 */
export const pinDynamicDimensions = bytes => {
	const { view, vector, tables, root } = createFlatbufferReader(bytes)
	let pinned = 0
	for (const subgraph of tables(root, MODEL_SUBGRAPHS))
	{
		for (const tensor of tables(subgraph, SUBGRAPH_TENSORS))
		{
			const signature = vector(tensor, TENSOR_SHAPE_SIGNATURE)
			if (!signature) continue
			const shape = vector(tensor, TENSOR_SHAPE)
			for (let i = 0; i < signature.length; i++)
			{
				const position = signature.start + i * 4
				if (view.getInt32(position, true) >= 0) continue
				const size = shape && i < shape.length ? view.getInt32(shape.start + i * 4, true) : 1
				view.setInt32(position, size > 0 ? size : 1, true)
				pinned++
			}
		}
	}
	return pinned
}

/**
 * Every tensor's shape signature, for checking a model before compiling it
 * @param {Uint8Array} bytes a .tflite model
 * @returns {Array<Array<Number>>}
 */
export const getShapeSignatures = bytes => {
	const { view, vector, tables, root } = createFlatbufferReader(bytes)
	const signatures = []
	for (const subgraph of tables(root, MODEL_SUBGRAPHS))
	{
		for (const tensor of tables(subgraph, SUBGRAPH_TENSORS))
		{
			const signature = vector(tensor, TENSOR_SHAPE_SIGNATURE) ?? vector(tensor, TENSOR_SHAPE)
			const dimensions = []
			for (let i = 0; signature && i < signature.length; i++) dimensions.push(view.getInt32(signature.start + i * 4, true))
			signatures.push(dimensions)
		}
	}
	return signatures
}
