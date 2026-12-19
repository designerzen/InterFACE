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
 * - a page in source/<id>.pug that extends index.pug, listed in package.json's web targets
 *
 * Fields:
 * - season: when it can be played, see settings/celebration-calendar.js
 * - page: where its edition lives, relative to the site root
 * - options: app settings this celebration starts with (the page can still override them)
 * - people: options given to every player, and a hue per player
 * - ambience: glyphs that drift across the screen behind the players
 * - keyboardSamples: sounds for the keyboard's sample mode, filling the first pads
 */
import { NOTE_PARTICLE_GRAPHICS_CELEBRATION } from './options.people.js'

export const CELEBRATION_CLASS_PREFIX = 'celebration-'

const FX = './assets/audio/fx/'
const XMAS_SAMPLES = `${FX}celebrations/xmas/`
const MEME = `${FX}meme/`
const SPELLS = `${FX}spells/`

const sample = (id, label, symbol, src, extra = {}) => Object.freeze({ id, label, symbol, src, interrupt:'self', ...extra })

// Just-intonation major scale, so the bells ring sweetly together
const SOLFEGE = Object.freeze([
	['Do', 1], ['Re', 9 / 8], ['Mi', 5 / 4], ['Fa', 4 / 3],
	['So', 3 / 2], ['La', 5 / 3], ['Ti', 15 / 8], ['High Do', 2]
])

const SOUND_FONT = './assets/audio/OpenGM24/'
const NOTE_NAMES = Object.freeze({ G:'G', A:'A', B:'B', C:'C', D:'D', E:'E', Gb:'F♯' })

/**
 * Pads that each play one recorded note of a General MIDI instrument,
 * so the keyboard can ring real bells rather than pitch shifted ones
 * @param {String} instrument folder name such as tubular_bells
 * @param {Array<String>} notes file names without extension, such as Gb5
 */
const recordedPads = (instrument, label, notes) => notes.map((note, index) => sample(
	`${instrument}-${index + 1}`, `${label} ${NOTE_NAMES[note.replace(/\d+$/, '')]}${note.match(/\d+$/)[0]}`,
	`${NOTE_NAMES[note.replace(/\d+$/, '')]}${note.match(/\d+$/)[0]}`, `${SOUND_FONT}${instrument}-mp3/${note}.mp3`
))

/**
 * Eight pads playing one sound up a just major scale
 * @param {Number} baseRate playback rate of the lowest pad
 */
const tunedPads = (id, label, symbol, src, baseRate = 1) => SOLFEGE.map(([name, playbackRate], index) => sample(
	`${id}-${index + 1}`, `${label} ${name}`, `${symbol} ${index + 1}`, src, { playbackRate:playbackRate * baseRate }
))

export const CELEBRATIONS = Object.freeze({

	xmas:Object.freeze({
		id:'xmas',
		title:'Christmas',
		icon:'🎄',
		theme:'theme-xmas',
		page:'xmas.html',
		// Advent to Twelfth Night: 1 December to 6 January
		season:Object.freeze({ date:Object.freeze({ month:12, day:25 }), opensBefore:24, closesAfter:12 }),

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
			// real recorded bells from the sound font, in G major to suit the carols
			...recordedPads('tubular_bells', 'Tubular Bell', ['G4', 'A4', 'B4', 'C5', 'D5', 'E5', 'Gb5', 'G5']),
			...recordedPads('tinkle_bell', 'Tinkle Bell', ['G5', 'A5', 'B5', 'C6', 'D6', 'E6', 'Gb6', 'G6'])
		])
	}),

	valentines:Object.freeze({
		id:'valentines',
		title:"Valentine's Day",
		icon:'💘',
		theme:'theme-valentines',
		page:'valentines.html',
		// the week up to 14 February
		season:Object.freeze({ date:Object.freeze({ month:2, day:14 }), opensBefore:7, closesAfter:0 }),

		options:Object.freeze({
			theme:'theme-valentines',
			// made for two, with room for friends
			players:2,
			ensemblePreset:'valentines-slow-dance',
			bpm:92,
			key:5,
			keyScale:'MAJOR_SCALE',
			harmonyMode:'global-key',
			drumkit:'bossa-nova',
			backingTrack:true,
			metronome:false,
			quantise:true,
			disco:true,
			mtvEffect:'butterchurn-soft-light',
			mtvStrength:0.3
		}),

		people:Object.freeze({
			options:Object.freeze({
				noteParticleGraphics:NOTE_PARTICLE_GRAPHICS_CELEBRATION,
				noteParticleCelebrationGlyphs:Object.freeze(['💖', '💘', '💌', '🌹', '💋', '💕'])
			}),
			// rose, scarlet, orchid and coral
			hues:Object.freeze([340, 0, 310, 15])
		}),

		ambience:Object.freeze({
			label:'Floating hearts',
			glyphs:Object.freeze(['♥', '❤', '♡', '•']),
			quantity:30,
			direction:'rise'
		}),

		keyboardSamples:Object.freeze([
			sample('valentines-twinkle', 'Twinkle', 'TWINKLE', `${SPELLS}magical-twinkle-242245.mp3`),
			sample('valentines-sparkle', 'Sparkle', 'SPARKLE', `${SPELLS}magic-sparkle-190030.mp3`),
			sample('valentines-swoon', 'Swoon', 'WOW', `${MEME}anime-wow-sound-effect.mp3`),
			sample('valentines-kiss', 'Kiss', 'KISS', `${MEME}pop_7e9Is8L.mp3`, { playbackRate:1.6 }),
			sample('valentines-shine', 'Shine', 'SHINE', `${SPELLS}shine-magic-sound-4-sounds-190258.mp3`),
			sample('valentines-spell', 'Love Spell', 'SPELL', `${SPELLS}enchanted-spell-casting-229208.mp3`),
			sample('valentines-applause', 'Applause', 'CLAP', `${MEME}applause-4.mp3`),
			sample('valentines-heartbreak', 'Heartbreak', 'SAD', `${MEME}freesound_community-wah-wah-sad-trombone-6347.mp3`),
			...tunedPads('music-box', 'Music Box', 'BOX', `${SPELLS}symponium-disc-player-played-with-a-fingernail-32926.mp3`),
			...tunedPads('love-mallet', 'Chime', 'CHIME', `${SPELLS}magic-mallet-6262.mp3`, 0.75)
		])
	}),

	easter:Object.freeze({
		id:'easter',
		title:'Easter',
		icon:'🐣',
		theme:'theme-easter',
		page:'easter.html',
		// Palm Sunday to Easter Monday
		season:Object.freeze({ date:Object.freeze({ easter:0 }), opensBefore:7, closesAfter:1 }),

		options:Object.freeze({
			theme:'theme-easter',
			players:4,
			ensemblePreset:'easter-hallelujah',
			bpm:92,
			key:2,
			keyScale:'MAJOR_SCALE',
			harmonyMode:'global-key',
			drumkit:'baroque-counterpoint',
			backingTrack:true,
			metronome:false,
			quantise:true,
			disco:true,
			mtvEffect:'butterchurn-color',
			mtvStrength:0.3
		}),

		people:Object.freeze({
			options:Object.freeze({
				noteParticleGraphics:NOTE_PARTICLE_GRAPHICS_CELEBRATION,
				noteParticleCelebrationGlyphs:Object.freeze(['🐣', '🥚', '🐰', '🌷', '🌼', '🍫'])
			}),
			// primrose, lilac, spring green and sky
			hues:Object.freeze([50, 275, 120, 195])
		}),

		ambience:Object.freeze({
			label:'Drifting blossom',
			glyphs:Object.freeze(['✿', '❀', '🌸', '•']),
			quantity:36
		}),

		keyboardSamples:Object.freeze([
			sample('easter-crack', 'Egg Crack', 'CRACK', `${MEME}pop_7e9Is8L.mp3`, { playbackRate:0.8 }),
			sample('easter-hatch', 'Hatch', 'HATCH', `${MEME}pop_7e9Is8L.mp3`, { playbackRate:1.4 }),
			sample('easter-twinkle', 'Twinkle', 'TWINKLE', `${SPELLS}magical-twinkle-242245.mp3`),
			sample('easter-sparkle', 'Sparkle', 'SPARKLE', `${SPELLS}magic-sparkle-190030.mp3`),
			sample('easter-flutter', 'Flutter', 'FLUTTER', `${SPELLS}particles-143023.mp3`),
			sample('easter-found', 'Found One!', 'WOW', `${MEME}anime-wow-sound-effect.mp3`),
			sample('easter-good', 'Good', 'GOOD', `${MEME}freesound_community-good-6081.mp3`),
			sample('easter-applause', 'Applause', 'CLAP', `${MEME}applause-4.mp3`),
			...tunedPads('easter-chime', 'Chime', 'CHIME', `${SPELLS}magic-mallet-6262.mp3`),
			...tunedPads('easter-bell', 'Church Bells', 'PEAL', `${XMAS_SAMPLES}church-bells-peal.wav`)
		])
	}),

	halloween:Object.freeze({
		id:'halloween',
		title:'Halloween',
		icon:'🎃',
		theme:'theme-halloween',
		page:'halloween.html',
		// a fortnight of frights up to All Saints' Day
		season:Object.freeze({ date:Object.freeze({ month:10, day:31 }), opensBefore:13, closesAfter:1 }),

		options:Object.freeze({
			theme:'theme-halloween',
			players:4,
			ensemblePreset:'halloween-haunted-house',
			bpm:104,
			key:2,
			keyScale:'HARMONIC_MINOR_SCALE',
			harmonyMode:'global-key',
			drumkit:'synthwave',
			backingTrack:true,
			metronome:false,
			quantise:true,
			disco:true,
			mtvEffect:'butterchurn-difference',
			mtvStrength:0.3
		}),

		people:Object.freeze({
			options:Object.freeze({
				noteParticleGraphics:NOTE_PARTICLE_GRAPHICS_CELEBRATION,
				noteParticleCelebrationGlyphs:Object.freeze(['🎃', '👻', '🦇', '🕷️', '💀', '🍬'])
			}),
			// pumpkin, witch purple, slime and ghostly blue
			hues:Object.freeze([28, 275, 90, 190])
		}),

		ambience:Object.freeze({
			label:'Falling leaves and bats',
			glyphs:Object.freeze(['🍂', '🍁', '🦇', '•']),
			quantity:24
		}),

		keyboardSamples:Object.freeze([
			sample('halloween-spooky', 'Spooky Magic', 'SPOOKY', `${SPELLS}spookymagic-7050.mp3`),
			sample('halloween-curse', 'Curse', 'CURSE', `${SPELLS}magic-spell-cast-sound-effect-224173.mp3`),
			sample('halloween-fireball', 'Fireball', 'FIRE', `${SPELLS}whoosh-fire-cast-243100.mp3`),
			sample('halloween-boo', 'Boo!', 'BOO', `${MEME}anime-wow-sound-effect.mp3`, { playbackRate:0.6 }),
			sample('halloween-thud', 'Coffin Lid', 'THUD', `${MEME}dragon-studio-thud-sound-effect-405470.mp3`),
			sample('halloween-oof', 'Zombie', 'OOF', `${MEME}roblox-death-sound_1.mp3`, { playbackRate:0.7 }),
			sample('halloween-trombone', 'Sad Ghost', 'SAD', `${MEME}freesound_community-wah-wah-sad-trombone-6347.mp3`, { playbackRate:0.8 }),
			sample('halloween-rimshot', 'Bad Joke', 'TSS', `${MEME}ba-dum-tss_87uziQL.mp3`),
			// a slow toll from the haunted belfry
			...tunedPads('halloween-toll', 'Toll', 'TOLL', `${XMAS_SAMPLES}church-bells-peal.wav`, 0.5),
			...tunedPads('halloween-bones', 'Bones', 'BONES', `${SPELLS}magic-mallet-6262.mp3`, 0.6)
		])
	}),

	newyear:Object.freeze({
		id:'newyear',
		title:'New Year',
		icon:'🎆',
		theme:'theme-newyear',
		page:'newyear.html',
		// 27 December to 2 January
		season:Object.freeze({ date:Object.freeze({ month:1, day:1 }), opensBefore:5, closesAfter:1 }),

		options:Object.freeze({
			theme:'theme-newyear',
			players:4,
			ensemblePreset:'newyear-countdown',
			bpm:124,
			key:9,
			keyScale:'NATURAL_MINOR_SCALE',
			harmonyMode:'global-key',
			drumkit:'disco-house',
			backingTrack:true,
			metronome:false,
			quantise:true,
			disco:true,
			mtvEffect:'butterchurn-hard-light',
			mtvStrength:0.3
		}),

		people:Object.freeze({
			options:Object.freeze({
				noteParticleGraphics:NOTE_PARTICLE_GRAPHICS_CELEBRATION,
				noteParticleCelebrationGlyphs:Object.freeze(['🎆', '🎇', '🥂', '🎉', '✨', '🕛'])
			}),
			// gold, midnight, magenta and teal
			hues:Object.freeze([45, 225, 305, 170])
		}),

		ambience:Object.freeze({
			label:'Confetti',
			glyphs:Object.freeze(['✦', '✧', '●', '▲', '■']),
			quantity:48
		}),

		keyboardSamples:Object.freeze([
			sample('newyear-horn', 'Party Horn', 'HORN', `${MEME}dragon-studio-air-horn-sound-effect-372453.mp3`),
			sample('newyear-cork', 'Champagne Cork', 'CORK', `${MEME}pop_7e9Is8L.mp3`, { playbackRate:0.7 }),
			sample('newyear-rocket', 'Rocket', 'ROCKET', `${SPELLS}whoosh-fire-cast-243100.mp3`),
			sample('newyear-fizz', 'Fizz', 'FIZZ', `${SPELLS}particles-143023.mp3`),
			sample('newyear-sparkler', 'Sparkler', 'SPARKLE', `${SPELLS}magic-sparkle-190030.mp3`),
			sample('newyear-applause', 'Cheers', 'CLAP', `${MEME}applause-4.mp3`),
			sample('newyear-rimshot', 'Ba Dum Tss', 'TSS', `${MEME}ba-dum-tss_87uziQL.mp3`),
			sample('newyear-wow', 'Wow', 'WOW', `${MEME}anime-wow-sound-effect.mp3`),
			// the bells at midnight
			...tunedPads('newyear-bell', 'Midnight Bells', 'PEAL', `${XMAS_SAMPLES}church-bells-peal.wav`),
			...tunedPads('newyear-chime', 'Clock Chime', 'CHIME', `${XMAS_SAMPLES}tubular-bell.wav`, 0.5)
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
