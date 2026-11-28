import { getLocale, resolveLocale, readLocalePreference } from './locale.js'

export const redirectLocaleRoot = (environment = globalThis) => {
	const { location, navigator } = environment
	if (!location || !['/', '/index.html'].includes(location.pathname)) return null
	let savedLocale = null
	try { savedLocale = readLocalePreference(environment.localStorage) } catch {}
	const code = resolveLocale({savedLocale, languages:navigator?.languages ?? [navigator?.language].filter(Boolean)})
	const destination = new URL(getLocale(code).path, location.href)
	destination.search = location.search
	destination.hash = location.hash
	location.replace(destination.href)
	return destination.href
}

if (typeof window !== 'undefined') redirectLocaleRoot(window)
