// Failures in a row before the primary face engine is given up on
export const MAX_CONSECUTIVE_FAILURES = 3

/**
 * Wrap a face predictor so that, if it keeps failing while running (a lost
 * GPU device, a model that compiled but cannot run), it is replaced by the
 * fallback engine. Load failures are handled by the caller; this covers the
 * failures that only show up once frames are flowing.
 * @param {Function} primary predictor returned by a loadFaceLandmarksModel
 * @param {Function} loadFallback async () => predictor to use instead
 * @param {Number} maxFailures failures in a row before switching
 * @returns {Function} predictor with the same lastMetrics and setOptions
 */
export const createFallbackPredictor = (primary, loadFallback, maxFailures = MAX_CONSECUTIVE_FAILURES) => {
	let active = primary
	let failures = 0
	let switching = null
	let canSwitch = true
	let disposed = false

	const switchToFallback = cause => {
		canSwitch = false
		console.warn('Face tracking failed, switching to fallback', cause)
		switching = Promise.resolve()
			.then(loadFallback)
			.then(fallback => {
				if (disposed) return fallback.dispose?.()
				primary.dispose?.()
				active = fallback
			})
			.catch(error => console.error('Fallback face tracking could not start', error))
			.finally(() => { switching = null })
	}

	const predict = async (...args) => {
		if (switching) throw new Error('Face tracking is switching to MediaPipe')
		try {
			const result = await active(...args)
			// a repeated video frame returns earlier faces without running: not proof it works
			if (active.lastMetrics?.didRun ?? true) failures = 0
			return result
		} catch (error) {
			if (canSwitch && active === primary && ++failures >= maxFailures) switchToFallback(error)
			throw error
		}
	}

	Object.defineProperty(predict, 'lastMetrics', { get: () => active.lastMetrics, enumerable: true })
	predict.setOptions = (...args) => active.setOptions?.(...args)
	predict.dispose = () => {
		disposed = true
		canSwitch = false
		active.dispose?.()
	}
	predict.setTrackingInterval = interval => active.setTrackingInterval?.(interval)
	Object.defineProperty(predict, 'streaming', { get: () => active.streaming ?? false })
	return predict
}
