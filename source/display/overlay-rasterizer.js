// Keep at most a handful of raster jobs in flight. Callers draw live text
// until a bitmap arrives, so a slow font load cannot hide a label.
export const createOverlayRasterizer = () => {
	if (typeof Worker !== 'function' || typeof OffscreenCanvas !== 'function' || typeof ImageBitmap !== 'function') return null
	let worker
	try { worker = new Worker(new URL('./overlay-raster.worker.js', import.meta.url), {type:'module'}) }
	catch { return null }
	const pending = new Map()
	let available = true
	const close = () => {
		available = false
		worker.terminate()
		pending.clear()
	}
	worker.onerror = worker.onmessageerror = close
	worker.onmessage = ({data:{id, bitmap}}) => {
		const job = pending.get(id)
		pending.delete(id)
		if (!bitmap) { close(); return }
		if (!job || !available) { bitmap.close(); return }
		const { cache, key, limit } = job
		if (cache.size >= limit) {
			const oldest = cache.keys().next().value
			cache.get(oldest)?.close?.()
			cache.delete(oldest)
		}
		cache.set(key, bitmap)
	}
	return {
		close,
		request(cache, key, limit, options) {
			if (!available) return false
			const id = options.kind + ':' + key
			if (pending.has(id) || pending.size >= 12) return true
			pending.set(id, {cache, key, limit})
			try { worker.postMessage({id, ...options}) }
			catch { close(); return false }
			return true
		}
	}
}
