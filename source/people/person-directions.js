export default class PersonDirections {
	#completed = new Map()
	#expressions = new Set()
	// Kept as a running total: the score is read every frame while directions run
	#score = 0

	hasCompleted(directionId) {
		return this.#completed.has(directionId)
	}

	observeExpression(emoji) {
		this.#expressions.add(emoji)
	}

	getExperiencedExpressions() {
		return [...this.#expressions]
	}

	// Per-frame readers iterate without copying; do not add while iterating
	experiencedExpressionValues() {
		return this.#expressions.values()
	}

	complete(directionId, {emoji = null, time = performance.now(), prompted = true, points = 0} = {}) {
		if (!directionId || this.hasCompleted(directionId)) return false
		const score = Number(points)
		const awarded = Number.isFinite(score) ? Math.max(0, score) : 0
		this.#completed.set(directionId, {directionId, emoji, time, prompted, points:awarded})
		this.#score += awarded
		return true
	}

	get score() {
		return this.#score
	}

	getCompletedDirectionIds() {
		return new Set(this.#completed.keys())
	}

	getSnapshot() {
		return [...this.#completed.values()].map(completion => ({...completion}))
	}

	reset() {
		this.#completed.clear()
		this.#expressions.clear()
		this.#score = 0
	}
}
