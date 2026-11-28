// Regional English shares the existing copy. Only spelling differs; never apply
// these substitutions to identifiers, URLs, user content, or executable code.
export const ENGLISH_LOCALES = Object.freeze([
	{ code:'en', path:'/en/', label:'English' },
	{ code:'en-GB', path:'/en/gb/', label:'English (United Kingdom)' },
	{ code:'en-US', path:'/en/us/', label:'English (United States)' },
])

const spellings = [
	['colour', 'color'], ['colours', 'colors'], ['colourful', 'colorful'],
	['centre', 'center'], ['centres', 'centers'], ['centred', 'centered'],
	['favourite', 'favorite'], ['favourites', 'favorites'],
	['quantise', 'quantize'], ['quantised', 'quantized'], ['quantisation', 'quantization'],
	['visualise', 'visualize'], ['visualiser', 'visualizer'], ['visualisers', 'visualizers'],
	['visualisation', 'visualization'], ['visualisations', 'visualizations'],
	['optimise', 'optimize'], ['optimised', 'optimized'], ['optimisation', 'optimization'],
	['personalise', 'personalize'], ['personalised', 'personalized'],
	['behaviour', 'behavior'], ['behaviours', 'behaviors'],
	['initialise', 'initialize'], ['initialised', 'initialized'], ['initialisation', 'initialization'],
	['normalise', 'normalize'], ['normalised', 'normalized'],
	['recognise', 'recognize'], ['recognised', 'recognized'],
	['synchronise', 'synchronize'], ['synchronised', 'synchronized'],
	['customise', 'customize'], ['customised', 'customized'],
]
const british = new Map(spellings.map(([gb, us]) => [us, gb]))
const american = new Map(spellings)
const words = new RegExp(`\\b(${[...british.keys(), ...american.keys()].join('|')})\\b`, 'gi')

export const localiseEnglish = (text, locale = 'en') => {
	const dictionary = locale === 'en-US' ? american : locale === 'en-GB' ? british : null
	if (!dictionary || typeof text !== 'string') return text
	return text.replace(words, word => {
		const replacement = dictionary.get(word.toLowerCase())
		if (!replacement) return word
		if (word === word.toUpperCase()) return replacement.toUpperCase()
		return word[0] === word[0].toUpperCase() ? replacement[0].toUpperCase() + replacement.slice(1) : replacement
	})
}

export const getPathLocale = pathname => ENGLISH_LOCALES.find(locale =>
	pathname === locale.path.slice(0, -1) || pathname === locale.path || pathname === `${locale.path}index.html`
)?.code ?? null

export const getLocaleFallbacks = locale => [...new Set([locale, locale.split(/[-_]/)[0], 'en'])]

export const resolveEnglishLocale = ({ pathname = '', pageLocale, languages = [] } = {}) => {
	const explicit = getPathLocale(pathname) ?? pageLocale
	if (ENGLISH_LOCALES.some(locale => locale.code === explicit)) return explicit
	for (const language of languages) {
		const supported = ENGLISH_LOCALES.find(locale => locale.code.toLowerCase() === language?.toLowerCase())
		if (supported) return supported.code
		if (/^en[-_]/i.test(language)) return 'en'
	}
	return 'en'
}
