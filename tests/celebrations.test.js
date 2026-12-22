import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
	CELEBRATIONS,
	applyCelebrationOptions,
	getCelebration,
	getCelebrationKeyboardSamples,
	getCelebrationPersonOptions
} from '../source/settings/celebrations.js'
import { AMBIENCE_CLASS, setupCelebration } from '../source/dom/ui.celebration-ambience.js'
import { featureCelebrationPresets } from '../source/dom/ui.panel-ensemble-presets.js'
import { MTV_MODES } from '../source/visual/visualiser-modes.js'
import { getPercussionPreset } from '../source/audio/synthesizers/percussion-presets.js'
import { DRUM_GROOVES } from '../source/timing/drum-patterns.js'
import { createDrumArranger } from '../source/timing/drum-arranger.js'
import { KEYBOARD_SAMPLE_ASSIGNMENTS } from '../source/hardware/keyboard/keyboard-performance.js'
import { NOTE_PARTICLE_GRAPHIC_OPTIONS } from '../source/settings/options.people.js'
import { presets } from '../static/assets/ensemble-presets.json'
import * as EMOJI from '../source/models/emoji.js'

const ROOT = join(__dirname, '..')
const instruments = new Set(require('../source/audio/general-midi-instruments.json').map(instrument => instrument.location.replace(/-mp3$/, '')))
const read = path => readFileSync(join(ROOT, path), 'utf8')
// served paths start with ./assets and live in static/ or source/
// and the sound font is copied into ./assets/audio/OpenGM24 from the open-gm package
const isServed = src => ['static', 'source'].some(folder => existsSync(join(ROOT, folder, src))) ||
	existsSync(join(ROOT, 'node_modules/open-gm', src.replace('./assets/audio/', '')))

describe('celebration options', () => {
	const defaults = { theme:'theme-friendly', players:1, bpm:90, celebration:'' }

	test('a page picks a celebration, whose options sit between the defaults and the page', () => {
		const options = applyCelebrationOptions(defaults, { celebration:'xmas', bpm:100, unknown:true })
		expect(options).toMatchObject({ celebration:'xmas', theme:'theme-xmas', players:4, bpm:100 })
		expect(options).not.toHaveProperty('unknown')
		expect(options).not.toHaveProperty('mtvEffect')
	})

	test('no celebration or an unknown one leaves the options alone', () => {
		expect(applyCelebrationOptions(defaults, { players:2 })).toEqual({ ...defaults, players:2 })
		expect(applyCelebrationOptions(defaults, { celebration:'toString' })).toEqual({ ...defaults, celebration:'toString' })
		expect(getCelebration('constructor')).toBeNull()
	})

	test('players get festive particles and a hue each, cycling past the last', () => {
		const first = getCelebrationPersonOptions('xmas', 0)
		expect(first.noteParticleGraphics).toBe('celebration')
		expect(first.noteParticleCelebrationGlyphs).toContain('❄️')
		const hues = CELEBRATIONS.xmas.people.hues
		expect(getCelebrationPersonOptions('xmas', hues.length).hue).toBe(first.hue)
		expect(getCelebrationPersonOptions('', 0)).toEqual({})
		expect(NOTE_PARTICLE_GRAPHIC_OPTIONS.map(([value]) => value)).toContain(first.noteParticleGraphics)
	})

	test('keyboard samples come first and keep the usual number of pads', () => {
		const samples = getCelebrationKeyboardSamples('xmas', KEYBOARD_SAMPLE_ASSIGNMENTS)
		expect(samples).toHaveLength(KEYBOARD_SAMPLE_ASSIGNMENTS.length)
		expect(samples[0].id).toBe('sleigh-shake')
		expect(getCelebrationKeyboardSamples('', KEYBOARD_SAMPLE_ASSIGNMENTS)).toBe(KEYBOARD_SAMPLE_ASSIGNMENTS)
	})
})

describe.each(Object.values(CELEBRATIONS).map(celebration => [celebration.id, celebration]))('%s celebration', (id, celebration) => {
	test('has a page, a theme in the selector and stylesheet, and matching options', () => {
		expect(read(`source/${id}.pug`)).toMatch(new RegExp(`celebration:'${id}'`))
		expect(existsSync(join(ROOT, `source/assets/styles/themes/${celebration.theme}.scss`))).toBe(true)
		expect(read('source/partials/theme-selector.pug')).toContain(`value="${celebration.theme}"`)
		expect(read('source/index.scss')).toContain(`themes/${celebration.theme}.scss`)
		expect(celebration.options.theme).toBe(celebration.theme)
		expect(celebration.options.players).toBeLessThanOrEqual(4)
	})

	test('is built, linked and has a season with a page', () => {
		expect(JSON.parse(read('package.json')).targets.web.source).toContain(`source/${id}.pug`)
		expect(read('source/locations.pug')).toContain(`href="./${id}.pug"`)
		expect(read('source/sitemap.pug')).toContain(`href="./${id}.pug"`)
		expect(celebration.page).toBe(`${id}.html`)
		expect(celebration.season.date).toBeDefined()
	})

	test('starts on one of its own ensembles, each playable for one to four people', () => {
		const own = presets.filter(preset => preset.celebration === id)
		expect(own.map(preset => preset.id)).toContain(celebration.options.ensemblePreset)
		for (const preset of own) {
			for (const quantity of ['1', '2', '3', '4']) {
				expect(preset.voicings[quantity]).toHaveLength(Number(quantity))
				for (const instrument of preset.voicings[quantity]) expect(instruments).toContain(instrument)
			}
			const pattern = getPercussionPreset(preset.percussion?.pattern)
			if (preset.percussion?.pattern) expect(DRUM_GROOVES[pattern.groove]).toBeDefined()
		}
	})

	test('has its own instructions and face challenges, using faces the camera can find', () => {
		const detectable = new Set(Object.values(EMOJI).filter(value => typeof value === 'string'))
		const instructions = JSON.parse(read(`static/locales/en/instructions-${id}.json`))
		const directions = JSON.parse(read(`static/locales/en/directions-${id}.json`))
		for (const advanced of [false, true]) {
			const lines = instructions[advanced ? 'advanced' : 'basic'].default
			expect(lines.length).toBeGreaterThan(5)
			for (const line of lines) expect(line).toEqual(expect.any(String))
			const challenges = directions[advanced ? 'advanced' : 'basic'].default
			expect(challenges.length).toBeGreaterThan(2)
			for (const challenge of challenges) expect(Object.keys(directions.groups)).toContain(challenge.expects.group)
		}
		for (const entries of Object.values(directions.groups)) {
			for (const { emoji } of entries) expect([...detectable]).toContain(emoji)
		}
	})

	test('its drums, MTV effect and samples exist', () => {
		const { drumkit, mtvEffect } = celebration.options
		if (drumkit) expect(DRUM_GROOVES[getPercussionPreset(drumkit)?.groove]).toBeDefined()
		if (mtvEffect) expect(MTV_MODES.map(mode => mode.id)).toContain(mtvEffect)
		for (const sample of celebration.keyboardSamples ?? []) {
			expect(isServed(sample.src)).toBe(true)
			expect(sample.label).toEqual(expect.any(String))
		}
	})
})

test('Silent Night rocks quietly in 6/8, two groups of three eighth notes, without fills', () => {
	const { tempo, percussion } = presets.find(preset => preset.id === 'xmas-silent-night')
	const { groove, seed, intent, phraseBars, stepsPerBar } = getPercussionPreset(percussion.pattern)
	const arranger = createDrumArranger({ groove, seed, intent, phraseBars, stepsPerBar, bpm:tempo.bpm })
	expect(percussion.meter).toEqual([6, 8])
	expect(arranger.getStepsPerBar()).toBe(6)
	expect(arranger.getStepDuration()).toBeCloseTo(60 / tempo.bpm / 2)
	for (let step = 0; step < 6 * 16; step++) {
		const parts = arranger.next({ bpm:tempo.bpm })
		expect(parts.snare).toBeFalsy()
		expect(parts.kick > 0).toBe(step % 3 === 0)
		expect(parts.kick).toBeLessThan(100)
	}
})

test('the ensemble panel lists the celebration ensembles first', () => {
	const ordered = featureCelebrationPresets(presets, 'xmas')
	const own = presets.filter(preset => preset.celebration === 'xmas')
	expect(ordered.slice(0, own.length)).toEqual(own)
	expect(ordered).toHaveLength(presets.length)
	expect(featureCelebrationPresets(presets, '')).toBe(presets)
})

describe('celebration ambience', () => {
	beforeEach(() => {
		document.body.className = 'theme-friendly celebration-old'
		document.body.innerHTML = '<div id="stage"></div>'
	})

	test('dresses the page and adds hidden, decorative falling glyphs', () => {
		const result = setupCelebration('xmas', { random:() => 0.5 })
		expect(document.body.classList).toContain('celebration-xmas')
		expect(document.body.classList).not.toContain('celebration-old')
		expect(document.body.classList).toContain('theme-friendly')
		const layer = document.querySelector(`#stage > .${AMBIENCE_CLASS}`)
		expect(layer).toBe(result.ambience.element)
		expect(layer.getAttribute('aria-hidden')).toBe('true')
		expect(layer.children).toHaveLength(CELEBRATIONS.xmas.ambience.quantity)
		expect(layer.firstElementChild.style.getPropertyValue('--x')).toBe('0.500')
		result.ambience.setVisible(false)
		expect(layer.hidden).toBe(true)
	})

	test('hearts can float up instead of falling', () => {
		expect(setupCelebration('valentines').ambience.element.classList).toContain('is-rising')
		expect(setupCelebration('xmas').ambience.element.classList).not.toContain('is-rising')
	})

	test('switching celebration off removes the class and the glyphs', () => {
		setupCelebration('xmas')
		expect(setupCelebration('')).toBeNull()
		expect(document.body.className).toBe('theme-friendly')
		expect(document.querySelector(`.${AMBIENCE_CLASS}`)).toBeNull()
	})
})

describe('Let It Snow flakes', () => {
	const { setupMTVSnow } = require('../source/dom/ui.celebration-ambience.js')
	const fixture = values => {
		document.body.innerHTML = '<div id="stage"></div>'
		const listeners = []
		const state = { get:key => values[key], addEventListener:fn => listeners.push(fn) }
		const sync = setupMTVSnow(state)
		return { values, sync, notify:key => listeners.forEach(fn => fn(key)), layers:() => document.querySelectorAll('#stage > .celebration-ambience').length }
	}
	test('flakes appear only while the effect is on', () => {
		const f = fixture({ disco:false, mtvEffect:'snow' })
		expect(f.layers()).toBe(0)
		f.values.disco = true; f.notify('disco')
		expect(f.layers()).toBe(1)
		f.values.mtvEffect = 'fire'; f.notify('mtvEffect')
		expect(f.layers()).toBe(0)
	})
	test('a celebration\'s own snow is not doubled', () => {
		document.body.innerHTML = '<div id="stage"><div class="celebration-ambience"></div></div>'
		const state = { get:key => ({ disco:true, mtvEffect:'snow' })[key], addEventListener:() => {} }
		setupMTVSnow(state)
		expect(document.querySelectorAll('#stage > .celebration-ambience').length).toBe(1)
	})
})
