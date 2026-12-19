/**
 * A square crop of the mouth from MediaPipe's face landmarks, turned so the
 * mouth corners sit level and sized by the mouth's width, so that every crop
 * shows the mouth at the same place and scale whatever the head does.
 * It reaches well below the lower lip, where a tongue pushed out ends up.
 */

export const MOUTH_CROP_SIZE = 48

// MediaPipe face mesh: the outer corners of the mouth
const CORNERS = [61, 291]
// the crop's side and how far its centre sits below the corners, in mouth widths
const SIDE = 2.2
const DROP = 0.45

/**
 * The canvas transform from frame pixels to crop pixels
 * @param {Array<[Number, Number]>} points MediaPipe landmarks in frame pixels
 * @param {Number} [size] crop side in pixels
 * @returns {[Number, Number, Number, Number, Number, Number]|null} setTransform's a, b, c, d, e, f
 */
export const mouthCropTransform = (points, size = MOUTH_CROP_SIZE) => {
	const [left, right] = CORNERS.map(i => points[i])
	const dx = right[0] - left[0], dy = right[1] - left[1]
	const width = Math.hypot(dx, dy)
	if (!width) return null
	// along the mouth, and across it towards the chin
	const u = [dx / width, dy / width]
	const v = [-u[1], u[0]]
	const centre = [(left[0] + right[0]) / 2 + v[0] * DROP * width, (left[1] + right[1]) / 2 + v[1] * DROP * width]
	const scale = size / (SIDE * width)
	const a = scale * u[0], c = scale * u[1], b = scale * v[0], d = scale * v[1]
	return [a, b, c, d, size / 2 - (a * centre[0] + c * centre[1]), size / 2 - (b * centre[0] + d * centre[1])]
}

/**
 * Draw the mouth crop and read it back as RGB bytes
 * @param {CanvasImageSource} frame the picture MediaPipe's landmarks belong to
 * @param {Array<[Number, Number]>} points MediaPipe landmarks in frame pixels
 * @param {CanvasRenderingContext2D} context a MOUTH_CROP_SIZE square canvas to draw on
 * @returns {Uint8Array|null}
 */
export const readMouthCrop = (frame, points, context) => {
	const transform = mouthCropTransform(points)
	if (!transform) return null
	context.setTransform(1, 0, 0, 1, 0, 0)
	context.fillRect(0, 0, MOUTH_CROP_SIZE, MOUTH_CROP_SIZE)
	context.setTransform(...transform)
	context.drawImage(frame, 0, 0)
	context.setTransform(1, 0, 0, 1, 0, 0)
	const rgba = context.getImageData(0, 0, MOUTH_CROP_SIZE, MOUTH_CROP_SIZE).data
	const rgb = new Uint8Array(MOUTH_CROP_SIZE * MOUTH_CROP_SIZE * 3)
	for (let source = 0, target = 0; source < rgba.length; source += 4, target += 3) {
		rgb[target] = rgba[source]
		rgb[target + 1] = rgba[source + 1]
		rgb[target + 2] = rgba[source + 2]
	}
	return rgb
}
