// Keep inference off the synchronous assignment path. Only reuse a recent crop
// when one detection is close to it and its geometry still agrees.
import { extractGeometryInt8, int8GeometryDistance } from '../../packages/photosynth/src/matcher.js'

const centre = ({ box }) => [(box.xMin + box.xMax) / 2, (box.yMin + box.yMax) / 2]
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])

export const createFaceInference = (model, onError) => {
	let pending = false, closed = false, generation = 0, cursor = 0, last = -Infinity
	let results = [], previous = []
	const samples = new Map()
	const reset = () => {
		generation++
		results = []
		previous = []
		samples.clear()
	}
	return {
		reset,
		close() {
			closed = true
			reset()
			if (!pending) model.close()
		},
		sample: prediction => samples.get(prediction),
		update(source, predictions, now, size, verify = false) {
			samples.clear()
			if (closed || !source || !predictions?.length) {
				reset()
				return
			}
			const faces = predictions.filter(p => p?.box)
			const points = faces.map(centre)
			results = results.filter(r => now - r.time < 180)
			for (const r of results) {
				const near = points.map(point => distance(point, r.point))
				const i = near.findIndex(d => d < 0.045)
				if (i < 0 || near.some((d, j) => i !== j && d < 0.09)) continue
				const diff = int8GeometryDistance(r.geometry, extractGeometryInt8(faces[i], size))
				if (diff !== null && diff < 0.14) samples.set(faces[i], r.vector)
			}
			const changed = points.length !== previous.length ||
				points.some(point => !previous.some(old => distance(old, point) < 0.1))
			const crowded = points.some((point, i) => points.some((other, j) => i !== j && distance(point, other) < 0.22))
			if (pending || !faces.length || now - last < 80) return
			if (!verify && !changed && !crowded && now - last < 1500 && cursor % faces.length === 0) return
			previous = points
			const i = cursor++ % faces.length
			const geometry = extractGeometryInt8(faces[i], size)
			const token = generation
			last = now
			pending = true
			model.embed(source, faces[i]).then(result => {
				if (token === generation && result?.vector) {
					results.push({ point: points[i], geometry, vector: result.vector, time: now })
				}
			}).catch(error => {
				if (token === generation) onError(error)
			}).finally(() => {
				pending = false
				if (closed) model.close()
			})
		}
	}
}
