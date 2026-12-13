/**
 * Celebrations: seasonal editions of the app such as Christmas.
 *
 * A page selects one by id, e.g. xmas.pug sets `globalThis._synth = { celebration:'xmas' }`.
 * Each celebration bundles everything that makes it feel festive, so a new
 * one (Easter, Valentine's Day, Diwali...) is a new entry here plus:
 *
 * - a theme in assets/styles/themes/theme-<id>.scss (and an option in partials/theme-selector.pug)
 * - ensembles in static/assets/ensemble-presets.json tagged `"celebration":"<id>"`
 * - optionally samples in static/assets/audio/fx/celebrations/<id>/
 * - a page in source/<id>.pug that extends index.pug
 *
 * Fields:
 * - options: app settings this celebration starts with (the page can still override them)
 * - people: options given to every player, and a hue per player
 * - ambience: glyphs that drift across the screen behind the players
 * - keyboardSamples: sounds for the keyboard's sample mode, filling the first pads
 */
import { NOTE_PARTICLE_GRAPHICS_CELEBRATION } from './options.people.js'

export const CELEBRATION_CLASS_PREFIX = 'celebration-'

const XMAS_SAMPLES = './assets/audio/fx/celebrations/xmas/'

const sample = (id, label, symbol, src, extra = {}) => Object.freeze({ id, label, symbol, src, interrupt:'self', ...extra })

// Just-intonation major scale, so the bells ring sweetly together
const SOLFEGE = Object.freeze([
	['Do', 1], ['Re', 9 / 8], ['Mi', 5 / 4], ['Fa', 4 / 3],
	['So', 3 / 2], ['La', 5 / 3], ['Ti', 15 / 8], ['High Do', 2]
])

export const CELEBRATIONS = Object.freeze({

	xmas:Object.freeze({
		id:'xmas',
		title:'Christmas',
		icon:'🎄',
		theme:'theme-xmas',

		options:Object.freeze({
			theme:'theme-xmas',
			// up to four carollers at once
			players:4,
			ensemblePreset:'xmas-carol-choir',
			// the saved tempo, key and drums match the starting ensemble
			bpm:84,
			key:7,
			keyScale:'MAJOR_SCALE',
			harmonyMode:'global-key',
			drumkit:'sleigh-ride',
			backingTrack:true,
			metronome:false,
			quantise:true,
			// snowy MTV mode
			disco:true,
			mtvEffect:'butterchurn-frosty',
			mtvStrength:0.35
		}),

		people:Object.freeze({
			options:Object.freeze({
				noteParticleGraphics:NOTE_PARTICLE_GRAPHICS_CELEBRATION,
				noteParticleCelebrationGlyphs:Object.freeze(['❄️', '🔔', '⭐', '🎄', '🎁', '☃️'])
			}),
			// holly red, fir green, gold and frost
			hues:Object.freeze([355, 140, 45, 200])
		}),

		ambience:Object.freeze({
			label:'Falling snow',
			glyphs:Object.freeze(['❄', '❅', '❆', '•']),
			quantity:42
		}),

		keyboardSamples:Object.freeze([
			sample('sleigh-shake', 'Sleigh Bells', 'SLEIGH', `${XMAS_SAMPLES}sleigh-bells-shake.wav`),
			sample('sleigh-ride', 'Sleigh Bells Ride', 'RIDE', `${XMAS_SAMPLES}sleigh-bells-ride.wav`),
			sample('sleigh-roll', 'Sleigh Bells Roll', 'ROLL', `${XMAS_SAMPLES}sleigh-bells-roll.wav`),
			sample('church-peal', 'Church Bells', 'PEAL', `${XMAS_SAMPLES}church-bells-peal.wav`),
			sample('sleigh-high', 'Little Sleigh Bells', 'TINY', `${XMAS_SAMPLES}sleigh-bells-shake.wav`, { playbackRate:1.5 }),
			sample('sleigh-low', 'Big Sleigh Bells', 'BIG', `${XMAS_SAMPLES}sleigh-bells-shake.wav`, { playbackRate:0.75 }),
			sample('cracker', 'Christmas Cracker', 'POP', './assets/audio/fx/meme/pop_7e9Is8L.mp3'),
			sample('applause', 'Applause', 'CLAP', './assets/audio/fx/meme/applause-4.mp3'),
			sample('twinkle', 'Twinkle', 'TWINKLE', './assets/audio/fx/spells/magical-twinkle-242245.mp3'),
			sample('sparkle', 'Sparkle', 'SPARKLE', './assets/audio/fx/spells/magic-sparkle-190030.mp3'),
			...SOLFEGE.map(([name, playbackRate], index) => sample(
				`tubular-bell-${index + 1}`, `Tubular Bell ${name}`, name.toUpperCase(),
				`${XMAS_SAMPLES}tubular-bell.wav`, { playbackRate }
			)),
			...SOLFEGE.map(([name, playbackRate], index) => sample(
				`church-bell-${index + 1}`, `Church Bells ${name}`, `PEAL ${index + 1}`,
				`${XMAS_SAMPLES}church-bells-peal.wav`, { playbackRate:playbackRate * 0.75 }
			))
		])
	})
})

/** @returns {Object|null} the celebration with this id, or null for none */
export const getCelebration = id => typeof id === 'string' && Object.hasOwn(CELEBRATIONS, id) ? CELEBRATIONS[id] : null

/**
 * Combine settings so a celebration sits between the domain defaults and the
 * page's own settings: defaults < celebration < page. Only keys the defaults
 * know are taken from the page, as before.
 */
export const applyCelebrationOptions = (defaults = {}, pageOptions = {}) => {
	const onlyKnown = options => Object.fromEntries(Object.entries(options).filter(([key]) => Object.hasOwn(defaults, key)))
	const fromPage = onlyKnown(pageOptions)
	const celebration = getCelebration(fromPage.celebration ?? defaults.celebration)
	return { ...defaults, ...onlyKnown(celebration?.options ?? {}), ...fromPage }
}

/** Options for one player: shared festive options plus their own hue */
export const getCelebrationPersonOptions = (id, personIndex = 0) => {
	const people = getCelebration(id)?.people
	if (!people) return {}
	const hues = people.hues ?? []
	return {
		...people.options,
		...(hues.length ? { hue:hues[personIndex % hues.length] } : {})
	}
}

/**
 * Keyboard sample pads with the celebration's sounds first and the usual
 * sounds after them, keeping the same number of pads.
 */
export const getCelebrationKeyboardSamples = (id, defaults = []) => {
	const samples = getCelebration(id)?.keyboardSamples
	if (!samples?.length) return defaults
	return Object.freeze([...samples, ...defaults].slice(0, Math.max(defaults.length, samples.length)))
}
