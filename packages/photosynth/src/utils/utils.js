const MEMOIZE_LIMIT = 1024

export const memoize = ( method ) => {

	// store outputs and inputs
	const cache = new Map()

	// takes same args as the method
	return (...args) => {

		const key = args[0]
		// Only a single primitive identifies its result: objects can be edited
		// in place, so anything else is computed every time
		if (args.length !== 1 || (key !== null && typeof key === 'object'))
		{
			return method.apply( this, args )
		}

		// check to see if we have a cached entry
		if (cache.has(key))
		{
			return cache.get(key)
		}

		const result = method.apply( this, args )
		// bounded, as inputs such as measured pitches never repeat
		if (cache.size >= MEMOIZE_LIMIT)
		{
			cache.clear()
		}
		cache.set( key, result )
		return result
	}
}

/**
 * The listed keys of `{ ...base, ...overrides, ...extra }` without copying
 * every other option, for per-frame code that only reads a handful.
 * Keys that no layer has are left absent so later defaults still apply.
 */
export const pickOptions = (keys, base, overrides, extra) => {
	const picked = {}
	for (let i = 0; i < keys.length; i++)
	{
		const key = keys[i]
		const source = extra && Object.hasOwn(extra, key) ? extra :
			overrides && Object.hasOwn(overrides, key) ? overrides :
				base && Object.hasOwn(base, key) ? base : null
		if (source)
		{
			picked[key] = source[key]
		}
	}
	return picked
}


