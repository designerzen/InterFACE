/**
 * A small network that reads tongue out from MediaPipe's mouth crop, taught
 * by GNM: while GLR is sure of a frame, the crop is kept with GNM's
 * tongue_out weight as its label, and the network learns to give the same
 * number from the crop alone at MediaPipe's speed.
 *
 * TensorFlow.js is passed in so that it only loads once someone trains.
 */

import { MOUTH_CROP_SIZE } from './mouth-crop.js'

const MAGIC = 0x3148544d // 'MTH1'
const CHANNELS = 3
const CROP_BYTES = MOUTH_CROP_SIZE * MOUTH_CROP_SIZE * CHANNELS

export const TONGUE_MODEL_URL = 'indexeddb://photosynth-tongue-model'
// GNM weights above this count as tongue out when balancing and scoring
export const TONGUE_OUT = 0.3

/** Crops and GNM labels, kept in order so neighbouring frames stay together */
export const createMouthDataset = () => {
	let crops = [], labels = []
	return {
		get size() { return labels.length },
		get positives() { return labels.filter(label => label > TONGUE_OUT).length },
		get crops() { return crops },
		get labels() { return labels },
		add(crop, label) {
			crops.push(crop)
			labels.push(label)
		},
		clear() {
			crops = []
			labels = []
		},
		/** @returns {Blob} 'MTH1', count, crop side, labels as float32, then the RGB crops */
		toBlob() {
			const header = new Uint32Array([MAGIC, labels.length, MOUTH_CROP_SIZE])
			return new Blob([header, Float32Array.from(labels), ...crops], { type: 'application/octet-stream' })
		},
		/** @param {ArrayBuffer} buffer from toBlob, added to what is already here */
		load(buffer) {
			const [magic, count, size] = new Uint32Array(buffer, 0, 3)
			if (magic !== MAGIC || size !== MOUTH_CROP_SIZE) throw new Error('Not a file of mouth crops from this page')
			const loaded = new Float32Array(buffer.slice(12, 12 + count * 4))
			const pixels = 12 + count * 4
			for (let i = 0; i < count; i++) {
				crops.push(new Uint8Array(buffer.slice(pixels + i * CROP_BYTES, pixels + (i + 1) * CROP_BYTES)))
				labels.push(loaded[i])
			}
			return count
		}
	}
}

/**
 * Each colour channel to zero mean and unit spread, so a crop's brightness
 * and colour cast (stage light, white balance) do not count, only its pattern
 * @param {ArrayLike<Number>} crop RGB bytes
 */
export const standardise = crop => {
	const out = new Float32Array(crop.length)
	for (let channel = 0; channel < CHANNELS; channel++) {
		let sum = 0, squares = 0, count = 0
		for (let i = channel; i < crop.length; i += CHANNELS) {
			sum += crop[i]
			squares += crop[i] * crop[i]
			count++
		}
		const mean = sum / count
		const spread = Math.sqrt(Math.max(squares / count - mean * mean, 0)) || 1
		for (let i = channel; i < crop.length; i += CHANNELS) out[i] = (crop[i] - mean) / spread
	}
	return out
}

/**
 * A changed copy of a crop for training: mirrored half the time, shifted a
 * few pixels and with noise, so the network learns the tongue, not the frame
 * @param {Uint8Array} crop
 * @param {() => Number} random
 */
export const augment = (crop, random = Math.random) => {
	const size = MOUTH_CROP_SIZE
	const flip = random() < 0.5
	const shiftX = Math.round((random() - 0.5) * 6), shiftY = Math.round((random() - 0.5) * 6)
	const out = new Uint8Array(crop.length)
	for (let y = 0; y < size; y++) {
		const sy = Math.min(size - 1, Math.max(0, y + shiftY))
		for (let x = 0; x < size; x++) {
			let sx = Math.min(size - 1, Math.max(0, x + shiftX))
			if (flip) sx = size - 1 - sx
			for (let c = 0; c < CHANNELS; c++) {
				const value = crop[(sy * size + sx) * CHANNELS + c] + (random() - 0.5) * 12
				out[(y * size + x) * CHANNELS + c] = Math.min(255, Math.max(0, value))
			}
		}
	}
	return out
}

/**
 * Training and validation indices. Frames next to each other are nearly the
 * same picture, so validation takes whole runs of them rather than single frames.
 * @param {Number} count
 * @param {Number} [run] frames per run
 * @param {Number} [every] one run in this many goes to validation
 */
export const splitByRuns = (count, run = 20, every = 5) => {
	const training = [], validation = []
	for (let i = 0; i < count; i++) (Math.floor(i / run) % every === every - 1 ? validation : training).push(i)
	// too few to spare any: validate on what it trained on, and say so through the result
	return validation.length ? { training, validation } : { training, validation: training }
}

/**
 * Repeat tongue-out frames until they are at least `share` of the training
 * set, as most frames of anyone's face have the tongue in
 */
export const balance = (indices, labels, share = 0.35) => {
	const positives = indices.filter(i => labels[i] > TONGUE_OUT)
	if (!positives.length) return indices
	const out = [...indices]
	let have = positives.length
	while (have / out.length < share) {
		out.push(...positives)
		have += positives.length
	}
	return out
}

const shuffle = (list, random) => {
	for (let i = list.length - 1; i > 0; i--) {
		const j = Math.floor(random() * (i + 1));
		[list[i], list[j]] = [list[j], list[i]]
	}
	return list
}

/** @param {import('@tensorflow/tfjs')} tf */
export const createTongueModel = tf => {
	const size = MOUTH_CROP_SIZE
	const model = tf.sequential()
	model.add(tf.layers.conv2d({ inputShape: [size, size, CHANNELS], filters: 8, kernelSize: 3, padding: 'same', activation: 'relu' }))
	model.add(tf.layers.maxPooling2d({ poolSize: 2 }))
	model.add(tf.layers.conv2d({ filters: 16, kernelSize: 3, padding: 'same', activation: 'relu' }))
	model.add(tf.layers.maxPooling2d({ poolSize: 2 }))
	model.add(tf.layers.conv2d({ filters: 32, kernelSize: 3, padding: 'same', activation: 'relu' }))
	model.add(tf.layers.maxPooling2d({ poolSize: 2 }))
	model.add(tf.layers.flatten())
	model.add(tf.layers.dropout({ rate: 0.3 }))
	model.add(tf.layers.dense({ units: 1, activation: 'sigmoid' }))
	model.compile({ optimizer: tf.train.adam(0.002), loss: 'meanSquaredError' })
	return model
}

/**
 * @param {import('@tensorflow/tfjs')} tf
 * @param {*} model from createTongueModel
 * @param {Uint8Array} crop
 */
export const predictTongue = (tf, model, crop) => tf.tidy(() => {
	const input = tf.tensor4d(standardise(crop), [1, MOUTH_CROP_SIZE, MOUTH_CROP_SIZE, CHANNELS])
	return model.predict(input).dataSync()[0]
})

const stack = (tf, crops) => {
	const data = new Float32Array(crops.length * CROP_BYTES)
	crops.forEach((crop, i) => data.set(standardise(crop), i * CROP_BYTES))
	return tf.tensor4d(data, [crops.length, MOUTH_CROP_SIZE, MOUTH_CROP_SIZE, CHANNELS])
}

/**
 * Teach a new network the dataset's GNM labels
 * @param {import('@tensorflow/tfjs')} tf
 * @param {ReturnType<typeof createMouthDataset>} dataset
 * @param {{epochs?: Number, onEpoch?: (report: Object) => void, random?: () => Number}} [options]
 * @returns {Promise<{model: *, report: Object}>}
 */
export const trainTongueModel = async (tf, dataset, { epochs = 30, onEpoch, random = Math.random } = {}) => {
	const { crops, labels } = dataset
	const { training, validation } = splitByRuns(labels.length)
	const model = createTongueModel(tf)
	const validationX = stack(tf, validation.map(i => crops[i]))
	const validationLabels = validation.map(i => labels[i])
	let report = null
	for (let epoch = 0; epoch < epochs; epoch++) {
		const order = shuffle(balance(training, labels), random)
		const xs = stack(tf, order.map(i => augment(crops[i], random)))
		const ys = tf.tensor2d(order.map(i => [labels[i]]))
		const history = await model.fit(xs, ys, { epochs: 1, batchSize: 32, shuffle: false })
		xs.dispose()
		ys.dispose()
		const predicted = tf.tidy(() => model.predict(validationX).dataSync())
		let error = 0, agree = 0
		validationLabels.forEach((label, i) => {
			error += Math.abs(predicted[i] - label)
			if ((predicted[i] > TONGUE_OUT) === (label > TONGUE_OUT)) agree++
		})
		report = {
			epoch: epoch + 1,
			epochs,
			loss: history.history.loss[0],
			validationError: error / validationLabels.length,
			agreement: agree / validationLabels.length,
			trainingFrames: training.length,
			validationFrames: validation === training ? 0 : validation.length
		}
		onEpoch?.(report)
		await tf.nextFrame()
	}
	validationX.dispose()
	return { model, report }
}
