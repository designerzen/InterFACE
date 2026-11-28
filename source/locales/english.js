// Regional English shares the existing copy. Only spelling differs; never apply
// these substitutions to identifiers, URLs, user content, or executable code.
import { LOCALES, resolveLocale } from './locale.js'
export { getPathLocale, getLocaleFallbacks } from './locale.js'
export const ENGLISH_LOCALES = LOCALES.filter(locale => locale.code === 'en' || locale.code.startsWith('en-'))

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

export const resolveEnglishLocale = resolveLocale
