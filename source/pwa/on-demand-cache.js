// Large optional files (3D models, extra engines, speech) are cached the first
// time they are used. Keying them by revision means a release only downloads
// the ones that changed, even where the file name stays the same.
const REVISION_KEY = '__REVISION__'

export const createOnDemandCache = (entries, scope) => {
	const keys = new Map(entries.map(({ url, revision }) => {
		const href = new URL(url, scope).href
		return [href, `${href}?${REVISION_KEY}=${revision}`]
	}))
	// MediaPipe tags its URLs with ?v=
	const keyFor = url => {
		const { origin, pathname } = new URL(url)
		return keys.get(origin + pathname)
	}
	return {
		matches: url => keyFor(url) !== undefined,
		plugin: {
			cacheKeyWillBeUsed: async ({ request }) => keyFor(request.url) ?? request,
			// Skip the HTTP cache, which may still hold the previous release's file
			requestWillFetch: async ({ request }) => new Request(request, { cache: 'reload' }),
		},
		removeOutdated: async cache => {
			const current = new Set(keys.values())
			for (const request of await cache.keys()) {
				if (!current.has(request.url)) await cache.delete(request)
			}
		},
	}
}
