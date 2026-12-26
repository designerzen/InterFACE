// Keep short stalls, background tabs and startup out of the quality decision.
// Degrade decorative work after sustained misses and recover more slowly.
export const createFrameBudget = () => {
	let last, start, frames = 0, missed = 0, level = 0, healthy = 0
	let initialUnderruns = 0
	return (now, underruns = 0) => {
		const dt = now - last
		last = now
		if (!(dt > 0 && dt < 250)) {
			start = now
			initialUnderruns = underruns
			frames = missed = healthy = 0
		} else {
			frames++
			if (dt > 23) missed++
			if (now - start >= 1500) {
				// Ignore startup totals and single, isolated glitches.
				const glitches = underruns - initialUnderruns
				initialUnderruns = underruns
				if (glitches >= 2 || missed > frames * .2) level = Math.min(2, level + 1)
				healthy = glitches === 0 && missed < frames * .05 ? healthy + 1 : 0
				if (healthy >= 3) {
					level = Math.max(0, level - 1)
					healthy = 0
				}
				start = now
				frames = missed = 0
			}
		}
		return level
	}
}

// Match once per result, including when the roster changes between samples.
export const createMatchCache = manager => {
	let last, roster = [], matches = []
	const match = (predictions, context) => {
		const people = manager.people
		if (last === predictions && roster.length === people.length &&
			roster.every((person, i) => person === people[i])) return matches
		roster = people.slice()
		matches = context !== undefined
			? manager.matchPredictionsToPeople(predictions, roster, context)
			: manager.matchPredictionsToPeople(predictions, roster)
		last = predictions
		return matches
	}
	match.invalidate = () => { last = undefined }
	return match
}

// Ease the first display frame towards a fresh sample. On the following
// refresh use the exact mesh. Never change the data driving audio or gestures.
export const createVisualMesh = () => {
	const states = new WeakMap()
	return (person, current, now, enabled) => {
		const points = current.keypoints
		if (!enabled || !points?.length) {
			states.delete(person)
			return null
		}
		let state = states.get(person)
		if (!state) {
			states.set(person, {current, at:now, output:{}, points:[]})
			return null
		}
		if (state.current === current) return null
		const previous = state.current.keypoints
		const elapsed = now - state.at
		state.at = now
		state.current = current
		if (elapsed < 23 || elapsed > 85 || previous.length !== points.length) return null
		const nose = Math.min(1, points.length - 1)
		if (Math.hypot(previous[nose].x - points[nose].x, previous[nose].y - points[nose].y) > .08) return null
		const weight = Math.min(.32, 10 / elapsed)
		const mesh = state.points
		mesh.length = points.length
		for (let i = 0; i < points.length; i++) {
			const a = previous[i], b = points[i]
			const p = mesh[i] ??= {}
			p.x = b.x + (a.x - b.x) * weight
			p.y = b.y + (a.y - b.y) * weight
			p.z = b.z + (a.z - b.z) * weight
		}
		const output = Object.assign(state.output, current)
		output.keypoints = output.faceLandmarks = mesh
		return output
	}
}
