import { resolveLocale, readLocalePreference } from './locale.js'

export const trimLocaleCode = locale => locale.split(/-|_/)[0]

export const getAppLocale = () => resolveLocale({
	pathname:globalThis.location?.pathname,
	pageLocale:globalThis.document?.documentElement?.dataset.locale,
	savedLocale:readLocalePreference(),
	languages:getBrowserLocales(),
})

export const getBrowserLocales = (options = {}) => {
	
	const defaultOptions = {
	  languageCodeOnly: false,
	  fallback:'en-GB'
	}

	const settings = Object.assign( {}, defaultOptions, options )
	const browserLocales = globalThis.navigator?.languages ?? [globalThis.navigator?.language].filter(Boolean)
  
	// we could assume english here but hey
	if (!browserLocales?.length)
	{
	  return settings.fallback ? [settings.fallback] : undefined
	}
  
	return browserLocales.map(locale => {
	  const trimmedLocale = locale.trim()
	  return settings.languageCodeOnly ? trimLocaleCode(trimmedLocale) : trimmedLocale
	})
  }

  // TODO: Load pot files
