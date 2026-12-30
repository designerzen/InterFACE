import { readFileSync } from 'node:fs'
import {
	convertHeadOrientationIntoNoteData,
	getPersonInputModeData,
	isStrumInputMode,
	normalisePersonInputMode,
	PERSON_INPUT_MODE_DATA,
	PERSON_INPUT_MODE_EYE_GAZE_FULL,
	PERSON_INPUT_MODE_EYE_GAZE_NOTES,
	PERSON_INPUT_MODE_EYEBROW_GATE,
	PERSON_INPUT_MODE_EYEBROW_OCTAVE,
	PERSON_INPUT_MODE_HEAD_PAN_NOTES,
	PERSON_INPUT_MODE_HEAD_STRUM,
	readFaceGateSignal
} from '../source/people/person.controls.js'
import {
	buildStrumStrings,
	createHeadStrumState,
	evaluateHeadStrum,
	flushHeadStrumQueue,
	resolveStrumStringCount,
	STRUM_STRING_COUNT_AUTO
} from '../source/people/head-strum.js'
import { createStrumLineData, drawStrumLines } from '../source/display/octave-indicator.js'
import { planPersonPerformance } from '../packages/photosynth/src/performance.js'
import { applyPerformanceEvents } from '../source/audio/instrumentMediators/performance-output.js'
import { Performer } from '../packages/photosynth/src/performer.js'
import { easeInSine } from '../source/maths/easing.js'
import { EMOJI_ANGRY, EMOJI_FROWNING, EMOJI_SMILING_BIG_GRIN } from '../source/models/emoji.js'

const personSource = readFileSync('source/people/person.js', 'utf8').replace(/\r\n/g, '\n')
const drawEmojiStart = personSource.indexOf('\tdrawEmojiText(')
const drawEmojiBody = personSource.slice(
	personSource.indexOf('{', drawEmojiStart) + 1,
	personSource.indexOf('\n\t}\n', drawEmojiStart)
)
const drawEmojiText = new Function(
	'display', 'textX', 'textY', 'pitch', 'yaw', 'roll', 'prediction', 'offsetY', 'easeInSine', 'HALF_PI', 'EMOJI_RADIUS',
	drawEmojiBody
)

describe('face input modes registry', () => {
	test('registers face-only variants including eye gaze, head pan, eyebrow controls and head strum', () => {
		const ids = PERSON_INPUT_MODE_DATA.map(mode => mode.id)
		expect(ids).toEqual([
			'head-roll-pitch',
			'head-pitch-roll',
			'head-strum',
			'eye-gaze-notes',
			'eye-gaze-full',
			'head-pan-notes',
			'eyebrow-octave',
			'eyebrow-gate'
		])
		expect(PERSON_INPUT_MODE_DATA.every(mode => mode.tracking.includes('face'))).toBe(true)
		expect(isStrumInputMode(PERSON_INPUT_MODE_HEAD_STRUM)).toBe(true)
		expect(isStrumInputMode('head-strum')).toBe(true)
		expect(isStrumInputMode(PERSON_INPUT_MODE_EYE_GAZE_NOTES)).toBe(false)
		expect(normalisePersonInputMode('eye-gaze-notes')).toBe(PERSON_INPUT_MODE_EYE_GAZE_NOTES)
	})

	test('maps eye horizontal gaze to notes and inverted vertical gaze to octave', () => {
		const gazeMode = getPersonInputModeData(PERSON_INPUT_MODE_EYE_GAZE_FULL)
		const leftDown = convertHeadOrientationIntoNoteData(
			{ eyesHorizontal: -0.8, eyesVertical: 0.8, isFacingRight: false, eyebrowExtents: 1 },
			{ ...gazeMode.options, octaveLow: 2, octaveHigh: 6 }
		)
		const rightUp = convertHeadOrientationIntoNoteData(
			{ eyesHorizontal: 0.8, eyesVertical: -0.8, isFacingRight: false, eyebrowExtents: 1 },
			{ ...gazeMode.options, octaveLow: 2, octaveHigh: 6 }
		)
		expect(leftDown.noteNumber).toBeLessThan(0)
		expect(rightUp.noteNumber).toBeGreaterThan(0)
		expect(rightUp.newOctave).toBeGreaterThan(leftDown.newOctave)
	})

	test('maps head turn (yaw) to notes and eyebrows to octave or gate', () => {
		const panMode = getPersonInputModeData(PERSON_INPUT_MODE_HEAD_PAN_NOTES)
		const panLeft = convertHeadOrientationIntoNoteData({ yaw: -0.9, pitch: 0 }, panMode.options)
		const panRight = convertHeadOrientationIntoNoteData({ yaw: 0.9, pitch: 0 }, panMode.options)
		expect(panLeft.noteNumber).toBeLessThan(0)
		expect(panRight.noteNumber).toBeGreaterThan(0)

		const browOctaveMode = getPersonInputModeData(PERSON_INPUT_MODE_EYEBROW_OCTAVE)
		const lowBrow = convertHeadOrientationIntoNoteData({ roll: 0, eyebrows: -0.9 }, { ...browOctaveMode.options, octaveLow: 2, octaveHigh: 6 })
		const highBrow = convertHeadOrientationIntoNoteData({ roll: 0, eyebrows: 0.9 }, { ...browOctaveMode.options, octaveLow: 2, octaveHigh: 6 })
		expect(highBrow.newOctave).toBeGreaterThan(lowBrow.newOctave)

		const browGateMode = getPersonInputModeData(PERSON_INPUT_MODE_EYEBROW_GATE)
		expect(browGateMode.usesMouthGate).toBe(false)
		expect(readFaceGateSignal({ mouthRatio: 0, eyebrowsRaisedBy: 0.75 }, browGateMode.options.gateController)).toBeCloseTo(0.75)
		expect(readFaceGateSignal({ mouthRatio: 0.9, eyebrowsRaisedBy: 0 }, browGateMode.options.gateController)).toBe(0)
	})
})

describe('head nod strum engine', () => {
	test('resolves 6 to 12 strings from instrument voices or explicit selection', () => {
		expect(resolveStrumStringCount(STRUM_STRING_COUNT_AUTO, 1)).toBe(6)
		expect(resolveStrumStringCount(STRUM_STRING_COUNT_AUTO, 3)).toBe(6)
		expect(resolveStrumStringCount(STRUM_STRING_COUNT_AUTO, 4)).toBe(8)
		expect(resolveStrumStringCount(STRUM_STRING_COUNT_AUTO, 5)).toBe(10)
		expect(resolveStrumStringCount(STRUM_STRING_COUNT_AUTO, 8)).toBe(12)
		expect(resolveStrumStringCount(7, 3)).toBe(7)
		expect(resolveStrumStringCount(2, 3)).toBe(6)
		expect(resolveStrumStringCount(20, 3)).toBe(12)
	})

	test('voices ascending guitar-like strings matching the facial expression mood', () => {
		const happy = buildStrumStrings({ rootNoteNumber: 48, emoticon: EMOJI_SMILING_BIG_GRIN, stringCount: 6 })
		const sad = buildStrumStrings({ rootNoteNumber: 48, emoticon: EMOJI_FROWNING, stringCount: 6 })
		const angry = buildStrumStrings({ rootNoteNumber: 48, emoticon: EMOJI_ANGRY, stringCount: 8 })

		expect(happy).toHaveLength(6)
		expect(angry).toHaveLength(8)
		for (let index = 1; index < happy.length; index++) {
			expect(happy[index].noteNumber).toBeGreaterThan(happy[index - 1].noteNumber)
		}
		expect(happy.map(s => s.noteNumber)).not.toEqual(sad.map(s => s.noteNumber))
		expect(sad.map(s => s.noteNumber)).not.toEqual(angry.slice(0, 6).map(s => s.noteNumber))
	})

	test('plucks strings as head travels up and down, scales velocity by nod speed, and lets strings ring', () => {
		const state = createHeadStrumState()
		const baseOptions = {
			headVerticalRangeDegrees: 90,
			headVerticalOffsetDegrees: 0,
			strumStrings: 6,
			strumRootController: 'tonic',
			strumQuantise: false,
			tonic: 0,
			octaveLow: 2,
			octaveHigh: 6,
			maximumAmplitude: 0.8
		}

		// First frame seeds position without firing phantom plucks (mouth closed)
		const seed = evaluateHeadStrum({
			prediction: { pitch: -1, mouthRatio: 0 },
			motion: { tracked: true, pitch: { speed: 0 } },
			emoticon: EMOJI_SMILING_BIG_GRIN,
			options: baseOptions,
			time: 100,
			state
		})
		expect(seed.events).toEqual([])
		expect(seed.hud.noteArc.visible).toBe(false)
		expect(seed.hud.sideRail.kind).toBe('strings')
		expect(seed.hud.sideRail.strings).toHaveLength(6)

		// Slow upward nod crosses lower strings gently
		const slowSweep = evaluateHeadStrum({
			prediction: { pitch: -0.2, mouthRatio: 0 },
			motion: { tracked: true, pitch: { speed: 0.15 } },
			emoticon: EMOJI_SMILING_BIG_GRIN,
			options: baseOptions,
			time: 200,
			state
		})
		expect(slowSweep.events.length).toBeGreaterThanOrEqual(2)
		expect(slowSweep.events.every(event => event.type === 'noteOn')).toBe(true)
		expect(slowSweep.events.map(event => event.stringIndex)).toEqual(
			[...slowSweep.events.map(event => event.stringIndex)].sort((a, b) => a - b)
		)

		// Fast downward nod re-plucks crossed strings in descending order with higher velocity
		const fastSweep = evaluateHeadStrum({
			prediction: { pitch: -1, mouthRatio: 0 },
			motion: { tracked: true, pitch: { speed: 1.8 } },
			emoticon: EMOJI_SMILING_BIG_GRIN,
			options: baseOptions,
			time: 320,
			state
		})
		expect(fastSweep.events.length).toBeGreaterThanOrEqual(2)
		expect(fastSweep.events[0].velocity).toBeGreaterThan(slowSweep.events[0].velocity)
		expect(fastSweep.events.some(event => event.type === 'retrigger')).toBe(true)
		// Strings ring without forced noteOff on idle frames
		const idle = evaluateHeadStrum({
			prediction: { pitch: -1, mouthRatio: 0 },
			motion: { tracked: true, pitch: { speed: 0 } },
			emoticon: EMOJI_SMILING_BIG_GRIN,
			options: baseOptions,
			time: 500,
			state
		})
		expect(idle.events).toEqual([])
		expect(idle.activeNoteNumbers.length).toBeGreaterThanOrEqual(2)
	})

	test('supports configurable root controllers (roll, yaw, eyesHorizontal)', () => {
		const makeRoot = (controller, prediction) => evaluateHeadStrum({
			prediction: { pitch: 0, ...prediction },
			options: { strumRootController: controller, strumStrings: 6, octaveLow: 2, octaveHigh: 6 },
			time: 100,
			state: createHeadStrumState()
		}).rootNoteNumber

		expect(makeRoot('roll', { headRollRadians: -Math.PI / 4 })).not.toBe(makeRoot('roll', { headRollRadians: Math.PI / 4 }))
		expect(makeRoot('yaw', { yaw: -0.9 })).not.toBe(makeRoot('yaw', { yaw: 0.9 }))
		expect(makeRoot('eyesHorizontal', { eyesHorizontal: -0.8 })).not.toBe(makeRoot('eyesHorizontal', { eyesHorizontal: 0.8 }))
	})

	test('queues plucks when strumQuantise is enabled with global quantise and flushes on beat', () => {
		const state = createHeadStrumState()
		const options = {
			headVerticalRangeDegrees: 90,
			headVerticalOffsetDegrees: 0,
			strumStrings: 6,
			strumQuantise: true
		}

		evaluateHeadStrum({ prediction: { pitch: -1 }, options, time: 100, state, quantiseActive: true })
		const queued = evaluateHeadStrum({ prediction: { pitch: 0.4 }, options, time: 180, state, quantiseActive: true })
		expect(queued.events).toEqual([])
		expect(queued.queuedCount).toBeGreaterThanOrEqual(3)

		const flushed = flushHeadStrumQueue(state, 250)
		expect(flushed.events.length).toBe(queued.queuedCount)
		expect(state.pendingPlucks).toHaveLength(0)
	})
})

describe('strum overhead HUD and performance routing', () => {
	test('hides note dots and draws strum strings on the right in Head Strum mode', () => {
		const sideRail = {
			kind: 'strings',
			cursor: 0.7,
			activeIndex: 4,
			direction: 1,
			strings: Array.from({ length: 6 }, (_, index) => ({
				index,
				noteNumber: 48 + index * 4,
				noteName: `C${3 + index}`,
				active: index === 4,
				ringing: index <= 4,
				energy: index === 4 ? 0.8 : 0
			}))
		}
		const person = {
			options: {},
			emoticon: '😀',
			emojiDetector: {},
			noteIndex: 3,
			quantityOfPlayableNotes: 12,
			headNoteRangeDegrees: 90,
			hsl: 'hsl(120, 80%, 50%)',
			inputHud: { noteArc: { visible: false }, sideRail },
			syncOperatingModePreview: jest.fn(),
			getMouthParticleOrigin: jest.fn(() => ({ x: 0, y: 0 }))
		}
		const display = {
			drawEmoticon: jest.fn(),
			drawOctaveIndicator: jest.fn(),
			drawStrumIndicator: jest.fn()
		}

		drawEmojiText.call(person, display, 100, 200, 1, 1, 0, {}, 39, easeInSine, Math.PI / 2, 54)

		// Dots removed: activeCircleIndex = -1, numberOfNotesInKey = 0
		expect(display.drawEmoticon.mock.lastCall[6]).toBe(-1)
		expect(display.drawEmoticon.mock.lastCall[7]).toBe(0)
		expect(display.drawOctaveIndicator).not.toHaveBeenCalled()
		expect(display.drawStrumIndicator).toHaveBeenCalledTimes(1)
		expect(display.drawStrumIndicator.mock.lastCall[2]).toBe(sideRail)
	})

	test('renders strum lines high-to-low with pick cursor and respects reduced motion', () => {
		const sideRail = {
			kind: 'strings',
			cursor: 1,
			strings: Array.from({ length: 6 }, (_, index) => ({
				index,
				noteNumber: 48 + index * 3,
				active: index === 5,
				ringing: true,
				energy: index === 5 ? 0.6 : 0
			}))
		}
		const data = createStrumLineData(100, 50, sideRail, { height: 60 })
		expect(data.lines).toHaveLength(6)
		expect(data.lines[0].index).toBe(5)
		expect(data.lines[5].index).toBe(0)
		expect(data.cursor.y).toBeCloseTo(data.lines[0].y)

		const makeContext = () => ({
			save: jest.fn(),
			restore: jest.fn(),
			beginPath: jest.fn(),
			moveTo: jest.fn(),
			lineTo: jest.fn(),
			quadraticCurveTo: jest.fn(),
			closePath: jest.fn(),
			stroke: jest.fn(),
			fill: jest.fn()
		})

		const animatedCtx = makeContext()
		drawStrumLines(animatedCtx, data, '#0ff', false)
		expect(animatedCtx.quadraticCurveTo).toHaveBeenCalled()

		const calmCtx = makeContext()
		drawStrumLines(calmCtx, data, '#0ff', true)
		expect(calmCtx.quadraticCurveTo).not.toHaveBeenCalled()
	})

	test('routes strum events with per-string voice indices to instruments and SDK Performer', () => {
		const person = {
			id: 'person-a',
			playerNumber: 0,
			options: { channel: 1 },
			noteVelocity: 0.7,
			isStrumInputMode: true,
			activeStrumNotes: [48, 52],
			frameInputEvents: [
				{ type: 'noteOn', note: 48, velocity: 0.6, voiceIndex: 0 },
				{ type: 'retrigger', note: 52, velocity: 0.75, voiceIndex: 1 }
			]
		}
		const plan = planPersonPerformance(person, { chord: true, time: 100 })
		expect(plan.events).toHaveLength(2)

		const instrument = { noteOn: jest.fn(), retrigger: jest.fn() }
		applyPerformanceEvents(instrument, plan.events, true)
		expect(instrument.noteOn).toHaveBeenCalledWith(48, 0.6, 0)
		expect(instrument.retrigger).toHaveBeenCalledWith(52, 0.75, 1)

		const performer = new Performer(0, { inputMode: 'head-strum', strumStrings: 6, headVerticalOffsetDegrees: 0 })
		const box = { xMin: 0.2, xMax: 0.6, yMin: 0.2, yMax: 0.6 }
		expect(performer.update({ pitch: -1, roll: 0, yaw: 0, mouthRatio: 0, box }, 100)).toEqual([])
		const strumEvents = performer.update({ pitch: 0.2, roll: 0, yaw: 0, mouthRatio: 0, box }, 180)
		expect(strumEvents.length).toBeGreaterThanOrEqual(2)
		expect(strumEvents.every(event => event.type === 'noteOn')).toBe(true)
	})

	test('exposes Input mode and strum controls in the per-player options panel markup', () => {
		const panelSource = readFileSync('source/dom/ui.panel-instruments.js', 'utf8')
		expect(panelSource).toContain('"inputMode"')
		expect(panelSource).toContain('"strumRootController"')
		expect(panelSource).toContain('"strumStrings"')
		expect(panelSource).toContain('"strumQuantise"')
	})
})
