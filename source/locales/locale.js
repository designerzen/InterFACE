import registry from './registry.cjs'

export const LOCALES = registry.locales.filter(locale => locale.enabled)
export const DEFAULT_LOCALE = registry.defaultLocale
export const LOCALE_PREFERENCE_KEY = registry.preferenceKey
export const getLocale = code => LOCALES.find(locale => locale.code.toLowerCase() === String(code).toLowerCase())
export const getPathLocale = pathname => LOCALES.find(locale =>
	pathname === locale.path.slice(0, -1) || pathname === locale.path || pathname === `${locale.path}index.html`
)?.code ?? null

export const matchLocale = language => {
	let code = String(language ?? '').trim().replaceAll('_', '-')
	while (code) {
		const locale = getLocale(code)
		if (locale) return locale.code
		code = code.includes('-') ? code.slice(0, code.lastIndexOf('-')) : ''
	}
	return null
}

export const resolveLocale = ({ pathname = '', pageLocale, savedLocale, languages = [] } = {}) => {
	const explicit = getPathLocale(pathname) ?? getLocale(pageLocale)?.code
	if (explicit) return explicit
	const saved = getLocale(savedLocale)
	if (saved) return saved.code
	for (const language of languages ?? []) {
		const code = matchLocale(language)
		if (code) return code
	}
	return DEFAULT_LOCALE
}

export const readLocalePreference = storage => {
	try { return (storage ?? globalThis.localStorage)?.getItem(LOCALE_PREFERENCE_KEY) ?? null } catch { return null }
}

export const getLocaleFallbacks = code => {
	const chain = []
	let locale = getLocale(code)
	while (locale && !chain.includes(locale.code)) {
		chain.push(locale.code)
		locale = getLocale(locale.parent)
	}
	return [...new Set([code, ...chain, String(code).split(/[-_]/)[0], DEFAULT_LOCALE])]
}
