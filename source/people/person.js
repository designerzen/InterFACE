import EyeInstrumentGesture from './eye-instrument-gesture.js'
import { findMIDIOutput, getMIDIOutputs } from '../audio/midi/midi-ports.js'
import { updateStereoPan, forgetStereoPan } from './stereo-pan.js'
import { getPersonInstrumentChoices, choosePersonInstrument } from './person-instrument-choices.js'
import { eyebrowStyleOptions } from '../visual/eyebrow-styles.js'
import PersonEyebrowEffects, { bendEyebrowInstrument } from '../audio/effects/person-eyebrows.js'
import PersonDirections from './person-directions.js'
import { getLipVolume, getLipCurvePosition, normaliseLipOptions, normaliseMouthDynamicsOverride, normaliseLipRangeOverride, resolveLipSetting, formatLipSetting, getMouthDynamicsPresetId, LIP_SENSITIVITY_INHERIT } from './lip-sensitivity.js'
/**
 * each person in the app has their own instrument and face
 * and each has a unique input mechanism based on the options 
 * specified.
 * 
 * By default the yaw and picth control the 
 * This can be set to the eyes left and right for 
 * 
 * 
  DADSHR :
  Delay | Attack | Decay | Sustain | Release
  +----------------------------------------+
  |               XXX                      |
  |              XX XX                     |
  |             XX   XX                    |
  |            XX     XXX                  |
  |           XX        XXXXXXXXXXX        |
  |          XX                   XX       |
  |         XX                     XXX     |  Amplitude
  |        XX                        XX    |
  |       XX                          XX   |
  |      XX                            X   |
  |     XX                             XX  |
  |    XX                               XX |
  |   XX                                 XX|
  |XXX                                    XX
  XX---------------------------------------X
  Start                    |HOLD| Stop
 * 
 *  */ 
  
import { 
	EYE_COLOURS,
	DEFAULT_PERSON_OPTIONS,
	DEFAULT_PEOPLE_OPTIONS,
	DEFAULT_VOICE_OPTIONS,
	NOTE_PARTICLE_GRAPHICS_AMPLITUDE_MUSIC,
	PLAY_MODE_AUTO,
	normalisePlayModeOption,
	normalisePointsOverride,
	resolvePointsEnabled,
	NAMES,
	IDENTIFIERS
} from '../settings/options.people.js'

import { rescale, lerp, clamp, range, rangeRounded, HALF_PI } from "../maths/maths.js"
import { easeInSine, easeOutSine , easeInCubic, easeOutCubic, linear, easeOutQuad, easeInQuad} from "../maths/easing.js"

// all the different instruments come through the instrument factory!
import MIDIInstrument from '../audio/instruments/instrument.midi.js'

// default instruments
import { 
	INSTRUMENT_TYPE_SOUNDFONT,
	INSTRUMENT_TYPE_OSCILLATOR, 
	INSTRUMENT_TYPE_MIDI, 
	INSTRUMENT_TYPE_CHORD,
	INSTRUMENT_TYPE_COMPOSITE,
	INSTRUMENT_TYPE_FM,
	normalisePersonInstrumentType
} from '../audio/instrument-list.js'

import InstrumentManager from '../audio/instrument-manager.js'
// import INSTRUMENT_LIST from '../assets/audio/instrument-list.json'

// Notes, scales and keys
import { createKey } from '../audio/tuning/keys.js'
import { 
	convertNoteNameToMIDINoteNumber, 
	getNoteText, chooseNoteNameUsingPercentage as getNoteNameFromPercentage, getNoteSound, getFriendlyNoteName, 
	NOTES_ALPHABETICAL, 
	GENERAL_MIDI_BY_NAME,
	getNoteSoundFromNumber,
	NOTES_BLACK,
	NOTES_WHITE,
	MIDI_NOTE_NAMES,
	MIDI_NOTE_FRIENDLY_NAMES
} from '../audio/tuning/notes.js'
import { 
	getGeneralMIDIInstrumentFolders, getInstrumentTitle, 
	getRandomBasslinePresetIndex, getRandomBeatsPresetIndex, getRandomHarmonicLeadPresetIndex, getRandomLeadPresetIndex 
} from '../audio/sound-font-instruments.js'
import { GENERAL_MIDI_INSTRUMENT_LIST } from "../audio/midi/general-midi.constants.js"
import { sendGuardedMIDIOutput, stopActiveMIDIOutputNotes } from '../audio/midi/midi-echo-guard.js'
import { WebMidi } from "webmidi"

import { 
	convertHeadOrientationIntoNoteData, 
	getPersonInputModeData,
	isStrumInputMode,
	normalisePersonInputMode,
	readFaceGateSignal
} from './person.controls.js'
import {
	flushHeadStrumQueue,
	normaliseStrumRootController,
	normaliseStrumStringsOption
} from './head-strum.js'
import {
	exportPersonQueryOptions,
	getPersonQueryOptionMap,
	getPersonQueryOptions,
	getPersonQueryPrefixes
} from './person.query.js'

import { ParamaterRecorder } from '../parameter-recorder.js'

// UI
import { addInteractivityToInstrumentPanel, createDraggablePanel, formatInstrumentDefaultPlayModeLabel, hideExistingInstruments, hidePersonalControlPanel, populateInstrumentPanel, showPersonalControlPanel } from "../dom/ui.panel-instruments.js"
import { drawMousePressure } from '../dom/mouse-pressure.js'
import { getNoteFeedbackColour, NOTE_FEEDBACK_MAX_OPACITY } from '../settings/palette.js'

// Models
import { EmojiDetector } from '../models/emoji-detection.js'
import { MAX_CHORD_VOICE_COUNT } from '../models/emoji-to-music.js'
import { getVoicesPerPerson } from '../audio/voice-engine-options.js'
import { EMOJI_CAT_KISSING, EMOJI_KISS, EMOJI_KISS_EYES_CLOSED, EMOJI_KISS_EYES_CLOSED_EYEBROWS_RAISED, EMOJI_KISSING_WINK, EMOJI_MASK, EMOJI_NEUTRAL, isKissingEmoji, normaliseEmojiMood } from '../models/emoji.js'

import { createInstrumentFromData } from '../audio/instrument-factory.js'
import { drawNotation } from '../audio/notation.js'
import { 
	configurePersonKey,
	configurePersonByOperatingMode,
	getPersonOperatingMode,
	normalisePersonOperatingMode,
	PERSON_TYPE_ARPEGGIO, 
	PERSON_TYPE_ARPEGGIO_CIRCLE_OF_FIFTHS, 
	PERSON_TYPE_CHROMATIC, 
	PERSON_TYPE_DATA, 
	PERSON_TYPE_HARP,
	PERSON_TYPE_HARP_CIRCLE_OF_FIFTHS,
	PERSON_TYPE_SINGLE_NOTE,
	PERSON_TYPE_SINGLE_NOTE_CIRCLE_OF_FIFTHS,
	PERSON_TYPE_STRUM,
	PERSON_TYPE_STRUM_CIRCLE_OF_FIFTHS,
	PERSON_TYPE_SYMPATHETIC_SYNTH_CIRCLE_OF_FIFTHS 
} from "./person.presets.js"
import { getOperatingModeIconSVG } from "./operating-mode-icons.js"

import { STATE_INSTRUMENT_SILENT, STATE_INSTRUMENT_ATTACK, STATE_INSTRUMENT_SUSTAIN, STATE_INSTRUMENT_PITCH_BEND, STATE_INSTRUMENT_DECAY, STATE_INSTRUMENT_RELEASE } from './person-states.js'

import PersonEvent, {
	// Dispatched events that each person creates
	EVENT_EMOTION_CHANGED, EVENT_INSTRUMENT_CHANGED, EVENT_INSTRUMENT_LOADING, EVENT_USER_MODE_CHANGED, EVENT_PERSON_OPTIONS_CHANGED, EVENT_PERSON_BORN, EVENT_PERSON_DEAD,
	  EVENT_EMOTION_UNLOCKED,
} from './person-event.js'
import PersonalProgress from './person-progress.js'
import { getRecentAchievementLabel, PERSON_TEXT_CHANGE_INSTRUMENT, PERSON_TEXT_SWITCH_INSTRUMENT } from './person-text.js'
import {
	DEFAULT_HEAD_VERTICAL_RANGE_DEGREES,
	getHeadNoteIndex,
	HEAD_NOTE_RANGE_INHERIT,
	HEAD_VERTICAL_RANGE_INHERIT,
	normaliseHeadNoteRangeDegrees,
	normaliseHeadNoteRangeOverride,
	normaliseHeadVerticalOffsetDegrees,
	normaliseHeadVerticalRangeDegrees,
	normaliseHeadVerticalRangeOverride,
	resolveHeadNoteRangeDegrees,
	resolveHeadVerticalRangeDegrees
} from './head-note-range.js'
import PersonActivity from './person-activity.js'
import PersonMotion from './person-motion.js'
import HeadPoseTracker from './head-pose-filter.js'

export {
	PERSON_TYPE_ARPEGGIO,
	PERSON_TYPE_ARPEGGIO_CIRCLE_OF_FIFTHS,
	PERSON_TYPE_CHROMATIC,
	PERSON_TYPE_HARP,
	PERSON_TYPE_HARP_CIRCLE_OF_FIFTHS,
	PERSON_TYPE_SINGLE_NOTE,
	PERSON_TYPE_SINGLE_NOTE_CIRCLE_OF_FIFTHS,
	PERSON_TYPE_STRUM,
	PERSON_TYPE_STRUM_CIRCLE_OF_FIFTHS,
	PERSON_TYPE_SYMPATHETIC_SYNTH_CIRCLE_OF_FIFTHS
} from "./person.presets.js"

export {
	EVENT_EMOTION_CHANGED,
	EVENT_EMOTION_UNLOCKED,
	EVENT_INSTRUMENT_CHANGED,
	EVENT_INSTRUMENT_LOADING,
	EVENT_PERSON_OPTIONS_CHANGED,
	EVENT_PERSON_BORN,
	EVENT_PERSON_DEAD,
	EVENT_USER_MODE_CHANGED
} from './person-event.js'

// used to deliminiate the URL player seperator...
// you want something that doesn't encode, but that also
// won't ruin any filenames or numbers
// # and ? are taken by the protocol
// ~ doesn't work and cuts off te var when parsed
const EXPORT_DELIMITER = ","
const MIDI_ROUTING_AUTO = "auto"
const MIDI_ROUTING_ALL = "all"
const NOTE_SEQUENCE_TO_KEY_SCALE = new Map([
	["circle-of-fifths", "FIFTHS_SCALE"],
	["chromatic", "CHROMATIC_SCALE"],
	["major", "MAJOR_SCALE"],
	["natural-minor", "NATURAL_MINOR_SCALE"],
	["pentatonic-major", "PENTATONIC_MAJOR_SCALE"],
	["pentatonic-minor", "PENTATONIC_MINOR_SCALE"],
	["blues", "BLUES_SCALE"],
	["whole-tone", "WHOLE_TONE_SCALE"],
	["diminished", "DIMINISHED_SCALE"],
	["augmented", "AUGMENTED_SCALE"]
])
const KEY_SCALE_TO_NOTE_SEQUENCE = new Map(
	Array.from(NOTE_SEQUENCE_TO_KEY_SCALE, ([sequence, keyScale]) => [keyScale, sequence])
)
const INSTRUMENT_TITLE_OFFSET_Y = -55
const EMOJI_OFFSET_Y = 39
const EMOJI_RADIUS = 54
const NOTE_TEXT_OFFSET_Y = (INSTRUMENT_TITLE_OFFSET_Y + EMOJI_OFFSET_Y - EMOJI_RADIUS) * 0.5
const MUSIC_THEORY_NOTATION_OFFSET_Y = NOTE_TEXT_OFFSET_Y + 14
const MUSIC_THEORY_EMOJI_OFFSET_Y = EMOJI_OFFSET_Y + 18
const BUTTON_HINT_OFFSET_Y = INSTRUMENT_TITLE_OFFSET_Y - 40
const PLAYING_NOTE_TEXT_SIZE = 18
const PLAYING_NOTE_GLYPH = "♫"
const PLAYING_NOTE_GLYPH_MIN_SIZE = 7
const PLAYING_NOTE_GLYPH_MAX_SIZE = 30
const PLAYING_NOTE_GLYPH_GAP = 4
const CHORD_NAME_BY_INTERVAL_SIGNATURE = new Map([
	["0", ""],
	["0,5", "4"],
	["0,7", "5"],
	["0,2,7", "sus2"],
	["0,5,7", "sus4"],
	["0,3,7", "m"],
	["0,4,7", ""],
	["0,3,6", "dim"],
	["0,4,8", "aug"],
	["0,2,4,7", "add9"],
	["0,3,7,9", "m6"],
	["0,4,7,9", "6"],
	["0,3,6,9", "dim7"],
	["0,3,6,10", "m7b5"],
	["0,3,7,10", "m7"],
	["0,4,7,10", "7"],
	["0,4,7,11", "maj7"]
])
const CHORD_NAME_CACHE = new Map()
// Tracking frames arrive at ~30 fps; stepping the gain per frame is audible as
// zipper crackle, so glide to each new level at audio rate instead. Rises are
// quick so note and drum attacks keep their transient; falls are gentler.
const EXPRESSION_RISE_TIME = 0.003
const EXPRESSION_FALL_TIME = 0.012

/*
// https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Web_audio_spatialization_basics
// equalpower 
const PANNING_MODEL = "HRTF"
// This can only be set to linear, inverse, or exponential
const PANNING_DISTANCE_MODEL = "linear"
const PANNING_MAX_DISTANCE = 10000
const PANNING_REF_DISTANCE = 1
// Then there's the roll-off factor (rolloffFactor) — how quickly does the volume reduce as the panner moves away from the listener. The default value is 1; let's make that a bit bigger to exaggerate our movements.
const PANNING_ROLL_OFF = 1 // 10
*/


/**
 * Pass in a person's index to get an instrument preset
 * for that specific layer of the music
 * @param {Number} personIndex 
 * @returns {Preset}
 */
export const getRandomPresetForPerson = (personIndex) => {
	switch(personIndex)
	{
		case 1:
			return getRandomHarmonicLeadPresetIndex()
		case 2:
			return getRandomBasslinePresetIndex()
		case 3:
			return getRandomLeadPresetIndex()
		default:
			return getRandomBeatsPresetIndex()
	}
}	 

const createHSLA = (hue, saturation, luminosity, alpha=1) => {
	return `hsla(${hue%360},${saturation}%,${luminosity}%,${alpha})`
}

const getProgressValue = (progress) => {
	const value = typeof progress === "object" ? progress?.progress : progress
	return Number.isFinite(value) ? clamp(value, 0, 1) : 0
}

const formatAchievementPoints = (points) => Number.isFinite(points) ? points.toLocaleString("en-US") : "0"

const setBooleanViaMouseEntry = (element, target, flagName, abortController ) => {
	element.addEventListener( 'pointerenter', event => {
		target[flagName] = true
	}, {signal:abortController.signal})

	element.addEventListener( 'pointerleave', event => {
		target[flagName] = false
	}, {signal:abortController.signal})

	element.addEventListener( 'pointercancel', event => {
		target[flagName] = false
	}, {signal:abortController.signal})
}

export default class Person extends EventTarget{

	id
	name = "unnamed"
	displayName = ""
	matchedProfileId = null

	playerNumber = -1
	createdAt = -1
	frameId = -1

	audioContext
	offlineAudioContext
	instrumentFactory
	// true once the chord voices exist and the first preset has finished loading
	audioReady = false
	trimLevel = 4 * 2 / 3
	trimNode

	get trim(){
		return this.trimLevel
	}

	set trim(value){
		const trim = Number(value)
		if (!Number.isFinite(trim))
		{
			return
		}
		this.trimLevel = clamp(trim, 0, 5)
		if (this.options) this.options.trim = this.trimLevel
		if (this.trimNode)
		{
			this.trimNode.gain.setValueAtTime(this.trimLevel, this.audioContext.currentTime)
		}
	}

	// instances
	midiPlayer
	chordPlayer
	
	// the :-) that represents this person!
	emoticon = EMOJI_NEUTRAL
	playingEmoticon = EMOJI_NEUTRAL
	lastEmoticon = EMOJI_NEUTRAL

	activeInstrument

	instruments = []
	
	instrumentLoadedAt = -1
	presetName
	presetTitle
	loadingInstrumentTitle = null
	loadingInstrumentProgress = 0

	presetPanelConnection
	isInstrumentPanelDirty = true
	instrumentPanelPresetKey = null
	instrumentChangePromise = Promise.resolve()
	
	// default state is audio off
	state = STATE_INSTRUMENT_SILENT

	// 
	type = PERSON_TYPE_ARPEGGIO

	// inputMode
	#userMode = PERSON_TYPE_SYMPATHETIC_SYNTH_CIRCLE_OF_FIFTHS
	#inputMode = 0
	#applyingAutomaticPlayMode = false
	inputModeState = null
	inputHud = null
	frameInputEvents = []
	activeStrumNotes = []
	previewStrumNotes = []

	// Flags
	active = false
	singing = false
	
	isMouthOpen = false
	isLeftEyeOpen = true
	isRightEyeOpen = true
	isSharp = false

	// is the user moving around
	isUserActive = true
	// if we are repeating our bars...
	isLooping = false
	// if we are watching the face perform without interaction
	isPlayingBack = false
	playPersonAudioActiveUntil = 0
	// is the instrument panel selection form visibile
	isFormShowing = false
	// is the MIDI port active?
	isMIDIActive = false

	// 
	isSelected = false
	isHighlighted = false
	
	// istrument panel connected
	isInstrumentPanelInteractive = false

	// pointer over buttons...
	isUserSelectingMode = false
	isUserSelectingInputMode = false
	isUserSelectingInputType = false
	hoveredPersonButton = null
	focusedPersonButton = null
	#renderedOperatingModePreviewId = null
	isMouseOver = false
	
	// Head orientation
	yaw = 0
	pitch = 0
	roll = 0

	// bouding box
	box = null

	// we can use external inputs here and store the dispatcher here
	gamePad

	// internal person frame counter
	counter = 0
	tracks = 0
	octave = 4

	leftFacingKeys = []
	rightFacingKeys = []
	quantityOfPlayableNotes = 0

	pitchBendValue = 1

	// all playiong
	activeNotes = new Map()

	// now playing
	note = -1
	noteName = "C4"
	noteSound = "-"
	noteNumber = -1
	noteFriendlyName = "C-4"
	noteVelocity = 0
	noteIndex = 0
	midiRootNoteOverride = null
	midiRootNoteOverrides = new Map()

	// last played
	lastNote = -1
	lastNoteName = "C4"
	lastNoteFriendlyName = "C-4"
	lastNoteSound = "-"
	lastNoteNumber

	lastTimeActive = -1

	// real time colour settings
	defaultHue = 0
	saturation = 50
	luminosity = 50
	hueRange = 360

	pointerDownAt = -1
	mouseHeldAt = -1
	inputCoordinates = { x:0, y:0 }


	leftEyeClosedAt = -1
	rightEyeClosedAt = -1
	eyeInstrumentGesture = new EyeInstrumentGesture()
	eyesClosed = false

	

	kissLandedAt = -1

	data = null
	midi = null
	// the note sing() is currently holding on external MIDI gear
	sungMIDINote = null

	// default MIDI settings
	midiChannel = "all"

	// where to hook into the 
	outputNode

	// optional fx
	stereoNode
	delayNode
	filterNode				// low pass filter
	eyeBrowsNode	// highpass filter
	noseNode		// compressor

	personControls

	// these are the mechanisms to control the music
	// and can be set on a per user basis depending on their input needs
	// controlMode = convertHeadOrientationIntoNoteData
	// controlMode = convertHeadRollToScaleAndPitchToOctaveAndYawToPitch
	// controlMode = convertHeadRollToOctaveAndPitchToScaleAndYawToPitch
	controlMode = convertHeadOrientationIntoNoteData

	abortController 
	cancelController

	personalProgress
	directionsProgress = new PersonDirections()
	recentAchievement = null
	recentAchievementAt = -1
	
	get userMode(){
		return normalisePersonOperatingMode(this.#userMode)
	}

	get inputMode(){
		return normalisePersonInputMode(this.#inputMode)
	}

	get userModeData(){
		return PERSON_TYPE_DATA[ this.userMode ]
	}

	get inputModeData(){
		return getPersonInputModeData(this.inputMode)
	}

	get isStrumInputMode(){
		return isStrumInputMode(this.inputModeData)
	}

	getStrumVoiceCount(){
		return this.activeInstrument?.instruments?.length ?? this.activeInstrument?.polyphony ?? 3
	}

	get nextUserModeData(){
		return PERSON_TYPE_DATA[ normalisePersonOperatingMode(this.userMode + 1) ]
	}

	get nextInputModeData(){
		return getPersonInputModeData(this.inputMode + 1)
	}

	get userModeDesicription(){
		const base = this.userModeData.description
		if (this.playMode === "strum" && !/strum/i.test(base)) return `Strum (${base})`
		if (this.playMode === "single-note" && !/single note/i.test(base)) return `Single note (${base})`
		return base
	}

	get defaultPlayMode(){
		return this.activeInstrument?.defaultPlayMode ?? "chord"
	}

	get playMode(){
		const activePerformanceMode = this.activeInstrument?.performanceMode
		if (activePerformanceMode)
		{
			return activePerformanceMode
		}
		return (this.activeInstrument?.arpeggiate ?? this.userModeData?.arpeggiate) ?
			(this.userModeData?.performanceMode ?? "arpeggio") :
			"chord"
	}

	get nextPlayMode(){
		const playModes = ["arpeggio", "harp", "strum", "chord", "single-note"]
		const currentIndex = Math.max(playModes.indexOf(this.playMode), 0)
		return playModes[(currentIndex + 1) % playModes.length]
	}

	get activePersonButton(){
		// Clicking a button leaves DOM focus behind after the pointer has left.
		// Only keyboard focus should keep an action hint visible without hover.
		const focusedButton = this.focusedPersonButton?.matches?.(':focus-visible') ? this.focusedPersonButton : null
		return this.hoveredPersonButton ?? focusedButton
	}

	get hoveredOperatingModePreview(){
		const button = this.activePersonButton
		if (!button) return null

		const classes = button.classList
		const direction = classes.contains("previous-operating-mode-button") ? -1 :
			classes.contains("next-operating-mode-button") ? 1 : 0
		if (!direction) return null

		const index = normalisePersonOperatingMode(this.userMode + direction)
		const mode = PERSON_TYPE_DATA[index]
		return mode ? { direction, index, mode } : null
	}

	get personButtonHint(){
		const button = this.activePersonButton
		if (!button) return null

		const classes = button.classList
		if (classes.contains("face-button")) return "Random instrument (hold to choose)"
		if (classes.contains("instrument-button")) return "Next instrument"
		if (classes.contains("emoji-button")) return `Input -> ${this.nextInputModeData.description}`
		if (classes.contains("note-button")) return this.options.showChordNames ? "Labels -> notes" : "Labels -> chords"
		if (classes.contains("mode-button")) return `Play mode -> ${this.nextPlayMode}`

		const preview = this.hoveredOperatingModePreview
		if (preview)
		{
			return `${preview.direction < 0 ? "Previous" : "Next"} mode -> ${preview.mode.description}`
		}
		return null
	}

	syncOperatingModePreview(){
		if (!this.emojiControls) return
		const preview = this.hoveredOperatingModePreview
		let iconHost = this.buttonChangeInputMode?.querySelector?.('.operating-mode-preview') ?? null
		if (!preview)
		{
			if (this.emojiControls.classList.contains('is-previewing-operating-mode'))
			{
				this.emojiControls.classList.remove('is-previewing-operating-mode')
				delete this.emojiControls.dataset.previewMode
				delete this.emojiControls.dataset.previewDirection
			}
			if (iconHost && iconHost.innerHTML)
			{
				iconHost.innerHTML = ''
			}
			this.#renderedOperatingModePreviewId = null
			return
		}

		if (!iconHost && this.buttonChangeInputMode)
		{
			iconHost = document.createElement('span')
			iconHost.className = 'operating-mode-preview'
			iconHost.setAttribute('aria-hidden', 'true')
			this.buttonChangeInputMode.appendChild(iconHost)
		}

		const modeId = preview.mode.id ?? String(preview.index)
		this.emojiControls.classList.add('is-previewing-operating-mode')
		this.emojiControls.dataset.previewMode = modeId
		this.emojiControls.dataset.previewDirection = preview.direction < 0 ? 'previous' : 'next'
		if (iconHost && this.#renderedOperatingModePreviewId !== modeId)
		{
			iconHost.innerHTML = getOperatingModeIconSVG(preview.mode)
			this.#renderedOperatingModePreviewId = modeId
		}
	}

	syncOperatingModeButtonLabels(){
		if (!this.personControls) return
		for (const [selector, direction] of [
			[".previous-operating-mode-button", -1],
			[".next-operating-mode-button", 1]
		])
		{
			const button = this.personControls.querySelector(selector)
			if (!button) continue
			const mode = PERSON_TYPE_DATA[normalisePersonOperatingMode(this.userMode + direction)]
			if (!mode) continue
			const prefix = direction < 0 ? "Previous mode" : "Next mode"
			const label = `${prefix}: ${mode.description}`
			button.setAttribute('aria-label', label)
			button.setAttribute('title', label)
		}
	}

	get pointsEnabled(){
		return resolvePointsEnabled(this.options?.showPoints, this.options?.showPointsOverride)
	}

	get headNoteRangeDegrees(){
		return resolveHeadNoteRangeDegrees(
			this.options?.headNoteRangeDegrees,
			this.options?.headNoteRangeOverride
		)
	}

	get headVerticalRangeDegrees(){
		return resolveHeadVerticalRangeDegrees(
			this.options?.headVerticalRangeDegrees,
			this.options?.headVerticalRangeOverride
		)
	}

	// Spacing between the octave lines follows the head range that selects octaves;
	// the floor stops the lines touching at the smallest ranges.
	get octaveIndicatorScale(){
		const range = this.inputModeData?.options?.octaveController === 'roll' ?
			this.headNoteRangeDegrees :
			this.headVerticalRangeDegrees
		return clamp(range / DEFAULT_HEAD_VERTICAL_RANGE_DEGREES, 0.3, 4 / 3)
	}

	// A raised neutral height lifts the octave lines by the same share of the range,
	// so level looks still line up with the octave they play. Only when nodding picks octaves.
	get octaveIndicatorOffset(){
		if (this.inputModeData?.options?.octaveController === 'roll') return 0
		return normaliseHeadVerticalOffsetDegrees(this.options?.headVerticalOffsetDegrees) / DEFAULT_HEAD_VERTICAL_RANGE_DEGREES
	}

	get achievementPoints(){
		return this.personalProgress?.achievementPoints ?? 0
	}

	syncPointsTracking(pointsWereEnabled = false){
		if (!this.personalProgress || pointsWereEnabled === this.pointsEnabled)
		{
			return this.pointsEnabled
		}

		if (this.pointsEnabled)
		{
			this.handleUnlockedAchievements(this.personalProgress.startPlayerMode(this.now), {trigger:"points-mode"})
			this.trackEmotionAchievement(this.emoticon)
		}else{
			this.handleUnlockedAchievements(this.personalProgress.stopPlayerMode(this.now), {trigger:"points-mode"})
			this.recentAchievement = null
			this.recentAchievementAt = -1
		}
		return this.pointsEnabled
	}

	getExperiencedExpressions(){
		return this.personalProgress?.getExperiencedExpressions?.() ?? []
	}

	/**
	 * Dimensions and sizes
	 */
	get boundingBox(){
		return this.box
	}

	get x(){ return this.box ? this.box.xMin : -1 }
	get y(){ return this.box ? this.box.yMin : -1 }

	get width(){
		return this.box ? this.box.xMax - this.box.xMin : -1
	}

	get height(){
		return this.box ? this.box.yMax - this.box.yMin : -1
	}

	get centerX(){
		return this.x + this.width / 2
	}

	get centerY(){
		return this.y + this.height / 2
	}

	// FLAGS ---------------------------------------------------------

	/**
	 * Does this user have an active instrument that can be played?
	 */
	get hasInstrument(){
		return this.activeInstrument //&& this.activeInstrument.isLoaded
	}

	/**
	 *  @returns {Boolean} user comp occurring
	 */
	get isActive(){
		return this.active
	}

	/**
	 *  @returns {Boolean} is the mouth open beyond threshold / playback happening
	 */
	get isSinging(){
		return this.singing
	}

	get isKissing(){
		return isKissingEmoji(this.emoticon)
	}

	get kissDuration(){
		return this.isKissing ? this.now - this.kissLandedAt : 0 
	}

	/**
	 * Are the user's eyes both open?
	 * @returns {Boolean} are both eyes open
	 */
	get areEyesOpen(){
		return this.isLeftEyeOpen && this.isRightEyeOpen
	}

	/**
	 * Are the user's eyes both closed?
	 * @returns {Boolean} are both eyes closed?
	 */
	get areEyesClosed(){
		return this.eyesClosed
	}

	/**
	 * Returns time in ms since the user moused down
	 * or else -1 if the mouse is not down at all 
	 */
	get mouseDownFor(){
		return this.isMouseDown ? 
			this.now - this.pointerDownAt :
			-1
	}
		
	/**
	 * Is the mouse button down?
	 * @returns {Boolean} Mouse button state
	 */
	get isMouseDown(){
		return this.pointerDownAt > -1
	}

	/**
	 * Checks to see if the user is pressing their face
	 * @returns {Boolean} has this Person got a finger depressed on their face?
	 */
	get isPointerDown(){
		return this.mouseDownFor > this.options.mouseHoldDuration
	}

	/**
	 * Checks to see if the user is pressing their face
	 * @returns {Number} 0-1 how long the user has proportionally held their finger
	 */
	get mouseHoldProgress(){
		return this.mouseDownFor / this.options.mouseHoldDuration
	}

	/**
	 * Fetch the class of the form on the DOM that matches this Person
	 * @returns {String} ID name
	 */
	get controlsID (){
		return `.${this.id}-controls`
	}

	/**
	 * Fetch the form controls on the DOM that matches this Person
	 * @returns {HTMLElement} Form element for this Person
	 */
	get controls (){
		return document.querySelector(this.controlsID)
	}

	/**
	 * Fetch the class of the form on the DOM that matches this Person
	 * @returns {String} ID name
	 */
	get panelID (){
		return `.${this.id}-panel`
	}

	get storageKey(){
		return "p-"+(this.personIndex+1)
	}

	setDisplayName(value){
		this.displayName = typeof value === "string" ? value.trim().slice(0, 60) : ""
		const input = this.controls?.querySelector('[data-person-action="displayName"]')
		if (input && input !== document.activeElement) input.value = this.displayName || `Player ${this.playerNumber + 1}`
		return this.displayName
	}

	/**
	 * Fetch the form controls on the DOM that matches this Person
	 * @returns {HTMLElement} Form element for this Person
	 */
	get instrumentPanel (){
		return document.querySelector(this.panelID)
	}

	// get faceControls(){
	// 	return document.getElementById(this.id)
	// }


	/**
	 * Fetch the instrument name eg. french-horn
	 * @returns {String} Instrument name
	 */
	get instrumentName(){
		return this.activeInstrument ? this.activeInstrument.name : 'loading'
	}	

	/**
	 * Fetch the instrument title eg. French Horn
	 * @returns {String} Instrument title
	 */
	get instrumentTitle(){
		return this.activeInstrument?.title ?? "Loading..."
	}

	get instrumentTitleWithLoadProgress(){
		if (this.instrumentLoading && this.loadingInstrumentTitle)
		{
			return `${this.loadingInstrumentTitle} ${Math.ceil(this.loadingInstrumentProgress * 100)}%`
		}
		return this.instrumentTitle
	}

	/**
	 * Fetch the index in the instrument array of the current instrument
	 * @returns {Number} Instrument index
	 */
	get activePresetIndex(){
		return this.activeInstrument ? this.activeInstrument.activePresetIndex : -1 // ?? getGeneralMIDIInstrumentFolders().indexOf(this.instrumentName)
	}

	/**
	 * Is the instrument currently loading
	 * is a sample based instrument loading still?
	 * @returns {Boolean} are samples loading
	 */
	get instrumentLoading(){
		return this.activeInstrument && this.audioReady ? this.activeInstrument.isLoading : true
	}

	/**
	 * Fetch the instrument title eg. French Horn
	 * @returns {Boolean} does this machine have MIDI set up?
	 */
	get hasMIDI(){
		return this.getMIDIOutputsForPlayback().length > 0
	}

	/**
	 * Fetch the MIDI device name if one is connected
	 * @returns {String} MIDI Device name
	 */
	get MIDIDeviceName(){
		return this.midi ? this.midi.name : 'unknown'
	}

	getMIDIOutputsForPlayback(){
		const midiDevice = this.options?.midiDevice ?? MIDI_ROUTING_AUTO
		if (midiDevice === MIDI_ROUTING_AUTO)
		{
			return this.midi ? [this.midi] : []
		}
		if (midiDevice === MIDI_ROUTING_ALL)
		{
			return getMIDIOutputs()
		}
		const selectedOutput = findMIDIOutput(midiDevice)
		return selectedOutput ? [selectedOutput] : []
	}

	getMIDIPortOptionsForPlayback(options = {}){
		const midiPort = this.options?.midiPort ?? MIDI_ROUTING_AUTO
		if (midiPort === MIDI_ROUTING_AUTO)
		{
			return this.midiChannel !== MIDI_ROUTING_ALL ?
				{ ...options, channels:this.midiChannel } :
				options
		}
		if (midiPort === MIDI_ROUTING_ALL)
		{
			return options
		}
		const channel = Number.parseInt(midiPort, 10)
		return Number.isInteger(channel) && channel >= 1 && channel <= 16 ?
			{ ...options, channels:channel } :
			options
	}

	// Note-offs go where the note-on went, even if routing has since changed
	playSungMIDINote(noteName){
		this.stopSungMIDINote()
		const outputs = this.getMIDIOutputsForPlayback()
		const options = this.getMIDIPortOptionsForPlayback()
		outputs.forEach(output => sendGuardedMIDIOutput(output, 'playNote', noteName, options, 'person-sendMIDI'))
		this.sungMIDINote = { noteName, outputs, options }
	}

	stopSungMIDINote(){
		const held = this.sungMIDINote
		if (!held)
		{
			return
		}
		this.sungMIDINote = null
		// release velocity, between 0 and 1
		const options = { ...held.options, release:0.2 }
		held.outputs.forEach(output => sendGuardedMIDIOutput(output, 'stopNote', held.noteName, options, 'person-sendMIDI'))
	}

	// Note-repeat and arpeggio steps strike the held note again
	retriggerSungMIDINote(){
		if (this.sungMIDINote)
		{
			this.playSungMIDINote(this.sungMIDINote.noteName)
		}
	}

	/**
	 * Return a time based library of face movements since recording began
	 * @returns {Array<String>} time based library of face movements
	 */
	get history(){
		return this.parameterRecorder.recording
	}

	/**
	 * get the current time in milliseconds
	 * NB. This is different to this.currentTime
	 * this.audioContext this.audioContext.currentTime :
	 */
	get now(){
		return performance.now()
	}


	/**
	 * Is this person alive or dead
	 */
	get alive(){
		return this.createdAt > -1
	}

	/**
	 * How many milliseconds has this person been "dead"
	 */
	get aliveForDuration(){
		return this.createdAt > -1 ? 
			this.now - this.createdAt :
			0
	}

	get currentActivity(){
		return this.activity.currentActivity
	}

	get sessionActivity(){
		return this.activity.sessionActivity
	}

	/**
	 * Is this person alive or dead?
	 */
	get dead(){
		return this.createdAt < 0
	}

	/**
	 * How long does dying take?
	 */
	get dying(){
		return this.deadForDuration < this.options.timeToDie
	}

	/**
	 * How much longer will this person be alive
	 * @return {Number}
	 */
	get percentageDead(){
		const percentage = this.deadForDuration / this.options.timeToDie
		// clamp to 0->1
		return percentage < 0 ? 0 : percentage > 1 ? 1 : percentage 
	}

	/**
	 * How many milliseconds has this person been "dead"
	 * @return {Number}
	 */
	get deadForDuration(){
		if (this.createdAt === -1)
		{
			return -1
		}
		if (this.createdAt > -1)
		{
			return 0
		}
		return this.now + this.createdAt
	}

	/**
	 * get the time elapsed in milliseconds since
	 * the Person's instrument last changed
	 */
	get timeSinceInstrumentChanged(){
		return this.instrumentLoadedAt < 0 ? 
			0 : this.now - this.instrumentLoadedAt
	}

	/**
	 * Gets the HUE (0-100) set for this user or any variation
	 * due to implicit state alterations such as during loading
	 */
	get hue(){
		return this.instrumentLoading ? 
			this.defaultHue + (90+this.counter % this.hueRange) : 
			this.defaultHue
	}

	/**
	 * Get's the hue but as a colour
	 */
	get hsl(){
		return `hsl(${this.hue},${this.saturation}%,${this.luminosity}%)`
	}
	
	/**
	 * Get's the hue but as an opacity based colour
	 * Selected people remain visible while preserving the translucent overlay.
	 */
	get hsla(){
		const visibility = this.isSelected ? 1 : Math.max(0, 0.4-this.percentageDead*0.5)
		const opacity = visibility * NOTE_FEEDBACK_MAX_OPACITY
		return `hsla(${this.hue},${this.saturation}%,${this.luminosity}%,${opacity})`
	}

	get personIndex(){
		return this.playerNumber
	}

	/**
	 * Is the user's side panel on the left or right?
	 * Users A and C go left, B and D go right
	 */
	get isLeftSidePanel(){
		// 0 and 2 are left side
		return this.playerNumber%2 === 0
	}
	
	/**
	 * The current preset instrument name
	 */
	get currentPreset(){
		return this.presetName 
	}
	
	/**
	 * @return {String}
	 */
	get currentPresetTitle(){
		return this.presetTitle ?? (this.activeInstrument ? this.activeInstrument.activePreset : 'Unloaded' )
	}

	/**
	 * Change the User Operating Mode
	 */
	set userMode( mode ){
		const normalisedMode = normalisePersonOperatingMode(mode)
		this.#userMode = normalisedMode
		this.syncOperatingModeButtonLabels?.()
		this.syncOperatingModePreview?.()
		this.dispatchPersonEvent( EVENT_USER_MODE_CHANGED, {
			mode:normalisedMode,
			person:this,
			automatic:this.#applyingAutomaticPlayMode === true
		} )
	}

	set inputMode(mode){
		const normalisedMode = normalisePersonInputMode(mode)
		const previousMode = this.#inputMode
		const previousData = getPersonInputModeData(previousMode)
		const modeData = getPersonInputModeData(normalisedMode)
		if (previousMode !== normalisedMode && this.active && isStrumInputMode(previousData))
		{
			this.stopAllNotes?.()
		}
		previousData?.resetState?.(this.inputModeState)
		this.#inputMode = normalisedMode
		this.controlMode = modeData.controlMode ?? convertHeadOrientationIntoNoteData
		this.inputModeState = modeData.createState?.() ?? {}
		this.inputHud = null
		this.frameInputEvents = []
		this.activeStrumNotes = []
		this.previewStrumNotes = []
		this.options.inputMode = normalisedMode
		Object.assign(this.options, modeData.options ?? {})
		this.syncInputModeControls?.()
		this.dispatchPersonEvent(EVENT_PERSON_OPTIONS_CHANGED, { person:this, options:{ inputMode:normalisedMode } })
	}

	get isHeadPoseCalibrated(){
		return Boolean(this.poseTracker?.isCalibrated)
	}

	calibrateHeadPose(){
		if (!this.poseTracker || !this.data)
		{
			this.syncHeadPoseCalibrationControls("Look at the camera first to centre your head pose.")
			return false
		}
		const calibrated = this.poseTracker.calibrate(this.data)
		this.motion?.calibrate?.()
		const offsets = this.poseTracker.neutralOffsetDegrees
		this.syncHeadPoseCalibrationControls(
			calibrated ? `Centred (yaw ${offsets.yaw}°, pitch ${offsets.pitch}°, tilt ${offsets.roll}°).` : "Could not centre head pose."
		)
		return calibrated
	}

	resetHeadPoseCalibration(){
		this.poseTracker?.clearCalibration?.()
		this.syncHeadPoseCalibrationControls("Head pose reset to camera default.")
		return true
	}

	syncHeadPoseCalibrationControls(message = null){
		const controls = this.controls
		if (!controls) return
		const resetButton = controls.querySelector('[data-person-action="resetHeadPoseCalibration"]')
		if (resetButton) resetButton.disabled = !this.isHeadPoseCalibrated
		const status = controls.querySelector('[data-head-calibration-status]')
		if (status && message !== null) status.textContent = message
	}

	syncInputModeControls(){
		const controls = this.controls
		if (!controls) return
		const inputSelect = controls.querySelector('[data-person-action="inputMode"]')
		if (inputSelect) inputSelect.value = String(this.inputMode)
		const rootSelect = controls.querySelector('[data-person-option="strumRootController"]')
		if (rootSelect) rootSelect.value = normaliseStrumRootController(this.options?.strumRootController)
		const stringsSelect = controls.querySelector('[data-person-option="strumStrings"]')
		if (stringsSelect) stringsSelect.value = String(normaliseStrumStringsOption(this.options?.strumStrings))
		const quantiseToggle = controls.querySelector('[data-person-option="strumQuantise"]')
		if (quantiseToggle) quantiseToggle.checked = Boolean(this.options?.strumQuantise)
		const strumGroup = controls.querySelector('[data-strum-options]')
		if (strumGroup) strumGroup.hidden = !this.isStrumInputMode
	}

	updateEyebrowPitchBend(prediction = {}){
		const extent = prediction?.eyebrowExtents
		const amount = this.options.eyebrowPitchBend && Number.isFinite(extent) ? Math.max(-1, Math.min(1, extent - 1)) : 0
		if (amount === 0 && !this.eyebrowBendInstrument) return
		if (this.eyebrowBendInstrument && this.eyebrowBendInstrument !== this.activeInstrument) {
			bendEyebrowInstrument(this.eyebrowBendInstrument, 0)
		}
		bendEyebrowInstrument(this.activeInstrument, amount)
		this.eyebrowBendInstrument = amount === 0 ? null : this.activeInstrument
	}

	setOptions(options={}){
		options = normaliseLipOptions(options)
		if (Object.prototype.hasOwnProperty.call(options, 'eyebrowStyle')) {
			options = { ...options, ...eyebrowStyleOptions(options.eyebrowStyle) }
		}
		if (Object.prototype.hasOwnProperty.call(options, 'lipStyle')) {
			options = { ...options, drawMouth:options.lipStyle !== 'disabled' }
		}
		const pointsWereEnabled = this.pointsEnabled
		const emojiMoodChanged = Object.prototype.hasOwnProperty.call(options, "emojiMood") && options.emojiMood !== this.options.emojiMood
		if (Object.prototype.hasOwnProperty.call(options, "playMode"))
		{
			options = { ...options, playMode:normalisePlayModeOption(options.playMode) }
		}
		if (Object.prototype.hasOwnProperty.call(options, "emojiMood"))
		{
			options = { ...options, emojiMood:normaliseEmojiMood(options.emojiMood) }
		}
		if (Object.prototype.hasOwnProperty.call(options, "showPointsOverride"))
		{
			options = { ...options, showPointsOverride:normalisePointsOverride(options.showPointsOverride) }
		}
		if (Object.prototype.hasOwnProperty.call(options, "headNoteRangeDegrees"))
		{
			options = { ...options, headNoteRangeDegrees:normaliseHeadNoteRangeDegrees(options.headNoteRangeDegrees) }
		}
		if (Object.prototype.hasOwnProperty.call(options, "headNoteRangeOverride"))
		{
			options = { ...options, headNoteRangeOverride:normaliseHeadNoteRangeOverride(options.headNoteRangeOverride) }
		}
		if (Object.prototype.hasOwnProperty.call(options, "headVerticalRangeDegrees"))
		{
			options = { ...options, headVerticalRangeDegrees:normaliseHeadVerticalRangeDegrees(options.headVerticalRangeDegrees) }
		}
		if (Object.prototype.hasOwnProperty.call(options, "headVerticalRangeOverride"))
		{
			options = { ...options, headVerticalRangeOverride:normaliseHeadVerticalRangeOverride(options.headVerticalRangeOverride) }
		}
		if (Object.prototype.hasOwnProperty.call(options, "headVerticalOffsetDegrees"))
		{
			options = { ...options, headVerticalOffsetDegrees:normaliseHeadVerticalOffsetDegrees(options.headVerticalOffsetDegrees) }
		}
		if (Object.prototype.hasOwnProperty.call(options, "strumRootController"))
		{
			options = { ...options, strumRootController:normaliseStrumRootController(options.strumRootController) }
		}
		if (Object.prototype.hasOwnProperty.call(options, "strumStrings"))
		{
			options = { ...options, strumStrings:normaliseStrumStringsOption(options.strumStrings) }
		}
		const harmonyUnchanged = (
			!Object.prototype.hasOwnProperty.call(options, "tonic") || options.tonic === this.options.tonic
		) && (
			!Object.prototype.hasOwnProperty.call(options, "keyScale") || options.keyScale === this.options.keyScale
		) && (
			!Object.prototype.hasOwnProperty.call(options, "harmonyMode") || options.harmonyMode === this.options.harmonyMode
		)
		this.options = { ...this.options, ...options }
		this.eyebrowEffects?.update(this.data, this.options)
		this.updateEyebrowPitchBend(this.data)
		this.syncLipSensitivityControls()
		if (
			Object.prototype.hasOwnProperty.call(options, "headNoteRangeDegrees") ||
			Object.prototype.hasOwnProperty.call(options, "headNoteRangeOverride") ||
			Object.prototype.hasOwnProperty.call(options, "headVerticalRangeDegrees") ||
			Object.prototype.hasOwnProperty.call(options, "headVerticalRangeOverride")
		)
		{
			this.syncHeadNoteRangeControls()
			this.syncHeadVerticalRangeControls()
		}
		if (
			Object.prototype.hasOwnProperty.call(options, "strumRootController") ||
			Object.prototype.hasOwnProperty.call(options, "strumStrings") ||
			Object.prototype.hasOwnProperty.call(options, "strumQuantise")
		)
		{
			this.syncInputModeControls()
		}
		this.syncPointsTracking(pointsWereEnabled)
		if (Object.prototype.hasOwnProperty.call(options, "trim"))
		{
			this.trim = options.trim
		}
		if (emojiMoodChanged)
		{
			this.emojiDetector?.reset()
			this.emoticon = EMOJI_NEUTRAL
			this.playingEmoticon = EMOJI_NEUTRAL
			this.lastEmoticon = EMOJI_NEUTRAL
		}
		if (harmonyUnchanged)
		{
			return this.options
		}
		if (Object.prototype.hasOwnProperty.call(options, "harmonyMode") && options.harmonyMode !== "global-key")
		{
			this.#applyingAutomaticPlayMode = true
			try {
				configurePersonByOperatingMode(this, this.userMode)
			} finally {
				this.#applyingAutomaticPlayMode = false
			}
			this.applyInstrumentPlayMode()
		}else{
			configurePersonKey(this)
		}
		return this.options
	}

	syncLipSensitivityControls(){
		const curveOverride = normaliseMouthDynamicsOverride(this.options.mouthDynamicsOverride)
		const curveSelect = this.controls?.querySelector('[data-person-option="mouthDynamicsOverride"]')
		if (curveSelect) curveSelect.value = curveOverride === LIP_SENSITIVITY_INHERIT ? LIP_SENSITIVITY_INHERIT : getMouthDynamicsPresetId(curveOverride)
		const isOverridden = normaliseLipRangeOverride(this.options.lipRangeOverride) !== LIP_SENSITIVITY_INHERIT
		const toggle = this.controls?.querySelector('[data-person-option="lipRangeOverrideEnabled"]')
		const input = this.controls?.querySelector('[data-person-option="lipRangeOverride"]')
		if (toggle) toggle.checked = isOverridden
		if (input) {
			input.disabled = !isOverridden
			input.value = resolveLipSetting(this.options, 'lipRange')
			const label = formatLipSetting('lipRange', input.value)
			input.setAttribute('aria-valuetext', label)
			const output = this.controls.querySelector(`#${input.id}-output`)
			if (output) output.value = label
		}
	}

	syncHeadNoteRangeControls(){
		const rangeControl = this.controls?.querySelector('[data-person-option="headNoteRangeOverride"]')
		const overrideToggle = this.controls?.querySelector('[data-person-option="headNoteRangeOverrideEnabled"]')
		const isOverridden = normaliseHeadNoteRangeOverride(this.options?.headNoteRangeOverride) !== HEAD_NOTE_RANGE_INHERIT
		if (overrideToggle)
		{
			overrideToggle.checked = isOverridden
		}
		if (rangeControl)
		{
			rangeControl.disabled = !isOverridden
			rangeControl.value = this.headNoteRangeDegrees
			const output = this.controls.querySelector(`#${rangeControl.id}-output`)
			if (output)
			{
				output.value = `${this.headNoteRangeDegrees}°`
			}
		}
		return this.headNoteRangeDegrees
	}

	/**
	 * Ensure type is a valid index
	 * 
	 * @param {Person} person
	 * @param {String} people 
	 */
	static configurePersonByIndex(person, people){
		configurePersonByOperatingMode( person, person.playerNumber % people.length )
	}

	/**
	 * 
	 * @param {Number} index 
	 * @param {Object} options 
	 * @param {Object} saveData - JSON data
	 */
	constructor( index, options={}, saveData=undefined ) {
		
		super()

		this.options = Object.assign({  }, DEFAULT_PERSON_OPTIONS, options, Object.prototype.hasOwnProperty.call(options, 'eyebrowStyle') ? eyebrowStyleOptions(options.eyebrowStyle) : {})
		this.trim = this.options.trim ?? (4 * 2 / 3)
		this.debug = this.options.debug
		this.playerNumber = parseInt(index)

		// ensure that the name is all lower case and kebabed
		this.id = IDENTIFIERS[index]
		// this.id = toKebabCase( IDENTIFIERS[index] ?? "person-" + index )
		this.name = NAMES[index]
		if (saveData)
		{
			this.importJSONData(saveData)	
		}
		this.create()
		//console.log("Created new person", this, "connecting to", destinationNode )
	}

	/**
	 * Create all the resources necessary for the 
	 * creation of this Person
	 */
	create(){
		
		// Create emoji detector for this person
		this.emojiDetector = new EmojiDetector()
		this.abortController = new AbortController()
		this.activity = new PersonActivity(this.options)
		this.motion = new PersonMotion(this.options)
		this.poseTracker = new HeadPoseTracker(this.options)
		this.personalProgress = new PersonalProgress(this.activity)
		this.achievements = this.personalProgress.achievements
		this.syncPointsTracking(false)

		// allow us to record the performances (not the audio)
		// useful for showing recordings of a person
		this.parameterRecorder = new ParamaterRecorder()
		this.isRecordingParameters = this.options.recordData ?? false
	
		// probably not neccessary with reverb effect
		this.precision = Math.pow( 10, parseInt(this.options.precision) )

		// HSL Colour scheme that can be overwritten
		this.setPalette(this.options)
		this.setNoteColour(this.noteName)

		// this.range = 1 / ( 1 - this.options.mouthCutOff )
		this.mouthScale = rescale(this.options.mouthCutOff,  0.99 )

		// if there is a specific input mode specified in the URL or store for example
		const requestedInputMode = this.options.inputMode
		this.inputMode = (requestedInputMode !== undefined && requestedInputMode !== null && requestedInputMode !== -1 && requestedInputMode !== "-1") ?
			requestedInputMode :
			0
		this.userMode = this.playerNumber

		// Note preview starts before the asynchronous instrument setup completes.
		// Seed only the scale data here: the manager applies the full operating
		// mode (including events and instrument changes) once loading is ready.
		const initialMode = this.userModeData
		this.leftFacingKeys = initialMode?.leftFacingKeys ?? NOTES_BLACK
		this.rightFacingKeys = initialMode?.rightFacingKeys ?? NOTES_WHITE
		this.quantityOfPlayableNotes = this.rightFacingKeys.length
		this.options.noteSequence = initialMode?.noteSequence ?? this.options.noteSequence

		// fetch face button dom element and cache
		this.personControls = document.getElementById(this.id)
		
		this.button = this.personControls.querySelector(".face-button")
		this.buttonChangeInstrument = this.personControls.querySelector(".instrument-button")
		this.buttonChangeInputMode = this.personControls.querySelector(".emoji-button")
		this.emojiControls = this.personControls.querySelector(".emoji-controls")
		this.buttonToggleChordDisplay = this.personControls.querySelector(".note-button")
		this.buttonChangeOperatingMode = this.personControls.querySelector(".mode-button")

		if (this.button)
		{
			// make sure it is visible!
			this.personControls.hidden = false
			
			// force scopes
			this.onFaceTouchStart = this.onFaceTouchStart.bind(this)
			this.onFaceTouchEnd = this.onFaceTouchEnd.bind(this)
			this.onInstrumentChangeRequested = this.onInstrumentChangeRequested.bind(this)
			this.onOperatingModeChangeRequested = this.onOperatingModeChangeRequested.bind(this)
			this.onInputModeChangeRequested = this.onInputModeChangeRequested.bind(this)
			this.onInputTypeChangeRequested = this.onInputTypeChangeRequested.bind(this)
			this.onOperatingModeDetermined = this.onOperatingModeDetermined.bind(this)
			this.onInputModeDetermined = this.onInputModeDetermined.bind(this)
			this.onInputTypeDetermined = this.onInputTypeDetermined.bind(this)

			// Face button events (also bind keyboard click when event.detail === 0)
			const bindPointerAndKeyboard = (el, handler) => {
				if (!el) return
				el.addEventListener('pointerdown', handler, {signal:this.abortController.signal})
				el.addEventListener('click', event => {
					if (event.detail === 0) handler(event)
				}, {signal:this.abortController.signal})
			}
			bindPointerAndKeyboard(this.button, this.onFaceTouchStart)
			bindPointerAndKeyboard(this.buttonChangeInstrument, this.onInstrumentChangeRequested)
			bindPointerAndKeyboard(this.buttonChangeOperatingMode, this.onOperatingModeChangeRequested)
			bindPointerAndKeyboard(this.buttonChangeInputMode, this.onInputModeChangeRequested)
			bindPointerAndKeyboard(this.buttonToggleChordDisplay, this.onInputTypeChangeRequested)
						
			for (const [selector, direction] of [
				[".previous-operating-mode-button", -1],
				[".next-operating-mode-button", 1]
			])
			{
				this.personControls.querySelector(selector)?.addEventListener('click', () => {
					this.setOperatingMode(this.userMode + direction)
				}, {signal:this.abortController.signal})
			}

			for (const button of this.personControls.querySelectorAll('button'))
			{
				const options = {signal:this.abortController.signal}
				button.addEventListener('pointerenter', () => {
					this.hoveredPersonButton = button
					this.syncOperatingModePreview()
				}, options)
				const clearHover = () => {
					if (this.hoveredPersonButton === button)
					{
						this.hoveredPersonButton = null
						this.syncOperatingModePreview()
					}
				}
				button.addEventListener('pointerleave', clearHover, options)
				button.addEventListener('pointercancel', clearHover, options)
				button.addEventListener('pointerup', event => {
					if (event.pointerType === 'touch') clearHover()
				}, options)
				button.addEventListener('focus', () => {
					this.focusedPersonButton = button
					this.syncOperatingModePreview()
				}, options)
				button.addEventListener('blur', () => {
					if (this.focusedPersonButton === button)
					{
						this.focusedPersonButton = null
						this.syncOperatingModePreview()
					}
				}, options)
			}

			const clearButtonHints = () => {
				this.hoveredPersonButton = null
				this.focusedPersonButton = null
				this.isMouseOver = false
				this.isUserSelectingInputMode = false
				this.isUserSelectingMode = false
				this.isUserSelectingInputType = false
				this.syncOperatingModePreview()
			}
			this.syncOperatingModeButtonLabels()
			const hintOptions = {signal:this.abortController.signal}
			document.documentElement.addEventListener('pointerleave', clearButtonHints, hintOptions)
			window.addEventListener('blur', clearButtonHints, hintOptions)
			document.addEventListener('visibilitychange', () => {
				if (document.hidden) clearButtonHints()
			}, hintOptions)

			// set flags via mouse entering the buttons which changes graphics
			setBooleanViaMouseEntry( this.button, this, 'isMouseOver', this.abortController )
			setBooleanViaMouseEntry( this.buttonChangeInputMode, this, 'isUserSelectingInputMode', this.abortController )
			setBooleanViaMouseEntry( this.buttonChangeOperatingMode, this, 'isUserSelectingMode', this.abortController )
			setBooleanViaMouseEntry( this.buttonToggleChordDisplay, this, 'isUserSelectingInputType', this.abortController )

			this.instrumentLoadedAt = this.now
		
		}else{
			// console.warn(`Created Person "${name}" but could not find associated markup #${name}`)
			throw Error(`Created Person "${this.name}" but could not find associated markup #${this.name}`)
		}

		if (this.options.debug){
			console.info("Person "+this.name+" options", this.options)
		}
	}
	
	/**
	 * After a user has left the active area, we must
	 * reset all the states back to their correct 
	 * start values
	 */
	reset(){
		this.eyeInstrumentGesture.reset()
		this.eyebrowEffects?.update({}, this.options)
		if (this.eyebrowBendInstrument) {
			bendEyebrowInstrument(this.eyebrowBendInstrument, 0)
			this.eyebrowBendInstrument = null
		}
		this.isUserActive = true
		this.isMouthOpen = false
		this.isLeftEyeOpen = true
		this.isRightEyeOpen = true
		this.singing = false
		this.active = false
		this.state = STATE_INSTRUMENT_SILENT
		if (this.sungMIDINote) this.stopSungMIDINote()

		this.yaw = 0
		this.pitch = 0
		this.roll = 0

		this.leftEyeClosedAt = -1
		this.rightEyeClosedAt = -1
		this.eyesClosed = false
		this.emoticon = EMOJI_NEUTRAL
		this.recentAchievement = null
		this.recentAchievementAt = -1
		this.activity.reset()
		this.motion.reset()
		this.poseTracker?.invalidate()
		this.inputModeData?.resetState?.(this.inputModeState)
		this.inputHud = null
		this.frameInputEvents = []
		this.activeStrumNotes = []
		this.previewStrumNotes = []
		
		// Reset emoji detector state
		this.emojiDetector.reset()
		this.personalProgress.resetSession()

		// centralise pan if set
		if (this.stereoNode)
		{
			const audioContext = this.stereoNode.context

			this.stereoNode.pan.cancelScheduledValues( audioContext.currentTime )
			// by specifying a time in the past it will happen immeditely
			this.stereoNode.pan.setValueAtTime( 0, audioContext.currentTime )
			forgetStereoPan(this.stereoNode)
		}

		if (this.filterNode)
		{
			const audioContext = this.filterNode.context
			this.filterNode.frequency.cancelScheduledValues(audioContext.currentTime)
			this.filterNode.Q.cancelScheduledValues(audioContext.currentTime) // resonance (typical 0.1–20)
		}
	}

	syncHeadVerticalRangeControls(){
		const rangeControl = this.controls?.querySelector('[data-person-option="headVerticalRangeOverride"]')
		const overrideToggle = this.controls?.querySelector('[data-person-option="headVerticalRangeOverrideEnabled"]')
		const isOverridden = normaliseHeadVerticalRangeOverride(this.options?.headVerticalRangeOverride) !== HEAD_VERTICAL_RANGE_INHERIT
		if (overrideToggle)
		{
			overrideToggle.checked = isOverridden
		}
		if (rangeControl)
		{
			rangeControl.disabled = !isOverridden
			rangeControl.value = this.headVerticalRangeDegrees
			const output = this.controls.querySelector(`#${rangeControl.id}-output`)
			if (output)
			{
				output.value = `${this.headVerticalRangeDegrees}°`
			}
		}
		return this.headVerticalRangeDegrees
	}

	/**
	 * TODO:
	 * Destroy this person - disconnect audio chain
	 * free up associated memory
	 */
	destroy(){
		this.abortController.abort()
		this.abortController = null
		
		if (this.cancelController)
		{
			this.cancelController.abort()
			this.cancelController = null
		}

		this.emojiDetector = null
		
		// allow us to record the performances (not the audio)
		// useful for showing recordings of a person
		this.parameterRecorder = null
	
		// kill instrument and disconnect from graph
		this.reset()
		this.poseTracker?.reset()
		this.eyebrowEffects?.destroy()
	}


	/**
	 * Set the internal State for this Person from the constants above
	 * @param {String} state - which state the Person is in
	 */
	setState(state){
		// console.log(state)
		// Vocal state machine ASDR
		this.state = state
		if (state === STATE_INSTRUMENT_ATTACK)
		{
			this.activity?.trackNote(this.noteNumber)
		}
	}
	
	/**
	 * Dispatch a custom event
	 * @param {String} type 
	 * @param {Object} data 
	 */
	dispatchPersonEvent(type, data = {}){
		this.dispatchEvent(new PersonEvent( type, {detail: data}))
	}

	handleUnlockedAchievements(achievements = [], context = {}){
		if (!Array.isArray(achievements) || achievements.length === 0)
		{
			return false
		}

		achievements.forEach(achievement => {
			this.recentAchievement = { emoticon:context.emoticon ?? achievement.emoticon, achievement }
			this.recentAchievementAt = this.now
			this.dispatchPersonEvent(EVENT_EMOTION_UNLOCKED, {
				...context,
				emoticon:context.emoticon ?? achievement.emoticon,
				achievement,
				points:achievement.score,
				totalPoints:this.achievementPoints,
				progressScore:this.personalProgress.score,
				person:this
			})
		})

		return achievements
	}

	applyDirectionCompletion(completion){
		if (!completion)
		{
			return false
		}

		this.personalProgress?.addBonusPoints(completion.points ?? 0)
		this.recentAchievement = {
			emoticon:completion.emoji,
			achievement:{
				title:completion.title,
				message:completion.message,
				score:completion.points ?? 0
			},
			direction:completion
		}
		this.recentAchievementAt = this.now
		return true
	}

	trackEmotionAchievement(emoticon){
		if (!this.pointsEnabled)
		{
			return false
		}

		return this.handleUnlockedAchievements(
			this.personalProgress.trackExpression(emoticon),
			{trigger:"expression", emoticon}
		)
	}

	trackNoteAchievement(noteNumber = this.noteNumber, state = this.state, time = this.now){
		if (!this.pointsEnabled)
		{
			return false
		}

		return this.handleUnlockedAchievements(
			this.personalProgress.trackNote(noteNumber, state, time),
			{trigger:"note", noteNumber, state}
		)
	}

	/**
	 * Set the palette for this Person
	 * @param {Object} options HSL colour model
	 */
	setPalette(options){
		this.saturation = options.saturation // && 100
		this.luminosity = options.luminosity //&& 100
		this.hueRange = options.hueRange //&& 360
		this.defaultHue = options.hue ?? Math.random() * this.hueRange
		//console.log("Setting palette", this, {options, h:this.hue, s:this.saturation, l:this.luminosity, range:this.hueRange} )
	}

	setNoteColour(noteName){
		const colour = getNoteFeedbackColour(noteName)
		if (!colour)
		{
			return false
		}

		this.defaultHue = colour.h
		this.saturation = colour.s
		this.luminosity = colour.l
		return true
	}

	/**
	 * Always return a 0->1 value that cycles through time
	 * like an LFO
	 * @param {number} rate 
	 */
	getPhase(rate=1){
		return 0.1 * Math.floor(performance.now() / (10 ** (rate - 1))) % 10
	}

	/**
	 * Person was created then left, so kill it
	 */
	setAsLost(){
		this.motion.invalidate()
		this.poseTracker?.invalidate()
		// only kill if not already dead?
		if (this.createdAt < -1)
		{
			// return if actually dead or just dying!
			return this.percentageDead === 1
		}
	
		this.createdAt = -this.now
		// return if actually dead or just dying!

		// console.info("Person lost", this)
		this.active = false
		this.setState(STATE_INSTRUMENT_SILENT)
		if (this.sungMIDINote) this.stopSungMIDINote()
		this.onLost()
		return false
	}

	// --- GUI --------------------------------------------------------------

	/** 
	 * Update Person's Memory state
	 * Cache data for use in processing later
	 * @param {Object} prediction data model
	 */
	update(prediction, timeNow, forceRefresh=false){
		const shouldTrackActivity = !!prediction && !forceRefresh
		const eyeGesturesDisabled = typeof document !== 'undefined' && document.documentElement?.classList?.contains('a11y-disableEyeGestures')
		const eyeAction = this.eyeInstrumentGesture.update(
			shouldTrackActivity ? prediction : null, this.now, this.getBarDuration?.(),
			this.instrumentLoading || this.eyeInstrumentLoading || eyeGesturesDisabled || !this.options.instrumentGestures
		)
		if (eyeAction) {
			this.loadEyeGesturePreset(eyeAction).catch(error => console.error('Eye instrument change failed', error))
		}
		if (!prediction){
			this.motion.invalidate()
			this.poseTracker?.invalidate()
		}

		// Reuse the last known frame when tracking temporarily drops out.
		if (!prediction || forceRefresh)
		{
			prediction = this.data
		}

		if (!prediction)
		{
			return
		}

		// timeNow is the audio transport, which counts seconds. Lifetimes, activity
		// and achievements are all measured in milliseconds.
		const now = this.now

		if (shouldTrackActivity && this.poseTracker)
		{
			prediction = this.poseTracker.update(prediction, now, {
				filter: this.options.headPoseSmoothing !== false,
				inPlace: true
			})
		}

		this.counter++
		this.box = prediction.box

		// resurrect the dead
		if (this.createdAt === -1)
		{
			this.createdAt = now
			this.onBirthed()
		}
		else if (shouldTrackActivity && this.createdAt < -1)
		{
			// Returned from a momentary dropout before timeToDie elapsed:
			// immediately restore live status instead of staying "dead" for a full second.
			this.createdAt = now
		}
		else if (this.percentageDead  === 1)
		{
			// if a user is lost, then we slowly kill them until they are dead
			// console.info("dead", this.deadForDuration, this.createdAt )
			this.onDead()

		}else if (this.deadForDuration  > 0){
			
			// console.info(this.percentageDead, "dying", this.deadForDuration, this.createdAt )
		}
		
		this.lastTimeActive = timeNow
		if (shouldTrackActivity)
		{
			this.activity.update(prediction, now)
			if (prediction !== this.data || this.deadForDuration <= 0)
			{
				this.motion.update(prediction, now)
			}
		}
		if (this.pointsEnabled)
		{
			this.handleUnlockedAchievements(this.personalProgress.tick(now), {trigger:"engagement"})
		}

		// save all the parameters for recall later on...
		if (this.isRecordingParameters)
		{
			this.parameterRecorder.add(prediction)
		}
		
		// If we are playing back an old session, we overwrite
		// this data with the existing session data
		if (this.isPlayingBack)
		{
			// TODO:
			// overwrite prediction
		}

		this.eyeDirection = prediction.eyeDirection

		updateStereoPan(this.stereoNode, prediction, this.options)

		this.eyebrowEffects?.update(prediction, this.options)
		this.updateEyebrowPitchBend(prediction)

		// EVENTS DISPATCH ---------------------------------------

		// check to see if mouse if down
		if (this.mouseHeldAt === -1 && this.isPointerDown)
		{
			this.onButtonHeld()
		}
			
		// durations that things have been closed for
		const rightEyeClosedFor = this.isRightEyeOpen ? -1 : prediction.time - this.rightEyeClosedAt
		const leftEyeClosedFor = this.isLeftEyeOpen ? -1 : prediction.time - this.leftEyeClosedAt

		// update any eye states
		// FIXME: Smooth these out either here or directly in model
		if (this.isLeftEyeOpen === prediction.leftEyeClosed)
		{
			// eye state changed
			this.isLeftEyeOpen = !prediction.leftEyeClosed
			if (prediction.leftEyeClosed)
			{
				this.leftEyeClosedAt = prediction.time 
				this.onLeftEyeClose( prediction.time )
			}else{
				this.leftEyeClosedAt = -1
				this.onLeftEyeOpen( leftEyeClosedFor )
			}
		}

		if (this.isRightEyeOpen === prediction.rightEyeClosed)
		{
			// eye state changed
			this.isRightEyeOpen = !prediction.rightEyeClosed
			if (prediction.rightEyeClosed)
			{		
				this.rightEyeClosedAt = prediction.time
				this.onRightEyeClose( prediction.time )
				
			}else{

				this.rightEyeClosedAt = -1
				this.onRightEyeOpen( rightEyeClosedFor )
			}
		}
		
		this.eyesClosed = !this.isLeftEyeOpen && !this.isRightEyeOpen

		// Emoji detection with smoothing
		const emoticon = this.emojiDetector.detect(prediction, this.options)
		if (shouldTrackActivity && !this.dead)
		{
			this.directionsProgress.observeExpression(emoticon)
		}
		
		// cache all data
		this.data = prediction

		if (this.emoticon !== emoticon)
		{
			this.trackEmotionAchievement( emoticon )
			
			this.emoticon = emoticon
			this.dispatchPersonEvent(EVENT_EMOTION_CHANGED, { emoticon, person:this })
			
			// Log emotion changes when debug is enabled
			if (this.debug)
			{
				const state = this.emojiDetector.getState()
				console.log(`[${this.name}] Emotion changed to: ${emoticon}`, state)
			}
		}


		if (this.isKissing) 
		{
			if ( this.kissLandedAt === -1)
			{
				this.kissLandedAt = this.now // prediction.time
			}else{
				// NO change
			}
			
		}else{
			this.kissLandedAt = -1
		}

		/*
		// no singing but we still want to update the UI
		// so that the user knows what they are about to play
		if (!this.singing){
			const noteData = this.controlMode(prediction, this.options)
			const { afterTouch, pitchBend, isMinor } = noteData
			let { octaveNumber, newOctave, noteNumber} = noteData
						// remap -1 -> +1 to 0 -> 1
			const noteFloat = (1 + noteNumber) * 0.5 
			const noteName = getNoteName(noteFloat, newOctave, isMinor, this.leftFacingKeys, this.rightFacingKeys )

			// MIDI Note Number 0-127
			const noteNumberForMIDI = convertNoteNameToMIDINoteNumber(noteName)
		
			const friendlyNoteName = getFriendlyNoteName( noteName ) 
			const noteSound = getNoteSoundFromNumber(noteNumberForMIDI)	
		
			this.note = noteNumber
			this.noteName = noteName
			this.noteSound = noteSound
			this.noteNumber = noteNumberForMIDI
			this.noteFriendlyName = friendlyNoteName
		}
		*/

		// console.info("Emoticon", this.emoticon, {prediction})
		// this.emoticon !== EMOJI_NEUTRAL && console.info(this.emoticon, prediction) 
	}

	/**
	 * Update visuals
	 * @param {Object} prediction data model
	 * @param {Boolean} forceRefresh forces the redraw regardless of other settings
	 * @param {Boolean} beatJustPlayed has the metronome just ticked?
	 */
	setColours(prediction, forceRefresh=false, beatJustPlayed=false){

		if (!forceRefresh && !prediction && !this.isPlayingBack)
		{
			// nothing to (re)draw so exit here
			return this.options
		}
	
		// change colour while loading
		const hue = this.hue

		const options = this.options
		
		// const rightEyeClosedFor = this.isRightEyeOpen ? -1 : prediction.time - this.rightEyeClosedAt
		// const leftEyeClosedFor = this.isLeftEyeOpen ? -1 : prediction.time - this.leftEyeClosedAt
		// this.areEyesOpen 

		// allows us to use the metronome to shape the colours
		const saturation = clamp(this.saturation + (this.isMouseOver ? 50 : 0), 0, 100)

		// Extra luminosity on beat just played (disabled in photosensitive-safe mode)
		const isPhotoSensitive = Boolean(
			options?.photoSensitive ||
			globalThis.document?.documentElement?.classList?.contains('a11y-photoSensitive') ||
			globalThis.document?.documentElement?.classList?.contains('a11y-reduce-motion')
		)
		const luminosity = clamp(this.luminosity + (beatJustPlayed && !isPhotoSensitive ? 33 : 0), 0, 100)
		
		//console.log( this.getPhase( 1 ), this.getPhase( 2 ), this.getPhase( 3 ), this.getPhase( 4 ))

		// And we phase alpha if we are selcted
		const alpha = 
			this.isMouseOver ? this.getPhase( 4 ) : 
			this.isHighlighted ? this.getPhase( 3 ) : 
			this.isUserSelectingMode ? this.getPhase( 2 ) : 
			this.isUserSelectingInputType ? this.getPhase( 1 ) : 
			this.isSelected ? 1 : 
			0.1 * (1-this.percentageDead)
		const feedbackAlpha = clamp(alpha, 0, 1) * NOTE_FEEDBACK_MAX_OPACITY
		
		// One object per Person, refreshed in place: cloning the ~150 options on
		// every frame of every face was a steady source of garbage.
		if (this.frameColoursSource !== options)
		{
			this.frameColoursSource = options
			this.frameColours = {}
		}
		const colours = Object.assign(this.frameColours, options, this.getColourStrings(hue, saturation, luminosity, feedbackAlpha))
		colours.h = hue%360
		colours.s = saturation
		colours.l = luminosity
		colours.a = feedbackAlpha
		colours.saturation = saturation
		colours.luminosity = luminosity

		return colours
	}

	/**
	 * CSS colours for the overlays, only rebuilt when one of their inputs changes
	 */
	getColourStrings(hue, saturation, luminosity, alpha){
		const cache = this.colourStringCache
		if (cache &&
			cache.hue === hue &&
			cache.saturation === saturation &&
			cache.luminosity === luminosity &&
			cache.alpha === alpha &&
			cache.baseSaturation === this.saturation &&
			cache.baseLuminosity === this.luminosity &&
			cache.isLeftEyeOpen === this.isLeftEyeOpen &&
			cache.isRightEyeOpen === this.isRightEyeOpen)
		{
			return cache.colours
		}

		const sl = `${saturation}%, ${luminosity}%`
		const lipsInner = `hsla(${(hue+50)%360},${sl},0.9)`
		const eyeLower = `hsla(${(hue+300)%360},${sl},0.8)`
		const iris = this.hsl
		const colours = {
			mouth:`hsla(${hue%360},${saturation}%,${luminosity}%,${alpha})`,
			mouthClosed:`hsla(${(hue+30)%360},${sl},0.2)`,
			lipsUpperInner:lipsInner,
			lipsLowerInner:lipsInner,
			midwayBetweenEyes:`hsla(${(hue+270)%360},${sl},1)`,
			leftEyeLower0:eyeLower,
			rightEyeLower0:eyeLower,
			pupil:"rgba(0,0,0,0.8)",
			leftEyeIris:iris,
			rightEyeIris:iris,
			leftEyebrow:`hsla(${(this.isLeftEyeOpen ? hue+90 : hue-90)%360},${saturation}%,${luminosity}%, 1)`,
			rightEyebrow:`hsla(${(this.isRightEyeOpen ? hue+90 : hue-90)%360},${saturation}%, ${luminosity}%, 1)`
		}
		this.colourStringCache = {
			hue, saturation, luminosity, alpha,
			baseSaturation:this.saturation,
			baseLuminosity:this.luminosity,
			isLeftEyeOpen:this.isLeftEyeOpen,
			isRightEyeOpen:this.isRightEyeOpen,
			colours
		}
		return colours
	}

	/**
	 * Move the user control panel over the user's face
	 * @param {Number} x 
	 * @param {Number} y 
	 * @param {Number} width 
	 * @param {Number} height 
	 */
	moveButton(x,y,width,height){
		if (!this.isUserActive || !Number.isFinite(x + y + width + height))
		{
			return
		}

		// restyling costs a style recalculation, so skip frames where nothing moved
		const placement = this.buttonPlacement ??= {}
		if (placement.x === x && placement.y === y && placement.width === width && placement.height === height)
		{
			return
		}
		placement.x = x
		placement.y = y
		placement.width = width
		placement.height = height

		// at most one write per frame, always using the latest placement
		if (this.frameId === -1)
		{
			this.frameId = requestAnimationFrame(this.applyButtonPlacement)
		}
	}

	applyButtonPlacement = () => {
		this.frameId = -1
		const { x, y, width, height } = this.buttonPlacement
		this.personControls.setAttribute( "style", `--${this.id}-x:${x};--${this.id}-y:${y};--${this.id}-w:${width};--${this.id}-h:${height};--control-x:${(1-width)*x};--control-y:${(1-height)*y};--control-width:${Math.max(width, Number.EPSILON)};--control-height:${Math.max(height, Number.EPSILON)};`)
	}

	/**
	 * Return the notes currently sounding for this Person, suitable for display.
	 * Chords show the full active voicing, arpeggios show the single sounding note.
	 *
	 * @returns {Array<number>}
	 */
	getActiveNoteNumbersForDisplay(){
		if (this.isStrumInputMode)
		{
			return this.activeStrumNotes.length > 0 ? this.activeStrumNotes : this.previewStrumNotes.slice(0, 5)
		}
		if (!this.activeInstrument)
		{
			return []
		}

		const playsChords = this.activeInstrument.playsChords
		const arpeggiated = this.activeInstrument.arpeggiate

		if (playsChords && !arpeggiated)
		{
			const activeChord = this.activeNotes.get(this.noteNumber)
			return Array.isArray(activeChord) && activeChord.length > 1 ?
				activeChord.map(note => typeof note === "number" ? note : note?.noteNumber).filter(Number.isFinite) :
				Array.from(this.activeInstrument.notes.keys()).filter(Number.isFinite)
		}

		const arpeggioNoteNumber = arpeggiated ? this.activeInstrument.notes?.keys().next().value : null
		const noteNumber = Number.isFinite(arpeggioNoteNumber) ? arpeggioNoteNumber : this.noteNumber
		return Number.isFinite(noteNumber) ? [noteNumber] : []
	}

	/**
	 * Return the current preview note for the face position, even when silent.
	 *
	 * @returns {Array<number>}
	 */
	getPreviewNoteNumbersForDisplay(){
		if (this.isStrumInputMode && this.previewStrumNotes.length > 0)
		{
			return this.previewStrumNotes.slice(0, 5)
		}
		return [this.noteNumber].filter(Number.isFinite)
	}

	getChordLabelForDisplay(noteNumbers=[]){
		// Runs every frame while a chord sounds, so a known chord must not allocate
		let firstNoteNumber
		let hasSecondNote = false
		let pitchClassMask = 0
		for (const noteNumber of noteNumbers)
		{
			if (!Number.isFinite(noteNumber)) continue
			if (firstNoteNumber === undefined) firstNoteNumber = noteNumber
			else if (noteNumber !== firstNoteNumber) hasSecondNote = true
			pitchClassMask |= 1 << (((noteNumber % 12) + 12) % 12)
		}

		if (firstNoteNumber === undefined)
		{
			return ""
		}

		if (!hasSecondNote)
		{
			return MIDI_NOTE_FRIENDLY_NAMES[firstNoteNumber] ?? this.noteFriendlyName
		}

		// the first note picks the root, so C6 and Am7 need separate entries
		const cacheKey = pitchClassMask * 12 + (((firstNoteNumber % 12) + 12) % 12)
		const cachedLabel = CHORD_NAME_CACHE.get(cacheKey)
		if (cachedLabel)
		{
			return cachedLabel
		}

		const uniqueNoteNumbers = Array.from(new Set(noteNumbers.filter(Number.isFinite)))
		const uniquePitchClasses = Array.from(new Set(uniqueNoteNumbers.map(noteNumber => ((noteNumber % 12) + 12) % 12)))

		for (const rootNoteNumber of uniqueNoteNumbers)
		{
			const rootPitchClass = ((rootNoteNumber % 12) + 12) % 12
			const intervals = uniquePitchClasses
				.map(pitchClass => (pitchClass - rootPitchClass + 12) % 12)
				.sort((a, b) => a - b)
			const signature = Array.from(new Set(intervals)).join(",")
			const suffix = CHORD_NAME_BY_INTERVAL_SIGNATURE.get(signature)
			if (suffix === undefined)
			{
				continue
			}

			const rootLabel = (MIDI_NOTE_FRIENDLY_NAMES[rootNoteNumber] ?? this.noteFriendlyName).replace(/-?\d+$/, "")
			const label = `${rootLabel}${suffix}`.trim()
			CHORD_NAME_CACHE.set(cacheKey, label)
			return label
		}

		const fallbackRoot = (MIDI_NOTE_FRIENDLY_NAMES[uniqueNoteNumbers[0]] ?? this.noteFriendlyName).replace(/-?\d+$/, "")
		const fallbackLabel = `${fallbackRoot} cluster`
		CHORD_NAME_CACHE.set(cacheKey, fallbackLabel)
		return fallbackLabel
	}

	getPlayedNotesLabelForDisplay(noteNumbers=[]){
		if (this.options.showChordNames)
		{
			return this.getChordLabelForDisplay(noteNumbers)
		}

		return noteNumbers.map(noteNumber => MIDI_NOTE_FRIENDLY_NAMES[noteNumber]).join(", ")
	}

	toggleChordDisplayMode(){
		this.options.showChordNames = !this.options.showChordNames
		this.dispatchPersonEvent(EVENT_PERSON_OPTIONS_CHANGED, { person:this, options:{ showChordNames:this.options.showChordNames } })
		return this.options.showChordNames
	}

	get noteSequence(){
		if (this.options.noteSequence)
		{
			return this.options.noteSequence
		}
		if (this.userModeData?.noteSequence)
		{
			return this.userModeData.noteSequence
		}
		return KEY_SCALE_TO_NOTE_SEQUENCE.get(this.options.keyScale) ?? "major"
	}

	get usesCircleOfFifthsSequence(){
		return this.noteSequence === "circle-of-fifths"
	}

	syncPlayModeControls(){
		const select = this.controls?.querySelector('[data-person-action="playMode"]')
		if (!select) return
		const autoOption = select.querySelector(`option[value="${PLAY_MODE_AUTO}"]`)
		if (autoOption)
		{
			autoOption.textContent = formatInstrumentDefaultPlayModeLabel(this.defaultPlayMode)
		}
		select.value = normalisePlayModeOption(this.options?.playMode)
	}

	setPlayMode(playMode, { automatic = false } = {}){
		const requestedMode = typeof playMode === "string" ? playMode : "chord"
		const isAutoSelection = !automatic && requestedMode === PLAY_MODE_AUTO
		const performanceMode = isAutoSelection ? this.defaultPlayMode : requestedMode
		const nextMode = getPersonOperatingMode(
			performanceMode,
			this.usesCircleOfFifthsSequence ? "circle-of-fifths" : "chromatic"
		)
		if (!automatic)
		{
			this.options.playMode = isAutoSelection ? PLAY_MODE_AUTO : normalisePlayModeOption(performanceMode)
			// single note shares the chord operating modes so is saved as an option when chosen explicitly
			this.options.singleNote = !isAutoSelection && performanceMode === "single-note"
		}
		this.#applyingAutomaticPlayMode = automatic
		try {
			configurePersonByOperatingMode(this, nextMode)
			if (this.activeInstrument)
			{
				if ("performanceMode" in this.activeInstrument)
				{
					this.activeInstrument.performanceMode = performanceMode
				}else{
					this.activeInstrument.arpeggiate = performanceMode === "arpeggio" || performanceMode === "harp"
				}
			}
		} finally {
			this.#applyingAutomaticPlayMode = false
		}
		this.syncPlayModeControls()
		this.syncOperatingModeButtonLabels()
		this.syncOperatingModePreview()
		if (!automatic)
		{
			this.dispatchPersonEvent(EVENT_PERSON_OPTIONS_CHANGED, {
				person:this,
				options:{ playMode:this.options.playMode, singleNote:this.options.singleNote }
			})
		}
		return performanceMode
	}

	applyInstrumentPlayMode(){
		const requestedMode = normalisePlayModeOption(this.options?.playMode)
		const targetMode = requestedMode === PLAY_MODE_AUTO ? this.defaultPlayMode : requestedMode
		const nextMode = getPersonOperatingMode(
			targetMode,
			this.usesCircleOfFifthsSequence ? "circle-of-fifths" : "chromatic"
		)
		if (this.playMode !== targetMode || this.userMode !== nextMode)
		{
			this.setPlayMode(targetMode, { automatic:true })
		}else{
			this.syncPlayModeControls()
			this.syncOperatingModeButtonLabels()
			this.syncOperatingModePreview()
		}
		return targetMode
	}

	setOperatingMode(operatingMode){
		configurePersonByOperatingMode(this, operatingMode)
		const playMode = this.playMode
		this.options.playMode = normalisePlayModeOption(playMode)
		this.options.singleNote = playMode === "single-note"
		this.syncPlayModeControls()
		this.syncOperatingModeButtonLabels()
		this.syncOperatingModePreview()
		this.dispatchPersonEvent(EVENT_PERSON_OPTIONS_CHANGED, {
			person:this,
			options:{ playMode:this.options.playMode, singleNote:this.options.singleNote }
		})
		return this.userMode
	}

	setNoteSequence(noteSequence){
		const keyScale = NOTE_SEQUENCE_TO_KEY_SCALE.get(noteSequence) ?? "MAJOR_SCALE"
		const performanceMode = this.playMode
		const nextMode = getPersonOperatingMode(performanceMode, noteSequence)

		this.setOptions({ noteSequence, keyScale })
		configurePersonByOperatingMode(this, nextMode)
		if (this.activeInstrument && "performanceMode" in this.activeInstrument)
		{
			this.activeInstrument.performanceMode = performanceMode
		}
		this.syncPlayModeControls()
		this.syncOperatingModeButtonLabels()
		this.syncOperatingModePreview()
		return this.noteSequence
	}

	parsePanelOptionValue(target){
		if (target.type === "checkbox")
		{
			return target.checked
		}
		const value = target.value
		if (value === "true")
		{
			return true
		}
		if (value === "false")
		{
			return false
		}
		return value
	}

	setPanelOption(option, value){
		const persistPanelOption = options => {
			this.dispatchPersonEvent(EVENT_PERSON_OPTIONS_CHANGED, { person:this, options })
			return this.options
		}
		switch(option)
		{
			case "eyebrowStyle":
				this.setOptions({ eyebrowStyle:value })
				return persistPanelOption({ eyebrowStyle:this.options.eyebrowStyle })
			case "eyebrowPitchBend":
			case "eyebrowReverb":
			case "eyebrowLowPass":
			case "eyebrowDelay":
			case "eyebrowCompression":
				this.setOptions({ [option]:value === true })
				return persistPanelOption({ [option]:this.options[option] })
			case "octaveLow": {
				const octaveLow = Number.parseInt(value, 10)
				if (!Number.isFinite(octaveLow))
				{
					return this.options
				}
				const octaveHigh = Math.max(Number(this.options.octaveHigh ?? octaveLow), octaveLow)
				this.setOptions({ octaveLow, octaveHigh })
				return persistPanelOption({ octaveLow, octaveHigh })
			}
			case "octaveHigh": {
				const octaveHigh = Number.parseInt(value, 10)
				if (!Number.isFinite(octaveHigh))
				{
					return this.options
				}
				const octaveLow = Math.min(Number(this.options.octaveLow ?? octaveHigh), octaveHigh)
				this.setOptions({ octaveLow, octaveHigh })
				return persistPanelOption({ octaveLow, octaveHigh })
			}
		case "muted":
				this.setOptions({ muted:value })
				if (value)
				{
					this.instruments.forEach(instrument => {
						if (typeof instrument.allNotesOff === "function")
						{
							instrument.allNotesOff()
						}else{
							instrument.noteOff()
						}
					})
				}
				return persistPanelOption({ muted:value })
			case "autoRepeat":
				this.setOptions({ autoRepeat:value })
				return persistPanelOption({ autoRepeat:value })
			case "repetitionRate": {
				const repetitionRate = value === "template" ? "template" : Number(value)
				if (repetitionRate !== "template" && (!Number.isFinite(repetitionRate) || repetitionRate < 0)) return this.options
				this.setOptions({ repetitionRate })
				return persistPanelOption({ repetitionRate })
			}
			case "lipRangeOverrideEnabled": {
				const settings = { lipRangeOverride:value ? resolveLipSetting(this.options, 'lipRange') : LIP_SENSITIVITY_INHERIT }
				this.setOptions(settings)
				return persistPanelOption(settings)
			}
			case "mouthDynamicsOverride":
			case "lipRangeOverride": {
				const settings = normaliseLipOptions({ [option]:value })
				this.setOptions(settings)
				return persistPanelOption(settings)
			}
			case "showPointsOverride": {
				const showPointsOverride = normalisePointsOverride(value)
				this.setOptions({ showPointsOverride })
				return persistPanelOption({ showPointsOverride })
			}
			case "headNoteRangeOverrideEnabled": {
				const headNoteRangeOverride = value ? this.headNoteRangeDegrees : HEAD_NOTE_RANGE_INHERIT
				this.setOptions({ headNoteRangeOverride })
				const rangeControl = this.controls?.querySelector('[data-person-option="headNoteRangeOverride"]')
				if (rangeControl)
				{
					rangeControl.disabled = !value
					rangeControl.value = this.headNoteRangeDegrees
					const output = this.controls.querySelector(`#${rangeControl.id}-output`)
					if (output)
					{
						output.value = `${this.headNoteRangeDegrees}°`
					}
				}
				return persistPanelOption({ headNoteRangeOverride })
			}
			case "headNoteRangeOverride": {
				const headNoteRangeOverride = normaliseHeadNoteRangeDegrees(value)
				this.setOptions({ headNoteRangeOverride })
				return persistPanelOption({ headNoteRangeOverride })
			}
			case "headVerticalRangeOverrideEnabled": {
				const headVerticalRangeOverride = value ? this.headVerticalRangeDegrees : HEAD_VERTICAL_RANGE_INHERIT
				this.setOptions({ headVerticalRangeOverride })
				return persistPanelOption({ headVerticalRangeOverride })
			}
			case "headVerticalRangeOverride": {
				const headVerticalRangeOverride = normaliseHeadVerticalRangeDegrees(value)
				this.setOptions({ headVerticalRangeOverride })
				return persistPanelOption({ headVerticalRangeOverride })
			}
			case "noteParticleGraphics":
				this.setOptions({ noteParticleGraphics:value || NOTE_PARTICLE_GRAPHICS_AMPLITUDE_MUSIC })
				return persistPanelOption({ noteParticleGraphics:this.options.noteParticleGraphics })
			default:
				this.setOptions({ [option]:value })
				return persistPanelOption({ [option]:value })
		}
	}

	async loadDX7File(file){
		if (!file) return
		if (file.size > 1024*1024) throw Error('DX7 files must be smaller than 1 MB.')
		const { parseDX7Presets } = await import('../audio/instruments/presets/dx7.js')
		const presets = parseDX7Presets(await file.arrayBuffer())
		if (this.activeInstrument?.instruments?.[0]?.host?.engine === 'fm') {
			const voices = this.activeInstrument.instruments
			voices.forEach(voice => { voice.options.fmImportedPresets = presets })
			await Promise.all(voices.map(voice => voice.loadPatch('dx7:0')))
			this.fmImportedPresets = presets
			this.isInstrumentPanelDirty = true
			await this.refreshInstrumentPanelIfDirty()
			return presets.length
		}
		return this.applyFMPresetBank(presets, true)
	}

	async setFMPresetBank(bank){
		const { FM_FACTORY_PRESETS } = await import('../audio/instruments/presets/dx7.js')
		const presets = bank === 'gm' ? FM_FACTORY_PRESETS : this.fmImportedPresets
		if (!presets) throw Error('Load a DX7 file first.')
		return this.applyFMPresetBank(presets)
	}

	async applyFMPresetBank(presets, imported=false){
		const apply = async () => {
			const voices = this.activeInstrument?.instruments
			if (!voices?.length || !voices.every(voice => typeof voice.setDX7Presets === 'function'))
				throw Error('Select FM Synth (DX7) before loading a bank.')
			await this.activeInstrument.allNotesOff()
			await Promise.all(voices.map(voice => voice.allSoundOff()))
			voices.forEach(voice => voice.setDX7Presets(presets))
			this.fmPresets = presets
			if (imported) this.fmImportedPresets = presets
			this.setOptions({ defaultPreset:0 })
			await this.loadPreset(0)
			this.isInstrumentPanelDirty = true
			await this.refreshInstrumentPanelIfDirty()
			return presets.length
		}
		const change = this.instrumentChangePromise.then(apply, apply)
		this.instrumentChangePromise = change.catch(() => {})
		return change
	}

	setPanelAction(action, value){
		switch(action)
		{
			case "displayName":
				this.setDisplayName(value)
				this.dispatchPersonEvent(EVENT_PERSON_OPTIONS_CHANGED, { person:this, displayName:this.displayName })
				return this.displayName
			case "fmBank":
				return this.setFMPresetBank(value)
			case "instrumentType":
				return this.setInstrumentType(value)
			case "voicePatch":
				return Promise.all(this.activeInstrument.instruments.map(instrument => instrument.loadPatch(value)))
			case "userMode":
				return this.setOperatingMode(value)
			case "inputMode":
				this.inputMode = value
				return this.inputMode
			case "calibrateHeadPose":
				return this.calibrateHeadPose()
			case "resetHeadPoseCalibration":
				return this.resetHeadPoseCalibration()
			case "playMode":
				return this.setPlayMode(value)
			case "noteSequence":
				return this.setNoteSequence(value)
			case "saveProfile":
				return this.onProfileAction?.("save", this)
			case "assignProfile":
				return this.onProfileAction?.("assign", this, value)
			case "forgetProfile":
				return this.onProfileAction?.("forget", this)
			case "forgetAllProfiles":
				return this.onProfileAction?.("forgetAll", this)
			case "trackingMode":
			case "playerLock":
			case "undoSwap":
			case "confirmOwner":
			case "recalibrateFace":
				return this.onProfileAction?.(action, this, value)
			case "swapPlayerSlot": {
				const target = this.controls?.querySelector('[data-person-action="swapTarget"]')?.value
				return target ? this.onProfileAction?.("swap", this, target) : this.onProfileAction?.("swap", this)
			}
			default:
				return null
		}
	}

	/**
	 * Draw the emoji and blobs onto the canvas
	 * @param {Display} display 
	 * @param {Number} textX 
	 * @param {Number} textY 
	 * @param {Number} pitch 
	 * @param {Number} yaw 
	 * @param {Number} roll 
	 */
	getMouthParticleOrigin(prediction, display, fallbackX, fallbackY){
		const upperLip = prediction?.keypoints?.[13]
		const lowerLip = prediction?.keypoints?.[14]
		const lips = prediction?.annotations?.lips
		let mouthX
		let mouthY

		if (upperLip && lowerLip)
		{
			mouthX = (upperLip.x + lowerLip.x) * 0.5
			mouthY = (upperLip.y + lowerLip.y) * 0.5
		}else if (Array.isArray(lips) && lips.length > 0){
			const center = lips.reduce((total, lip) => ({
				x:total.x + (lip.x ?? 0),
				y:total.y + (lip.y ?? 0)
			}), {x:0, y:0})
			mouthX = center.x / lips.length
			mouthY = center.y / lips.length
		}

		if (!Number.isFinite(mouthX) || !Number.isFinite(mouthY))
		{
			return {x:fallbackX, y:fallbackY}
		}

		return {
			x:prediction?.flipped ? mouthX * display.width : display.width - (mouthX * display.width),
			y:mouthY * display.height
		}
	}

	getNoteParticleHorizontalBias(prediction, display){
		const nose = prediction?.keypoints?.[4]
		const leftFace = prediction?.keypoints?.[234]
		const rightFace = prediction?.keypoints?.[447]

		if (nose && leftFace && rightFace)
		{
			const mapX = point => prediction?.flipped ?
				point.x * display.width :
				display.width - (point.x * display.width)
			const noseX = mapX(nose)
			const leftX = mapX(leftFace)
			const rightX = mapX(rightFace)
			const centerX = (leftX + rightX) * 0.5
			const halfWidth = Math.max(Math.abs(rightX - leftX) * 0.5, 1)
			return clamp((noseX - centerX) / halfWidth, -1, 1)
		}

		return clamp(prediction?.yaw ?? 0, -1, 1)
	}

	getNoteParticleVerticalBias(prediction){
		return clamp(prediction?.pitch ?? 0, -1, 1)
	}

	getCurrentTime(){
		return globalThis.performance?.now?.() ?? Date.now()
	}

	markPlayPersonAudioActive(time = this.getCurrentTime()){
		this.playPersonAudioActiveUntil = time + (this.options.noteParticleAudioActiveWindowMs ?? 180)
	}

	markPlayPersonAudioInactive(){
		this.playPersonAudioActiveUntil = 0
	}

	isPlayPersonAudioActive(time = this.getCurrentTime()){
		return this.playPersonAudioActiveUntil >= time
	}

	drawEmojiText(display, textX, textY, pitch, yaw, roll, prediction, offsetY=EMOJI_OFFSET_Y){
		// we want something floating around the 1.0 area
		const emojiRotationY = 0.8 + pitch * 0.2 
		const emojiRotationX = 0.75 + easeInSine(yaw) * 0.25	// up and down
		const emojiRotationZ = (roll * Math.PI * 0.28) - HALF_PI
		// at the bottom of the text we draw the smiley
		// draw emoticon but we move it up and down when it looks up and down too	
		// Keep the full emoji, head-angle arc and octave lines inside every Display.
		// These may overlap the face when there is no room above it.
		const emojiY = Math.max(EMOJI_RADIUS + 8, textY + offsetY)
		// Match the canvas emoji's visual centre (-15px), including its top clamp.
		// Normalised stage coordinates keep the DOM controls aligned when resized.
		if (this.emojiControls && display.width > 0 && display.height > 0)
		{
			const x = textX / display.width
			const y = (emojiY - 15) / display.height
			const placed = this.emojiPlacement ??= {}
			// only touch the DOM when the controls actually move
			if (placed.element !== this.emojiControls || placed.x !== x || placed.y !== y || placed.width !== display.width || placed.height !== display.height)
			{
				placed.element = this.emojiControls
				placed.x = x
				placed.y = y
				placed.width = display.width
				placed.height = display.height
				const style = this.emojiControls.style
				style.setProperty('--emoji-x', x)
				style.setProperty('--emoji-y', y)
				style.setProperty('--emoji-width', (EMOJI_RADIUS + 96) / display.width)
				style.setProperty('--emoji-height', EMOJI_RADIUS / display.height)
			}
		}
		const hud = this.inputHud
		const showNoteArc = hud?.noteArc ? hud.noteArc.visible !== false : true
		const noteArcIndex = showNoteArc ? this.noteIndex : -1
		const noteArcCount = showNoteArc ? this.quantityOfPlayableNotes : 0
		const modePreview = this.hoveredOperatingModePreview
		this.syncOperatingModePreview()
		display.drawEmoticon( textX, emojiY, modePreview ? "" : this.emoticon, emojiRotationZ, emojiRotationY, emojiRotationX, noteArcIndex, noteArcCount, this.emojiDetector?.isMirrored ?? false, this.headNoteRangeDegrees, this.hsl )
		const octaveIndicatorHeight = 54 * emojiRotationY
		const sideIndicatorY = emojiY - octaveIndicatorHeight * (this.octaveIndicatorOffset ?? 0)
		const sideIndicatorHeight = octaveIndicatorHeight * (this.octaveIndicatorScale ?? 1)
		if (hud?.sideRail?.kind === "strings" && display.drawStrumIndicator)
		{
			display.drawStrumIndicator(
				textX,
				sideIndicatorY,
				hud.sideRail,
				sideIndicatorHeight,
				this.hsl
			)
		}else if (hud?.sideRail?.kind !== "strings"){
			display.drawOctaveIndicator?.(
				textX,
				sideIndicatorY,
				this.octave,
				this.options.octaveLow ?? 2,
				this.options.octaveHigh ?? 6,
				sideIndicatorHeight
			)
		}
		if (this.options.noteParticles && display.drawNoteParticles)
		{
			const particleOrigin = this.getMouthParticleOrigin(prediction, display, textX, emojiY)
			// reused every frame: the display reads it before this Person draws again
			const particleOptions = Object.assign(this.noteParticleDrawOptions ??= {}, this.options)
			particleOptions.noteParticleNoteName = this.noteName
			particleOptions.noteParticleHorizontalBias = this.getNoteParticleHorizontalBias(prediction, display)
			particleOptions.noteParticleVerticalBias = this.getNoteParticleVerticalBias(prediction)
			particleOptions.noteParticleNotesEnabled = !this.options.noteParticleNotesRequireAudio || this.isPlayPersonAudioActive()
			particleOptions.noteParticleFaceGlyph = this.emoticon
			display.drawNoteParticles(
				particleOrigin.x,
				particleOrigin.y,
				this.noteVelocity ?? 0,
				this.hsl,
				particleOptions
			)
		}
	}

	drawInstrumentText(display, textX, textY, instrumentTitle, style){
		const hint = this.personButtonHint
		if (hint)
		{
			instrumentTitle = hint
			style = ""
		}
		display.drawInstrument(textX, textY + INSTRUMENT_TITLE_OFFSET_Y, `${instrumentTitle ?? "Loading..."}`, this.isSelected ? `*` : style, 12 )			
	}

	getPlayingNoteGlyphSize(){
		const maximumAmplitude = Math.max(this.options.maximumAmplitude ?? 1, 0.001)
		const amplitude = clamp(this.noteVelocity ?? 0, 0, maximumAmplitude)
		const amplitudeRatio = clamp(amplitude / maximumAmplitude, 0, 1)
		return range(amplitudeRatio, 0, 1, PLAYING_NOTE_GLYPH_MIN_SIZE, PLAYING_NOTE_GLYPH_MAX_SIZE)
	}

	measureDisplayText(display, text, size, font="Oxanium"){
		if (typeof display.measureTextWidth === "function")
		{
			return display.measureTextWidth(text, size, font)
		}

		const canvasContext = display.canvasContext
		if (canvasContext?.measureText)
		{
			canvasContext.save()
			canvasContext.font = `900 ${size}px ${font}`
			const width = canvasContext.measureText(`${text}`).width
			canvasContext.restore()
			return width
		}

		return `${text}`.length * size * 0.56
	}

	drawPlayingNoteText(display, textX, textY, noteLabel){
		const noteSize = this.getPlayingNoteGlyphSize()
		const labelWidth = this.measureDisplayText(display, noteLabel, PLAYING_NOTE_TEXT_SIZE)
		const noteWidth = this.measureDisplayText(display, PLAYING_NOTE_GLYPH, noteSize)
		const noteGap = PLAYING_NOTE_GLYPH_GAP
		const totalWidth = labelWidth + noteGap + noteWidth
		const leftX = textX - totalWidth * 0.5
		const noteX = leftX + labelWidth + noteGap

		display.drawText(leftX, textY, noteLabel, PLAYING_NOTE_TEXT_SIZE, "left")
		display.drawText(noteX, textY, PLAYING_NOTE_GLYPH, noteSize, "left")
	}

	getRecentAchievementLabel(){
		return getRecentAchievementLabel(this.recentAchievement, this.recentAchievementAt, this.now)
	}



	/**
	 * Draw some text onto the screen - used to show text above users and to
	 * show debug code in realtime
	 * 
	 * @param {Object} prediction 
	 * @param {AbstractDisplay} display
	 * @param {Boolean} showBackground
	 * @param {Boolean} showLabels - when false only the emoji is drawn
	 */
	drawText(prediction, display, showBackground=true, showLabels=true ){
		prediction = prediction ?? this.data
		if (!prediction?.box || !display)
		{
			return
		}

		const boundingBox = prediction.box

		const xMin = display.width - (boundingBox.xMin * display.width)
		const yMin = boundingBox.yMin * display.height

		const xMax = display.width - (boundingBox.xMax * display.width) 
		const yMax = (boundingBox.yMax * display.height) 
		
		const boxLeft = Math.min(xMin, xMax)
		const boxRight = Math.max(xMin, xMax)
		const boxHeight = yMax - yMin
		const boxWidth = boxRight - boxLeft
		const thirdHeadHeight = boxHeight * 0.333
		const halfHeadWidth = boxWidth * 0.5
		const personTextWidth = Math.max(boxWidth, 180)

		let title = this.displayName ? `${this.displayName} · ${this.instrumentTitle}` : this.instrumentTitle
		let titleSuffix = ""
		let paragraphs = []

		// Reserve the full emoji height so the whole overlay clears the face.
		const textX = boxLeft + halfHeadWidth
		const emojiOffsetY = this.options.musicTheory ? MUSIC_THEORY_EMOJI_OFFSET_Y : EMOJI_OFFSET_Y
		const overlayBottom = emojiOffsetY + EMOJI_RADIUS * 0.5 + 12
		const textY = yMin - Math.max(thirdHeadHeight + 22, overlayBottom)

		// draw a background for the text
		// if (showBackground)
		// {
		// // 	display.drawRectangle( textX, textY - 25, boxWidth, 40, 4, "rgba(28, 75, 85, 0.13)", "rgba(255,255,255,0.5)" )
		// }


		// Draw Bounding Box
		// display.drawRectangle( xMin, yMin, boxWidth, boxHeight, 4, "rgba(255,0,0,0.5)", "rgba(255,255,255,0.5)" )
		// const hitAreaHeight = 500
		// const hitAreaA = display.drawHitArea( xMin, yMin - hitAreaHeight, boxWidth, hitAreaHeight, "rgba(255,0,0,0.5)", "rgba(255,255,255,0.5)" )
		// const hitAreaB = display.drawHitArea( xMin, yMin, boxWidth, hitAreaHeight, "pink", "rgba(255,255,255,0.5)" )
		// const hitAreaC = display.drawHitArea( xMin, yMin + hitAreaHeight, boxWidth, hitAreaHeight, "rgba(255,0,0,0.5)", "rgba(255,255,255,0.5)" )
		// const isPointInPath = display.context.isPointInPath(hitArea, event.offsetX, event.offsetY)

		// console.log({xMin, xMax, yMin, yMax })

		// missing angles read as facing forwards rather than NaN transforms
		const pitch = 1 - (Math.abs(prediction.pitch) || 0)
		const yaw = 1 - (Math.abs(prediction.yaw) || 0)

		// Hover changes the labels, but keeps the emoji and its indicators in place.
		if (this.isMouseOver || !this.instrumentLoading)
		{
			this.drawEmojiText(display, textX, textY, pitch, yaw, prediction.roll || 0, prediction, emojiOffsetY)
		}

		// Subtitles off hides the labels but keeps the emoji
		if (!showLabels)
		{
			return
		}

		if ( this.isMouseOver ){
		
			// draw silhoette directly on the canvas or
			// SVG shape in the button for hitarea?
			// user is interacting...
			if (this.isMouseDown && !this.instrumentLoading)
			{
				// user is holding mouse down on user...
				const remaining = 1 - this.mouseHoldProgress
				const percentageRemaining = 100 - Math.ceil(remaining*100)
			
				//console.error("this.isMouseHeld",this.isMouseHeld,{remaining,percentageRemaining} )
				if (this.isPointerDown)
				{	
					// user is holding mouse down on user...
					// display.drawInstrument( xMin, yMin - 25, this.context, instrumentTitle, 'Select')			
					titleSuffix = "Select"
					paragraphs = PERSON_TEXT_SWITCH_INSTRUMENT.slice(2)
					// FIXME: Do we hide the face entirely???
					// drawPart( faceOval, 4, `hsla(${hue},50%,${percentageRemaining}%,0.1)`, true, false, false)
					//display.drawParagraph( xMax, yMax + 15, [`Press me`], 9 )
					
					// draw our mouse expanding circles...
					// we use CSS and it is only hidden here?
				}else{
				
					paragraphs = PERSON_TEXT_SWITCH_INSTRUMENT.slice(2)
					titleSuffix = `${100-percentageRemaining}`
					// display.drawInstrument( xMin, yMin - 25 , instrumentTitle, `${100-percentageRemaining}`)			
					//drawPart( faceOval, 4, `hsla(${hue},50%,${percentageRemaining}%,${remaining})`, true)					
				}

			}else{

				paragraphs = PERSON_TEXT_CHANGE_INSTRUMENT.slice(2)
			}

			this.drawInstrumentText( display, textX, textY, title, titleSuffix, 14 ) 	
			display.drawParagraph( textX, textY + BUTTON_HINT_OFFSET_Y, paragraphs, 12, 20, false, "center", "Oxanium", personTextWidth )
		
		}else if ( this.instrumentLoading){

			// Math.ceil(this.loadingInstrumentProgress * 100)
			// Instrument loading...
			this.drawInstrumentText( display, textX, textY, this.displayName ? `${this.displayName} · ${this.instrumentTitleWithLoadProgress}` : this.instrumentTitleWithLoadProgress, Math.ceil(this.loadingInstrumentProgress * 100), 14 )

		}else{

			// Main data flow -----------------------------
			// only collect the sounding notes when they are going to be drawn
			const activeNoteNumbers = (this.isMouthOpen || this.isStrumInputMode || this.inputModeData?.usesMouthGate === false) && this.singing ? this.getActiveNoteNumbersForDisplay() : null
			const showPlayingNotes = activeNoteNumbers?.length > 0

			const personData = this.userModeData
			let style = this.isStrumInputMode ?
				this.inputModeData.name :
				(this.playMode === "strum" ?
					(this.usesCircleOfFifthsSequence ? "STRUM ◯" : "STRUM") :
					personData.name)

			// TODO: highlight and select
			// this.isSelected
			// this.isHighlighted

			// flash if selected?
			this.drawInstrumentText( display, textX, textY, title, style)
		
			if (this.pointsEnabled)
			{
				display.drawText(textX, textY + NOTE_TEXT_OFFSET_Y, `${formatAchievementPoints(this.achievementPoints)} XP`, 22 )
				const recentAchievementLabel = this.getRecentAchievementLabel()
				if (recentAchievementLabel)
				{
					display.drawParagraph(
						textX,
						textY + BUTTON_HINT_OFFSET_Y,
						[recentAchievementLabel.title, recentAchievementLabel.style].filter(Boolean),
						12,
						16,
						false,
						"center",
						"Oxanium",
						Math.max(personTextWidth, 220)
					)
				}

			}else if (this.options.musicTheory){
				// visual music mode - so no letters, only musical notes!

				// this draws a series of notes on a bridge
				const notesToDraw = showPlayingNotes ? activeNoteNumbers : this.getPreviewNoteNumbersForDisplay()
				const notesY = textY + MUSIC_THEORY_NOTATION_OFFSET_Y
				if (typeof display.drawNotation === "function")
				{
					display.drawNotation(textX, notesY, notesToDraw, this.octave, 18)
				}else{
					drawNotation(display, textX, notesY, notesToDraw, this.octave, 18)
				}
			
			}else if (showPlayingNotes){
				const noteText = this.getPlayedNotesLabelForDisplay(activeNoteNumbers)
			
				// Left Side Note
				this.drawPlayingNoteText(display, textX, textY + NOTE_TEXT_OFFSET_Y, noteText)

			}else{
				
				// Left Side Note
				display.drawText(textX, textY + NOTE_TEXT_OFFSET_Y, this.noteFriendlyName, 18 )
				// display.drawText(textX + 42, textY, this.lastNoteFriendlyName + ' ' + this.octave, 24, "left" )
			
				// Right Side Octave?
				// display.drawText(textX + 25, textY, this.octave, 24 )
				// 
				// display.drawText(textX, textY - 30, instrumentText, 18 )			
			}
		
			// now draw each note independently
			// for (let i=this.octave; i <activeNoteNumbers.length;++i)
			// {
			// 	//display.drawText( textX, textY - 30, notation, 18, "center", "noto-music'" )
			// }

			// display.drawText( textX, textY - 30, instrumentText, 18, "center", "noto-music'" )
		
			
			if (this.debug )
			{
				let paragraphs
				 
				if (!this.activeInstrument)
				{
					paragraphs = [
						`Instrument:UNLOADED`,
						`Preset: ${this.currentPresetTitle} (${this.currentPreset})`,
						`MIDI: ${this.hasMIDI ? this.MIDIDeviceName : 'not connected'}`,
						`State: ${this.state}`,
						`Mouse down for ${this.mouseDownFor.toFixed(2)}ms`
					]

				}else{
					
					paragraphs = [
						this.playingEmoticon,
						`${this.activeInstrument.toString()}`,

						`Note [${this.lastNoteNumber}] ${this.lastNoteName} - ${this.lastNoteSound} (${this.lastNoteFriendlyName}) Octave ${this.octave}`,

						`PitchBend : ${this.pitchBendValue.toFixed(2)} ${this.activeInstrument?.arpeggiate ? 'ARPEGGIO' : ''} ${this.isSinging ? 'SINGING' : ''}`,
						`Hue:${this.defaultHue}`, 
						// `Pitch:${(prediction.pitch||0).toFixed(3)}`, 
						// `Roll:${(prediction.roll||0).toFixed(3)}`, 
						// `Yaw:${(prediction.yaw||0).toFixed(3)}`, 
						`Pitch:${(prediction.pitch||0).toFixed(3)} Roll:${(prediction.roll||0).toFixed(3)} Yaw:${(prediction.yaw||0).toFixed(3)}`,
						
						`Eyes: LEFT:${(prediction.leftEyeDirection||0).toFixed(3)} RIGHT:${(prediction.rightEyeDirection||0).toFixed(3)}`,
						
						`State: ${this.state} / Singing : ${this.singing}`,
						
						`Gain:${(this.gainNode?.gain.value||0).toFixed(2)}`,
						
						`Happiness:${(prediction.happiness||0).toFixed(3)}`, 
						`Smirks left:${(prediction.leftSmirk||0).toFixed(3)} / right:${(prediction.rightSmirk||0).toFixed(3)}`, 
						
						`mouthOpen:${prediction.isMouthOpen} Singing:${this.singing} shape ${prediction.mouthShape}`, 
						`mouthRangeVertical:${(prediction.mouthRangeVertical||0).toFixed(3)} / mouthRatio:${(prediction.mouthRatio||0).toFixed(3)}`, 
						`mouthRangeHorizontal:${(prediction.mouthRangeHorizontal||0).toFixed(3)} / mouthRatio:${(prediction.mouthRatio||0).toFixed(3)}`, 
						`mouthWidth:${(prediction.mouthWidth||0).toFixed(3)} & mouthHeight:${(prediction.mouthHeight||0).toFixed(3)}`, 
						
						// `noseSneerLeft:${prediction.noseSneerLeft.toFixed(3)} noseSneerRight:${prediction.noseSneerRight.toFixed(3)}`,

						`eyes direction:${(prediction.eyeDirection||0).toFixed(3)} left:${(prediction.leftEye||0).toFixed(3)} right:${(prediction.rightEye||0).toFixed(3)}`,
						`eyes open :${this.areEyesOpen} left:${!prediction.leftEyeClosed} right:${!prediction.rightEyeClosed}`,
						
						// `eye closed left:${prediction.leftEyeClosed} right:${prediction.rightEyeClosed}`,
						// `dims:${(prediction.mouthRatio||0).toFixed(2)}x${(prediction.mouthRange||0).toFixed(2)}`,
						`facing ${prediction.lookingRight ? 'left' : 'right'}`
					]
				}

				display.drawParagraph( textX, yMin + 40, paragraphs, 9, 20, false, "center", "Oxanium", Math.max(personTextWidth, 220) )
				// drawText(boundingBox.topLeft[0], boundingBox.topLeft[1], extra )
			}
		}
	}

	// --- AUDIO --------------------------------------------------------------

	// Both performance modes read the same key layout without triggering audio or MIDI.
	getFaceNote(prediction) {
		const data = this.controlMode(prediction, this.options)
		const noteFloat = (1 + data.noteNumber) * 0.5
		const noteName = getNoteNameFromPercentage(noteFloat, data.newOctave, data.isSharp, this.leftFacingKeys, this.rightFacingKeys)
		return {...data, noteFloat, noteName, noteNumberForMIDI:convertNoteNameToMIDINoteNumber(noteName)}
	}

	/**
	 * Sing some songs
	 * state machine diagram :
	 * SILENT ATTACK SUSTAIN PITCH_BEND SUSTAIN DECAY RELEASE
	 * This is responsible for converting the Face Model into 
	 * a musical model that we than pass to our Audio Factory
	 * Triggered on every metronome strike
	 * NB. the actual audio generation is not part of this class and happens externally
	 */
	sing({ quantiseActive = false, flushStrumQueue = false } = {}){

		// nothing to play, or nowhere to play it yet?
		if ( !this.data || !this.gainNode )
		{
			return DEFAULT_VOICE_OPTIONS
		}

		const prediction = this.data
		const options = this.options
		const eyeDirection = prediction.eyesHorizontal
		const yaw = prediction.yaw

		if (this.isStrumInputMode)
		{
			if (!this.inputModeState)
			{
				this.inputModeState = this.inputModeData.createState?.() ?? {}
			}
			const strum = this.inputModeData.evaluate({
				prediction,
				motion: this.motion,
				emoticon: this.emoticon,
				options,
				leftFacingKeys: this.leftFacingKeys,
				rightFacingKeys: this.rightFacingKeys,
				voiceCount: this.getStrumVoiceCount(),
				midiRootNoteOverride: this.midiRootNoteOverride,
				time: this.now,
				state: this.inputModeState,
				quantiseActive
			})
			let events = strum.events
			let plucks = strum.plucks
			if (flushStrumQueue)
			{
				const flushed = flushHeadStrumQueue(this.inputModeState, this.now)
				if (flushed.events.length)
				{
					events = [...events, ...flushed.events]
					plucks = [...plucks, ...flushed.plucks]
				}
			}

			this.inputHud = strum.hud
			this.frameInputEvents = events
			this.activeStrumNotes = strum.activeNoteNumbers
			this.previewStrumNotes = strum.previewNoteNumbers
			this.isSharp = Boolean(prediction[options.sharpController ?? "isFacingRight"])
			this.quantityOfPlayableNotes = 0
			this.noteIndex = -1
			this.pitchBendValue = 1 + (((0.5 + (Number.isFinite(Number(prediction.eyebrowExtents)) ? Number(prediction.eyebrowExtents) : 1) / 2) - 1) * 0.5)

			const focusString = strum.focusString ?? strum.strings[0]
			const noteName = focusString?.noteName ?? this.noteName
			const noteNumberForMIDI = focusString?.noteNumber ?? this.noteNumber
			const friendlyNoteName = focusString?.friendlyName ?? getFriendlyNoteName(noteName)
			const noteSound = getNoteSoundFromNumber(noteNumberForMIDI)
			const newOctave = Number.isFinite(noteNumberForMIDI) ? Math.max(0, Math.floor(noteNumberForMIDI / 12) - 1) : this.octave

			this.lastNote = this.note
			this.lastNoteName = this.noteName
			this.lastNoteSound = this.noteSound
			this.lastNoteNumber = this.noteNumber
			this.lastNoteFriendlyName = this.noteFriendlyName
			this.lastEmoticon = this.playingEmoticon

			this.note = strum.pitchAxis
			this.noteName = noteName
			this.noteSound = noteSound
			this.noteNumber = noteNumberForMIDI
			this.noteFriendlyName = friendlyNoteName
			this.playingEmoticon = this.emoticon
			this.octave = newOctave
			this.setNoteColour(noteName)

			if (this.sungMIDINote)
			{
				this.stopSungMIDINote()
			}

			const hasPlucks = events.length > 0
			const hasRinging = this.activeStrumNotes.length > 0
			this.isMouthOpen = false
			this.singing = hasPlucks || hasRinging
			this.active = hasRinging
			this.setState(
				hasPlucks ? STATE_INSTRUMENT_ATTACK :
				hasRinging ? STATE_INSTRUMENT_SUSTAIN :
				STATE_INSTRUMENT_SILENT
			)

			const lifeScale = Math.max(1 - this.percentageDead, 0)
			const channelGain = (Number(options.maximumAmplitude) || 0.6) * lifeScale
			this.noteVelocity = hasPlucks ? (plucks[plucks.length - 1]?.velocity ?? strum.velocity) : (hasRinging ? strum.velocity : 0)

			const expression = this.gainNode.gain
			if (expression.setTargetAtTime) expression.setTargetAtTime(channelGain, this.gainNode.context.currentTime, channelGain > expression.value ? EXPRESSION_RISE_TIME : EXPRESSION_FALL_TIME)
			else expression.value = channelGain

			this.yaw = yaw
			this.pitch = strum.pitchAxis
			this.roll = Number(prediction.roll) || 0

			return {
				played: [],
				yaw,
				pitch: strum.pitchAxis,
				roll: this.roll,
				hue: this.defaultHue,
				lipPercentage: 0,
				eyeDirection,
				octaveNumber: strum.pitchAxis,
				noteNumber: strum.pitchAxis,
				octave: newOctave,
				friendlyNoteName,
				note: -1,
				noteNumberForMIDI,
				noteName,
				afterTouch: 0,
				pitchBend: 1,
				volume: this.noteVelocity,
				singing: this.singing,
				mouthOpen: false,
				active: this.active,
				state: this.state
			}
		}

		this.frameInputEvents = []
		this.inputHud = null
		this.activeStrumNotes = []
		this.previewStrumNotes = []

		const played = []
		
		// Octave control by up and down head
		// const pitchRaw = clamp(0.5 * (prediction.pitch + 1) * this.options.pitchSensitivity, 0, 1)
		// const pitch = (prediction.pitch + 1 ) / 2
		
		// -1 => +1 -> convert to 
		// ignore < -0.5 and > 0.5
		// we can exagerate a motion by amplyifying it's signal and clamping its output
		// const rollRaw = clamp((prediction.roll + 0.5) * this.options.rollSensitivity, 0, 1)
		
		const noteData = this.getFaceNote(prediction)
		const { afterTouch, pitchBend, isSharp } = noteData
		let { octaveNumber, newOctave, noteNumber, noteFloat, noteName, noteNumberForMIDI } = noteData

		this.isSharp = isSharp
		this.quantityOfPlayableNotes = isSharp ? this.leftFacingKeys.length : this.rightFacingKeys.length
		
		// eg. Do Re Mi
		// let noteSound = getNoteSound(noteFloat, isMinor)	
		let noteSound = getNoteSoundFromNumber(noteNumberForMIDI)	

		if (Number.isFinite(this.midiRootNoteOverride))
		{
			const midiOverride = GENERAL_MIDI_BY_NAME.get(this.midiRootNoteOverride)
			if (midiOverride)
			{
				noteFloat = midiOverride.noteNumber / 127
				newOctave = midiOverride.octave
				noteName = midiOverride.noteName
				noteNumberForMIDI = midiOverride.noteNumber
				noteSound = getNoteSoundFromNumber(noteNumberForMIDI)
			}
		}

		// to convert the note into circle of fifths...
		const hasNoteChanged = this.lastNoteNumber !== noteNumberForMIDI


		// console.info("Person plays", {
		// 	afterTouch, pitchBend, isMinor,
		// 	octaveNumber, newOctave, 
		// 	noteNumber,noteNumberForMIDI,
		// 	noteSound, noteName
		// })


		// convert that one note into a chord
		// const chords = getMusicalDetailsFromEmoji(noteNumberForMIDI, this.emoticon)
		// const chord = chords.get("major").get(0)

		// for the next note  0 -> 2 : 0.5 -> 1.5
		this.pitchBendValue = 1 + ((pitchBend-1) * 0.5)
	
		// save position on the keyboard for visual purposes ONLY
		this.noteIndex = getHeadNoteIndex(noteFloat * 2 - 1, this.quantityOfPlayableNotes)

		// console.info( "noteData", {noteFloat, noteSou nd, noteName, octaveNumber, newOctave, noteNumber, afterTouch, pitchBend, isMinor, hasNoteChanged }, this.pitchBendValue )
		
/*
		// swap em arounnd!??
		const octaveNumber = this.options.swapControls ? prediction.roll : prediction.pitch
		const noteNumber = this.options.swapControls ? prediction.pitch : prediction.roll
		
		// remap -1 -> +1 to 0 -> 1
		const noteFloat = (1 + noteNumber) * 0.5 
	
		// pitch goes from -1 -> +1 and we want to map to 1 -> 7
		// straight at screen to positive below and negative above
		const newOctave = rangeRounded( -octaveNumber , -1, 1, 1, 7 )
		
		// FIXME: if we don't want the happy notes...
		const isMinor = prediction.isFacingRight

		// eg. A1 Ab1 C3 etc
		const noteName = getNoteName(noteFloat, newOctave, isMinor)
		// eg. Do Re Mi
		const noteSound = getNoteSound(noteFloat, isMinor)
*/
		
		// now fetch the other data...
		// const noteObject = GENERAL_MIDI_BY_NAME.get(noteNumberForMIDI)
		const friendlyNoteName = getFriendlyNoteName( noteName ) 
	
		// Read the active input mode's gate signal (mouth by default, or eyebrows in brow-gate mode)
		const gateController = this.inputModeData?.options?.gateController ?? options.gateController ?? "mouth"
		const lipPercentage = readFaceGateSignal(prediction, gateController)
		const gateVolumeRatio = gateController === "mouth" ? prediction.mouthVolumeRatio : undefined
				
		// volume is an log of this
		// const amp = clamp( easeInSine(lipPercentage), 0, this.options.maximumAmplitude ) * Math.min(1 - this.percentageDead, 0 ) //- 0.1
		const amp = clamp( easeInSine(lipPercentage), 0, this.options.maximumAmplitude ) * Math.max(1 - this.percentageDead, 0 )

		this.singing = amp >= options.mouthCutOff


		// console.info( "Sing emotion",this.emoticon, { chords, noteName, noteSound, pitchBend, 
		// 	octaveNumber, newOctave,
		// 	noteNumber,
		// 	noteName,
		// 	noteSound,
		// 	noteNumberForMIDI,
		// 	friendlyNoteName, noteObject
		// })

		
		// you want the scale to be from 0-1 but from 03-1
		// Shown as a live marker on the mouth dynamics graph.
		this.mouthCurvePosition = getLipCurvePosition(lipPercentage, options, gateVolumeRatio)
		// AudioParams throw on NaN, so bad options or tracking data fall back to silence
		let newVolume = options.maximumAmplitude * getLipVolume(lipPercentage, options, gateVolumeRatio) * Math.max(1 - this.percentageDead, 0) || 0
		let note = -1
		
		// cache existing 
		this.lastNote = this.note
		this.lastNoteName = this.noteName
		this.lastNoteSound = this.noteSound 
		this.lastNoteNumber = this.noteNumber 
		this.lastNoteFriendlyName = this.noteFriendlyName
		this.lastEmoticon = this.playingEmoticon

		// save new
		this.note = noteNumber
		this.noteName = noteName
		this.noteSound = noteSound
		this.noteNumber = noteNumberForMIDI
		this.noteFriendlyName = friendlyNoteName
		this.playingEmoticon = this.emoticon

		this.octave = newOctave

		this.setNoteColour(noteName)
		// console.log("lipPercentage", lipPercentage, "amp", amp, "logAmp", logAmp, "cutOff",  options.mouthCutOff, "prediction", prediction)
		
		// console.log("Person", prediction.yaw , yaw)
		// console.log("singing",this.singing, {amp,cut: options.mouthCutOff,logAmp}, this)
		// console.log("Person", {lipPercentage, yaw, pitch, amp, logAmp})

		// MOUTH GATE ==========================
		
		// If we have an instrument and singing is enabled
		if ( this.activeInstrument && this.singing )
		{
			// here is where we need to do our majic
			// play a note from the collection
			note = this.activeInstrument[ noteName ]
			if (note)
			{
				played.push(note)
			}else{
				//console.log("note not found!", {noteName, roll, octave:this.octave, isMinor})
			}

			const isFreshAttack = !this.active
			if (isFreshAttack)
			{
				// fresh note playing
				this.active = true
				this.setState(STATE_INSTRUMENT_ATTACK)

			}else{
				
				// already playing so we continue the note
				// or if it has changed pitch, re-attack
				this.setState( hasNoteChanged ? 
					STATE_INSTRUMENT_ATTACK : 
					STATE_INSTRUMENT_SUSTAIN
				)
			}
			
			// curve
			// newVolume = options.ease( newVolume )
			// smooth (removes some clicks)
			// newVolume = Math.round( newVolume * this.precision ) / this.precision 
			// rescale for 0.3->1
			// newVolume = this.mouthScale( newVolume )
			// always prevent gain going over 1
			// increase in volume?
			// newVolume *= 0.33
			
			// newVolume = Math.round( newVolume * options.precision * 10 ) / (options.precision * 10) 
			// newVolume = parseFloat( newVolume.toFixed( options.precision)) 
			
			// send out some MIDI yum yum noteName && 
			// if (this.hasMIDI && !this.active)
			if (this.options.sendMIDI && this.hasMIDI)
			{
				// https://github.com/djipco/webmidi/blob/develop/src/Output.js
				//console.log("MIDI",amp, noteNumber, INSTRUMENT_NAMES.length, noteName, this.midiChannel)

				// This runs every frame, so only a fresh attack or a new note sends a note-on.
				// NB. not this.state, which reports ATTACK for two frames after a note change
				if (isFreshAttack || this.sungMIDINote?.noteName !== noteName)
				{
					// https://webmidijs.org/api/classes/Output#playNote
					this.playSungMIDINote(noteName)
				}

				if (this.isMIDIActive)
				{
					//this.midi.sendKeyAftertouch(noteName, (eyeDirection + 1 ) * 0.5 )
					// this.midi.setPitchBend( eyeDirection )
				}else{
					this.midiActive = true
				}
				
				// // Use eye direction as a modifier for the sound
				// if (eyeDirection !== 0)
				// {
				// 	// Midi pitch bending with eyes!
				// 	// Pitch bending eyes!
				// 	//this.midi.setPitchBend( eyeDirection )
				// 	this.midi.sendKeyAftertouch(noteName, (eyeDirection + 1 ) * 0.5 )
				// }
			}else if (this.sungMIDINote){
				// MIDI was switched off while a note was held
				this.stopSungMIDINote()
			}
			
			this.isMouthOpen = true
			
		}else if ( amp > options.mouthSilence && amp < options.mouthCutOff ){

			// SINGING! 
			// dampen the sound to silence
			// this.gainNode.gain.value = 0
			//const destinationVolume  = 0 // logAmp
			
			// newVolume = this.gainNode.gain.value + (destinationVolume - this.gainNode.gain.value) * options.volumeRate
			newVolume = 0
			this.isMouthOpen = true
			if (this.active)
			{
				// already playing so release it
				this.active = false
				this.setState(STATE_INSTRUMENT_DECAY)
				
			}else{

				this.setState(STATE_INSTRUMENT_RELEASE)
				// this.setState(STATE_INSTRUMENT_ATTACK)
				// this.setState(STATE_INSTRUMENT_DECAY)
				
				// If the user has stopped singing we need to stop the midi too!
				if (this.sungMIDINote)
				{
					this.stopSungMIDINote()
					this.midiActive = false
				}
			}
		
		}else{

			this.setState(STATE_INSTRUMENT_SILENT)
			if (this.sungMIDINote) this.stopSungMIDINote()

			// no instrument available or mouth totally closed
			newVolume = 0
			this.isMouthOpen = false
			this.active = false
			this.Value = 1
			// no instruments in memory yet... play silence?
		}

		//console.log("Singing", {newOctave, newVolume, amp,isMinor, noteName, friendlyNoteName, noteSound, noteNumberForMIDI, lipPercentage, pitch, roll, rolled, eyeDirection, hasNoteChanged })
		
		// smooth this down
		// try and smooth the volume if it is fading out...
		// if ( this.gainNode.gain.value > newVolume)
		// {
		// 	// volume decrease fades
			//this.gainNode.gain.value = this.gainNode.gain.value + (newVolume - this.gainNode.gain.value) * options.volumeRate
		
		// }else{

		// 	this.gainNode.gain.value = this.gainNode.gain.value + (newVolume - this.gainNode.gain.value) * 0.9
		// 	// volume in direct
		// 	// this.gainNode.gain.value = newVolume
		// }
		// this.gainNode.gain.value = newVolume
		//console.log("Gain", this.gainNode.gain.value, "newVolume", newVolume, "Precision", this.precision )
		
		this.noteVelocity = newVolume
		const expression = this.gainNode.gain
		if (expression.setTargetAtTime) expression.setTargetAtTime(newVolume, this.gainNode.context.currentTime, newVolume > expression.value ? EXPRESSION_RISE_TIME : EXPRESSION_FALL_TIME)
		else expression.value = newVolume

		this.yaw = yaw
		this.pitch = octaveNumber
		this.roll = noteNumber

		// update melodies
		// this.personalProgress

		// TODO: Return all notes played
		return {
			played,
			yaw, 
			pitch: octaveNumber, 
			roll: noteNumber, 
			hue:this.defaultHue,

			lipPercentage,
			eyeDirection,

			octaveNumber,
			noteNumber,
			octave:newOctave,
			friendlyNoteName,
			note,
			noteNumberForMIDI,
			noteName,
			
			afterTouch,
			pitchBend,

			volume:newVolume,

			singing:this.singing,
			mouthOpen: this.isMouthOpen,
			active:this.active,
			state:this.state
		}
	}

	setNoteDateFromCommand(command){
		//console.log("Person:setNoteDateFromCommand Intercepted command via MIDI", command)
		//noteName = getMIDINoteNumberAsName(command.noteNumber)
		this.noteName = command.noteName
		this.noteNumber = command.noteNumber
		this.setNoteColour(command.noteName)
		// to use the gate as a throttle for the velocity too...
		// this.noteVelocity = command.velocity * 0.01	
		this.noteVelocity *= command.velocity * 0.01	
	}

	setMIDIRootNoteOverride(noteNumber, velocity = 1){
		if (!Number.isFinite(noteNumber))
		{
			return this.midiRootNoteOverride
		}

		this.midiRootNoteOverrides.delete(noteNumber)
		this.midiRootNoteOverrides.set(noteNumber, {
			noteNumber,
			velocity
		})
		this.midiRootNoteOverride = noteNumber
		return this.midiRootNoteOverride
	}

	clearMIDIRootNoteOverride(noteNumber = null){
		if (Number.isFinite(noteNumber))
		{
			this.midiRootNoteOverrides.delete(noteNumber)
		}else{
			this.midiRootNoteOverrides.clear()
		}

		let nextOverride = null
		for (const override of this.midiRootNoteOverrides.values())
		{
			nextOverride = override.noteNumber
		}
		this.midiRootNoteOverride = nextOverride
		return this.midiRootNoteOverride
	}

	getInstrumentPanelPresetKey(details = {}){
		return [
			this.activeInstrument?.instruments?.[0]?.host?.engine ?? '',
			this.instrumentType,
			this.activeInstrument?.name ?? "loading",
			details.presetName ?? this.presetName ?? "",
			details.instrumentPack ?? this.options.instrumentPack ?? ""
		].join(":")
	}

	get instrumentType(){
		if (this.activeInstrument?.instruments?.[0]?.host) return INSTRUMENT_TYPE_COMPOSITE
		return normalisePersonInstrumentType(this.options.defaultInstrument)
	}

	setInstrumentType(type){
		if (this.activeInstrument?.instruments?.[0]?.host) return Promise.resolve(this.activeInstrument)
		const instrumentType = normalisePersonInstrumentType(type)
		const changeInstrument = async () => {
			if (!this.activeInstrument?.setInstrument || instrumentType === this.instrumentType)
			{
				return this.activeInstrument
			}

			const performanceMode = this.activeInstrument.performanceMode
			this.dispatchPersonEvent(EVENT_INSTRUMENT_LOADING, { progress:0, instrumentName:instrumentType })

			const instrumentOptions = {
				...this.options,
				fmPresets:this.fmPresets,
				preload:false,
				offlineAudioContext:this.offlineAudioContext,
				defaultInstrument:instrumentType,
				defaultPreset:0
			}
			const polyphony = Math.max(MAX_CHORD_VOICE_COUNT, this.activeInstrument.polyphony || 0)
			const instruments = instrumentType === INSTRUMENT_TYPE_COMPOSITE ?
				await Promise.all(Array.from({length:polyphony}, () => this.instrumentFactory.createCompositeInstrument(instrumentOptions))) :
				null
			const instrument = instruments?.[0] ?? await createInstrumentFromData(this.audioContext, {
				...instrumentOptions,
				type:instrumentType
			})
			const presets = await instrument.getPresets()
			const firstPreset = presets[0]
			if (instruments)
			{
				await this.activeInstrument.setInstruments(instruments)
			}else{
				await this.activeInstrument.setInstrument(instrument, {}, polyphony)
			}
			this.activeInstrument.performanceMode = performanceMode
			this.setOptions({ defaultInstrument:instrumentType, defaultPreset:0 })

			if (firstPreset !== undefined)
			{
				await this.loadPreset(firstPreset)
			}else{
				await this.setupInstrumnentForm({
					instrument:this.activeInstrument,
					instrumentName:instrumentType,
					presetName:"",
					presetTitle:instrumentType
				})
			}
			this.dispatchPersonEvent(EVENT_PERSON_OPTIONS_CHANGED, {
				person:this,
				options:{ defaultInstrument:instrumentType, defaultPreset:0 }
			})
			this.dispatchPersonEvent(EVENT_INSTRUMENT_LOADING, { progress:1, instrumentName:instrumentType })
			return this.activeInstrument
		}

		const instrumentChange = this.instrumentChangePromise.then(changeInstrument, changeInstrument)
		this.instrumentChangePromise = instrumentChange.catch(() => {})
		return instrumentChange
	}

	markInstrumentPanelDirty(details = {}){
		const nextPresetKey = this.getInstrumentPanelPresetKey(details)
		this.isInstrumentPanelDirty = this.instrumentPanelPresetKey !== nextPresetKey
		return this.isInstrumentPanelDirty
	}

	setInstrumentDetails(details = {}){
		this.presetTitle = details.presetTitle
		this.presetName = details.presetName
		this.loadingInstrumentTitle = null
		this.loadingInstrumentProgress = 0

		// you have to dispatch the event from an element!
		this.dispatchPersonEvent(EVENT_INSTRUMENT_CHANGED, details )
	}

	async setupInstrumnentForm( details ){
		this.applyInstrumentPlayMode()
		this.setInstrumentDetails(details)
		this.markInstrumentPanelDirty(details)
		this.setupInstrumentPanelShell()

		if (this.isFormShowing)
		{
			await this.refreshInstrumentPanelIfDirty()
		}
	}

	/**
	 * Load a sample using one of the prebuilt methods
	 * @param {String} method - name of the function to call
	 * @param {Function} progressCallback - method to invoke on loading progress
	 * @returns instrument
	 */
	async loadPresetByMethod(method="loadRandomPreset", progressCallback=null){
		if (this.instrumentType === INSTRUMENT_TYPE_FM)
		{
			const presets = await this.activeInstrument.getPresets()
			const current = Math.max(0, this.activeInstrument.activePresetIndex)
			const index = method === 'loadRandomPreset' ? Math.floor(Math.random()*presets.length) :
				method === 'loadNextPreset' ? (current+1)%presets.length :
				method === 'loadPreviousPreset' ? (current+presets.length-1)%presets.length : current
			this.instrumentLoadedAt = this.now
			return this.loadPreset(index, presets[index], progressCallback)
		}
		
		// NB. IMMEDIATELY set this to prevent multiple calls
		this.instrumentLoadedAt = this.now

		if (method==="loadRandomPreset")
		{
			const randomPresetName = getRandomPresetForPerson(this.playerNumber)
			const randomPresetTitle = getInstrumentTitle(randomPresetName) ?? `${randomPresetName}`
			this.loadingInstrumentTitle = randomPresetTitle
			this.loadingInstrumentProgress = 0
			this.dispatchPersonEvent(EVENT_INSTRUMENT_LOADING, { progress:0, instrumentName:randomPresetName, presetTitle:randomPresetTitle })
			this.activeInstrument = await this.loadPreset( randomPresetName, randomPresetTitle, progressCallback )
			this.dispatchPersonEvent(EVENT_INSTRUMENT_LOADING, { progress:1, instrumentName:randomPresetName, presetTitle:randomPresetTitle })
			
			// console.info("Person "+this.playerNumber+" instrument changed", this.activeInstrument )
		}else{
				
			// this has lost it's scope...
			this.activeInstrument = await this.activeInstrument[method]( ({progress,instrumentName}) => {
				const progressValue = getProgressValue(progress)
				progressCallback && progressCallback( progressValue )
				this.dispatchPersonEvent(EVENT_INSTRUMENT_LOADING, { progress:progressValue, instrumentName })
			} )
			
		}

		if (method !== "loadRandomPreset")
		{
			await this.setupInstrumnentForm({
				instrument:this.activeInstrument,
				instrumentName:this.activeInstrument.instrumentName,
				instrumentPack:this.options.instrumentPack,
				presetName:this.activeInstrument.instrumentName,
				presetTitle:this.activeInstrument.title
			})
		}
		return this.activeInstrument
	}

	/**
	 * Provide this Person with a random instrument
	 * @param {Function} progressCallback Method to call once the instrument has loaded
	 */
	async loadRandomPreset(progressCallback){
		return this.loadPresetByMethod("loadRandomPreset", progressCallback)
	}

	/**
	 * Provide this Person with a the previous instrument in the list
	 * @param {Function} progressCallback Method to call once the instrument has loaded
	 */
	async loadPreviousPreset(progressCallback){
		return this.loadPresetByMethod("loadPreviousPreset", progressCallback)
	}

	/**
	 * Provide this Person with a the subsequent instrument in the list
	 * @param {Function} progressCallback Method to call once the instrument has loaded
	 */
	async loadNextPreset(progressCallback){
		return this.loadPresetByMethod("loadNextPreset", progressCallback)
	}

	/**
	 * Reload ALL instruments for this user
	 * NB. If we have swapped the instrument pack we can use this method
	 * to reload the same instrument but with the new samples
	 * @param {Function} progressCallback Method to call once the instrument has loaded
	 */
	async reloadPreset(progressCallback){
		return this.loadPresetByMethod("reloadPreset", progressCallback)
	}
	
	/**
	 * Load a specific patch for this Person's active instrument
	 * @param {String} presetNameOrIndex Name of the standard instrument to load
	 * @param {String} presetTitle Title of the standard instrument to load
	 * @param {Function} progressCallback Method to call once the instrument has loaded
	 */
	async loadPreset(presetNameOrIndex, presetTitle, progressCallback){

		const allPresets = await this.activeInstrument.getPresets()
		let presetIndex = 0

		if (!this.activeInstrument)
		{
		   throw Error("Person.loadPreset("+presetNameOrIndex+") failed, no active instrument")  
		}

		if (Number.isInteger(presetNameOrIndex))
		{
			presetIndex = presetNameOrIndex
			presetNameOrIndex = allPresets[presetNameOrIndex]
			
		}else{
			presetIndex = allPresets.indexOf(presetNameOrIndex)
		}
		
		// always remove the suffixes?
		const instrumentNameRefined = this.instrumentType === INSTRUMENT_TYPE_FM ?
			presetNameOrIndex : presetNameOrIndex.replace("-mp3", "")

		// if there is no title set, it can mean that either :
		// a. this preset is NOT one of the instruments
		// b. the preset is passed in as a number
		if (!presetTitle)
		{
			presetTitle = getInstrumentTitle(presetNameOrIndex) ?? presetNameOrIndex
		}

		this.loadingInstrumentTitle = presetTitle
		this.loadingInstrumentProgress = 0

		
		// console.log("Loading instrument",instrumentName, presets)

		// ensure that the instrument is accissilbe
		//const generalMIDIInstrumentId = presets.indexOf(instrumentNameRefined)
		// if ( generalMIDIInstrumentId  < 0 )
		// {
		// 	throw Error("Person.loadInstrument("+instrumentName+") failed")
		// }

		const instrumentPack = this.options.instrumentPack
		//console.log(generalMIDIInstrumentId, "Person loading instrument "+instrumentName + '>' + instrumentPack + +" via sampleplayer")
		
		const details = { 
			presetIndex, 
			presetTitle, 
			presetName:instrumentNameRefined, 
			instrumentPack 
		}

		const instrument = await this.activeInstrument.loadPreset(instrumentNameRefined, instrumentPack, progress => {
			const progressValue = getProgressValue(progress)
			this.loadingInstrumentProgress = progressValue
			progressCallback && progressCallback( progressValue )
			this.dispatchPersonEvent(EVENT_INSTRUMENT_LOADING, {...details, progress:progressValue})
		} )

		await this.setupInstrumnentForm(details)
		return this.activeInstrument
	}

	/**
	 * Create the Audio wiring for this person with these options
	 * this also includes any filters and effect nodes that the
	 * other facial features can 
	 * @param {AudioContext} audioContext 
	 */
	async setupAudio(audioContext, destinationNode, instrumentManager, offlineAudioContext=null, presetIndex=0, players=1 ){

		if (!audioContext)
		{
			throw Error("Audio Context was not provided")
		}

		if (!destinationNode)
		{
			throw Error("Destination GainNode was not provided")
		}

		const instrumentFactory = instrumentManager.factory
		if (!instrumentFactory)
		{
			throw Error("An InstrumentFactory instance was not provided")
		}

		this.audioContext = audioContext
		this.offlineAudioContext = offlineAudioContext
		this.instrumentFactory = instrumentFactory
		
		// this controls the amplitude and connects to the mouth ui
		this.gainNode = audioContext.createGain()
		this.gainNode.gain.value = 0

		// this is where all this user's audio is routed
		this.outputNode = this.gainNode


		if (this.options.useDelay)
		{
			// DELAY : Feedback smooths out the audio
			const delayNode = audioContext.createDelay( this.options.delayLength )
			const feedbackNode = audioContext.createGain()
			delayNode.delayTime.value = this.options.delayTime
			feedbackNode.gain.value = this.options.feedback
			
			this.outputNode.connect(feedbackNode)
			// connect gain to delay (delay feeds back)
			feedbackNode.connect(delayNode)
			// connect the delay node to the output
			delayNode.connect( feedbackNode )
			delayNode.connect( this.outputNode )
			// and back in tot he feedback?
			// delayNode.connect(destinationNode)
			this.delayNode = delayNode
			this.outputNode = delayNode
		}

		// allow stereo pannning...
		// NB. This is actually quite a greedy method
		if (this.options.stereoPan)
		{
			this.stereoNode = audioContext.createStereoPanner()
			this.outputNode.connect(this.stereoNode)
			this.outputNode = this.stereoNode
			//console.log("stereoNode", this.stereoNode.pan.value )
		}

		if (this.options.drawNose)
		{
			this.noseNode = audioContext.createDynamicsCompressor()
			// this.noseNode.threshold.value = -100
			// this.noseNode.knee.value = 40
			// this.noseNode.ratio.value = 12
			// this.noseNode.attack.value = 0
			// this.noseNode.release.value = 0.25
			this.outputNode.connect(this.noseNode)
			this.outputNode = this.noseNode
		}
		this.eyebrowEffects = new PersonEyebrowEffects(audioContext)
		this.eyebrowEffects.update(this.data, this.options)
		this.outputNode.connect(this.eyebrowEffects.input)
		this.outputNode = this.eyebrowEffects.output

		// Keep expression gain separate from user trim: expression is rewritten
		// every prediction frame, while trim must remain stable.
		this.trimNode = audioContext.createGain()
		this.trimNode.gain.value = this.trimLevel
		this.outputNode.connect(this.trimNode)
		this.trimNode.connect(destinationNode)
		this.outputNode = this.trimNode

		// defaultInstrument:INSTRUMENT_TYPE_OSCILLATOR
		const defaultInstrumentType = normalisePersonInstrumentType(this.options.defaultInstrument)
		
		const defaultInstrumentOptions = {
			...this.options,
			voicePerson:this,
			preload:false,
			offlineAudioContext,
			defaultPreset:presetIndex ?? this.options.defaultPreset ?? 0,
			defaultInstrument:defaultInstrumentType
		}		

		// create a sample player, oscillator add all other instruments		
		// Add as manny instruments as you like
		//- instrumentFactory.loadInstrumentByName()
		//- const rompler = await instrumentFactory.loadInstrumentByType( INSTRUMENT_TYPE_SOUNDFONT )
		const defaultInstruments = await Promise.all(Array.from({length:getVoicesPerPerson(players, MAX_CHORD_VOICE_COUNT)}, () => instrumentFactory.createVoiceInstrument(defaultInstrumentOptions)))
		const defaultInstrument = defaultInstruments[0]
		// const defaultInstrument = await instrumentFactory.loadInstrumentByType( INSTRUMENT_TYPE_OSCILLATOR, defaultInstrumentOptions, 0 )	
		// const defaultInstrument = await instrumentFactory.loadInstrumentByType( this.options.defaultInstrument ?? INSTRUMENT_TYPE_OSCILLATOR, defaultInstrumentOptions, 0 )	
		const chordInstrument = await instrumentFactory.loadInstrumentByType( INSTRUMENT_TYPE_CHORD, defaultInstrumentOptions, 0 )	
		// const midiInstrument = await instrumentFactory.loadInstrumentByType( INSTRUMENT_TYPE_MIDI )
		// const defaultInstrument = await createInstrumentFromData( audioContext, {type:INSTRUMENT.TYPE_OSCILLATOR})
		// const chordInstrument = await createInstrumentFromData( audioContext, {type:INSTRUMENT.TYPE_CHORD})

		// wait for instrument data to be avaiable
		await defaultInstrument.loaded
		await chordInstrument.loaded

	
		// console.warn(samplePlayerOptions.defaultPreset, "Person created with active instrument", this.activeInstrument, {options:this.options, samplePlayerOptions} )
		// this.samplePlayer = this.setMainInstrument( this.addInstrument( new SoundFontInstrument(audioContext, samplePlayerOptions) ) )
		// this.addInstrument( new OscillatorInstrument(audioContext, this.gainNode) )
		// this.addInstrument( new WaveGuideInstrument(audioContext, this.gainNode) )
		// this.addInstrument( new YoshimiInstrument(audioContext, this.gainNode) )

		// this.samplePlayer = this.setMainInstrument( this.addInstrument( defaultInstrument ))
		this.setMainInstrument( chordInstrument )
		// this.setMainInstrument( this.addInstrument( defaultInstrument ))
		
		// load an instrument into the chordPlayer
		if (defaultInstruments[0]?.host || defaultInstrumentType === INSTRUMENT_TYPE_COMPOSITE)
		{
			await chordInstrument.setInstruments(defaultInstruments)
		}else{
			await chordInstrument.setInstrument(defaultInstrument, {}, MAX_CHORD_VOICE_COUNT)
		}
		
		// console.error("Person created with active instrument", this.activeInstrument, {defaultInstrument}, {options:this.options, defaultInstrumentOptions} )	

		// load the default preset
		const defaultPreset = await this.loadPreset( defaultInstrumentOptions.defaultPreset )
		this.audioReady = true
		return this.playerNumber
	}

	/**
	 * Inject an instrument to be used by this person
	 * @param {Instrument} instrument 
	 */
	addInstrument( instrument ){

		this.instruments.push( instrument )
		// FIXME: Also connect for changes to instrument
		return instrument
	}

	/**
	 * Add instrument to pool and set as master
	 * @param {Instrument} instrument 
	 */
	setMainInstrument( instrument ){

		// disconnect any existing
		if (this.activeInstrument)
		{
			this.activeInstrument.audioNode.disconnect(this.gainNode)
		}

		// directly to fader
		instrument.audioNode.connect(this.gainNode)
		
		// save for later reference
		this.activeInstrument = this.addInstrument( instrument )

		// console.warn("Person setMainInstrument", this.activeInstrument, {instrument} )

		return instrument
	}

	/**
	 * Set the MIDI channel to use for this Person
	 * @param {Function} midiDevice MIDI implementation
	 * @param {String} channel MIDI CHannel to dispatch MIDI events to
	 */
	setMIDI(midiDevice, channel="all"){
		this.midiChannel = channel
		this.midi = midiDevice
		if (this.midiPlayer)
		{
			this.midiPlayer.channel = channel
			this.midiPlayer.connectMIDI(midiDevice)
		}else{
			this.midiPlayer = new MIDIInstrument(this.audioContext, midiDevice, channel)
			this.addInstrument( this.midiPlayer )
		}
		//console.log("MIDI set for person", this, "Channel:"+channel, {midi,channel, hasMIDI:this.hasMIDI } )
	}

	/**
	 * send a single midi command to all active instruments
	 * @param {String} methodName - method to call on the instrument
	 * @param  {...any} values 
	 */
	sendMIDI( methodName="noteOn", ...values ){
		this.instruments.forEach( instrument => {
			// console.log("PLAY:", methodName, instrument, {values} )
			//instrument[methodName].apply( null, values )
		})
	}

	stopAllNotes(){
		const activeMIDINotes = Array.from(this.activeNotes?.keys?.() ?? [])
		this.active = false
		this.singing = false
		this.setState(STATE_INSTRUMENT_SILENT)
		this.clearMIDIRootNoteOverride()
		this.activeNotes.clear()
		this.inputModeData?.resetState?.(this.inputModeState)
		this.frameInputEvents = []
		this.activeStrumNotes = []
		if (this.sungMIDINote) this.stopSungMIDINote()

		this.instruments.forEach(instrument => {
			instrument?.noteOff?.()
			instrument?.allNotesOff?.()
		})

		if (this.hasMIDI)
		{
			const midiStopOptions = this.getMIDIPortOptionsForPlayback({ release: 0 })
			for (const noteNumber of activeMIDINotes)
			{
				this.getMIDIOutputsForPlayback().forEach(output => {
					sendGuardedMIDIOutput(output, 'stopNote', noteNumber, midiStopOptions, 'person-stopAllNotes')
				})
			}
			this.getMIDIOutputsForPlayback().forEach(output => {
				stopActiveMIDIOutputNotes(output, 'person-stopAllNotes')
			})
		}
	}

	// --- EVENTS --------------------------------------------------------------


	/**
	 * Called when this Person is created
	 * and a prediction has been made abiout the user
	 */
	onBirthed(){
		this.reset()
		// console.info("Person Birthed", this)
		this.dispatchPersonEvent(EVENT_PERSON_BORN, { person:this })
	}


	onLost(){
		// console.info("Person Lost at "+this.deadForDuration )
		//this.dispatchEvent(EVENT_PERSON_DEAD, { person:this })
	}

	/**
	 * Person has finally died - change preset?
	 */
	onDead(){
		// console.info("Person Killed at "+this.deadForDuration )
		this.createdAt = -1
		this.isUserActive = false
		this.dispatchPersonEvent(EVENT_PERSON_DEAD, { person:this })
	}

	/**
	 * Touch BEGIN
	 * stores coordinates of the system in order for gestures
	 * @param {Event} event 
	 */
	onFaceTouchStart(event){
		
		event.preventDefault()

		this.pointerDownAt = this.now
		this.inputCoordinates.x = event.clientX
		this.inputCoordinates.y = event.clientY

		document.addEventListener('pointerup',this.onFaceTouchEnd, {once:true})
		document.addEventListener('pointercancel', this.onFaceTouchEnd, {once:true})
		
		// start mouse pressure animation
		// drawMousePressure( 0, this.options.mouseHoldDuration )
	}

	/**
	 * Touch END
	 * @param {Event} event 
	 */
	onFaceTouchEnd(event){
			
		event.preventDefault()
		
		// just in case there are reemnants
		document.removeEventListener('pointerup', this.onFaceTouchEnd )
		document.removeEventListener('pointercancel', this.onFaceTouchEnd )
		
		// Gestures -----
		// if someone just keeps the finger on the screen...
		if (this.isPointerDown)
		{	
			// should this trigger something else depending on time?
			// const elapsed = this.mouseDownFor
		
			// long press so show the form cept it shouls already be visible
			// this is called in update() via onButtonHeld()
			// this.showForm()

		}else{

			const xTravel = event.clientX - this.inputCoordinates.x
			const yTravel = event.clientY - this.inputCoordinates.y
			
			if (Math.abs(xTravel) > this.options.mouseGestureDistance)
			{
				//console.log("Swipe ", xTravel < 0 ? 'l' : 'r', xTravel)
				xTravel < 0 ? 
					this.loadPreviousPreset() : 
					this.loadNextPreset()

			}else if (Math.abs(yTravel) > this.options.mouseGestureDistance){

				//console.log("Swipe down", yTravel < 0 ? 'u' : 'd', yTravel )

			}else{

				// Quick tap so don't show the form, instead change instrument directly
				this.loadRandomPreset()
			}
		}

		// reset it
		this.pointerDownAt = -1
		this.mouseHeldAt = -1

		// drawMousePressure( 1, this.options.mouseHoldDuration )	
	}

	onButtonHeld(){
		this.mouseHeldAt = this.now
		// drawMousePressure( 1, this.options.mouseHoldDuration )
		this.showForm()
	}

	onInstrumentChangeRequested(){
		this.loadNextPreset()
	}

	/**
	 * Mode button below a user head was pressed
	 */
	onOperatingModeChangeRequested(){
		this.setPlayMode(this.nextPlayMode)
		
		if (this.cancelController)
		{
			this.cancelController.abort()
		}
		this.cancelController = new AbortController()
		document.addEventListener('pointerup',this.onOperatingModeDetermined, {once:true, signal:this.cancelController.signal })
		document.addEventListener('pointercancel', this.onOperatingModeDetermined, {once:true, signal:this.cancelController.signal })
		console.info("onOperatingModeDetermined play mode requested", this.playMode, this )
	}

	onOperatingModeDetermined(event){
		console.info("onOperatingModeDetermined play mode updated", this.playMode, this )
		this.cancelController.abort()
		document.removeEventListener('pointerup',this.onOperatingModeDetermined )
		document.removeEventListener('pointercancel', this.onOperatingModeDetermined )
		this.cancelController = null
	}

	/**
	 * Emoji button above a user head was pressed
	 */
	onInputModeChangeRequested(){
		this.inputMode++
		
		if (this.cancelController)
		{
			this.cancelController.abort()
		}
		this.cancelController = new AbortController()
		document.addEventListener('pointerup',this.onInputModeDetermined, {once:true, signal:this.cancelController.signal })
		document.addEventListener('pointercancel', this.onInputModeDetermined, {once:true, signal:this.cancelController.signal })
		
		console.info("onInputModeDetermined input mode updating", this.inputModeData?.description, this )
	}

	onInputModeDetermined(){
		console.info("onInputModeDetermined input mode updated", this.inputModeData?.description, this )
		this.cancelController.abort()
		document.removeEventListener('pointerup',this.onInputModeDetermined )
		document.removeEventListener('pointercancel', this.onInputModeDetermined )
		this.cancelController = null
	}

	/**
	 * Note text button above a user head was pressed
	 */
	onInputTypeChangeRequested(){
		this.toggleChordDisplayMode()
			
		if (this.cancelController)
		{
			this.cancelController.abort()
		}
		this.cancelController = new AbortController()
		document.addEventListener('pointerup',this.onInputTypeDetermined, {once:true, signal:this.cancelController.signal })
		document.addEventListener('pointercancel', this.onInputTypeDetermined, {once:true, signal:this.cancelController.signal })
		
		console.info("onInputTypeDetermined chord display updating", this.options.showChordNames, this )
	}

	onInputTypeDetermined(){
		console.info("onInputTypeDetermined chord display updated", this.options.showChordNames, this )
		this.cancelController.abort()
		document.removeEventListener('pointerup',this.onInputTypeDetermined )
		document.removeEventListener('pointercancel', this.onInputTypeDetermined )
		this.cancelController = null
	}

	onInstrumentInput(event) {
		event.preventDefault()
		const target = event.target
		const option = target.dataset.personOption
		const action = target.dataset.personAction
		if (action === 'dx7File')
		{
			const file = target.files?.[0]
			if (!file) return
			const setStatus = message => {
				const status = this.controls?.querySelector('[data-dx7-status]')
				if (status) status.textContent = message
			}
			target.disabled = true
			setStatus('Loading DX7 presets…')
			this.loadDX7File(file).then(count => {
				setStatus(`Loaded ${count} DX7 preset${count === 1 ? '' : 's'}.`)
			}).catch(error => setStatus(error.message)).finally(() => {
				target.disabled = false
				target.value = ''
			})
			return
		}
		if (option || action)
		{
			if (action === "faceModel") {
				const file = target.files?.[0]
				target.value = ""
				if (file) this.loadFaceModel?.(file)
				return
			}
			if (action === "disableFaceModel") return this.loadFaceModel?.(null)
			const value = action === "displayName" ? target.value : this.parsePanelOptionValue(target)
			if (option)
			{
				this.setPanelOption(option, value)
			}else{
				Promise.resolve(this.setPanelAction(action, value)).catch(error => {
					console.error(`Failed to apply Person panel action "${action}"`, error)
					this.markInstrumentPanelDirty()
					this.refreshInstrumentPanelIfDirty().catch(refreshError => {
						console.error("Failed to restore instrument panel", refreshError)
					})
				})
			}
			return
		}
		const id = target.id
		const instrument = target.value
		const title = target.textContent
		this.hideForm()
		// FIXME: load the instrument first?
		this.loadPreset(instrument, title ?? id)
	}

	onLeftEyeOpen( timeClosedFor ){
		// console.error( "onLeftEyeOpen", {timeClosedFor} ) 
		
	}

	onLeftEyeClose( timeClosed ){
		// console.error( "onLeftEyeClose", {timeClosed} ) 
		
	}

	onRightEyeOpen( timeClosedFor ){
		// console.error( "onRightEyeOpen", {timeClosedFor} ) 
		
	}

	onRightEyeClose( timeClosed ){
		// console.error( "onRightEyeClose", {timeClosed} ) 
	}

	async loadEyeGesturePreset(action){
		if (!this.activeInstrument || this.instrumentLoading || this.eyeInstrumentLoading) return
		this.eyeInstrumentLoading = true
		try {
			const instrument = this.activeInstrument
			const voice = instrument.instruments?.[0] ?? instrument
			const presets = voice.isGeneralMIDIBank === false ? await instrument.getPresets() : null
			const choices = presets ? presets.map((_, index) => index) : getPersonInstrumentChoices(this.playerNumber)
			const index = choosePersonInstrument(choices, instrument.activePresetIndex, action)
			if (index == null) return
			await this.loadPreset(index, presets ? String(presets[index]?.title ?? presets[index]?.name ?? presets[index]) : getInstrumentTitle(index))
		} finally {
			this.eyeInstrumentLoading = false
		}
	}

	// --- FORM --------------------------------------------------------------

	/**
	 * Create the instrument panel HTML for this user's instrument
	 * Using ACTIVE instrument - don't assume it's samplePlayer
	 * and other settings specific to this person. Needs to be done per person
	 */
	setupInstrumentPanelShell(){
		if ( !this.instrumentPanel )
		{
			throw Error("Instrument panel was not registered so no instument list can be determined")
		}
		
		if (!this.controls)
		{
			throw Error("The instrument panel is missing the required menu element")
		}

		if (!this.isInstrumentPanelInteractive)
		{
			this.presetPanelConnection = addInteractivityToInstrumentPanel( this.controls, event => this.onInstrumentInput(event) )
			createDraggablePanel(this, this.instrumentPanel, this.isLeftSidePanel)
			this.instrumentPanel.hidden = false
			this.isInstrumentPanelInteractive = true
		}

		return true
	}

	async refreshInstrumentPanelIfDirty(){
		if (!this.isInstrumentPanelDirty)
		{
			return false
		}
		return this.setupForm()
	}

	async setupForm(){

		// hideExistingInstruments(this.instrumentPanel)
		this.setupInstrumentPanelShell()
		
		if ( !this.activeInstrument )
		{
			throw Error("Active Instrument was not registered so no presets can be determined")
		}
		
		// fill the sidebar with the presets from this instrument
		const presets = await populateInstrumentPanel( this.instrumentPanel, this.activeInstrument, this )
		this.instrumentPanelPresetKey = this.getInstrumentPanelPresetKey()
		this.isInstrumentPanelDirty = false

		// console.error("ADded interactivity to sidebar", this.toString(), {presets,inputs}, this.controls )

		return true
	}

	/**
	 * This pops up the user side bar control panel
	 */
	showForm(){
		if (!this.isFormShowing)
		{
			this.setupInstrumentPanelShell()
			this.isFormShowing = showPersonalControlPanel( this.id, this.instrumentPanel, this.activePresetIndex )
			this.refreshInstrumentPanelIfDirty().catch(error => {
				console.error("Failed to refresh instrument panel", error)
			})
		}else{
			console.error("was told to open form that is already open")
		}
	}

	/**
	 * Hide this Person's control panel form
	 */
	hideForm(){
		// console.error( "sidebar hiding...", this.id, "closing side bar", this.id, this.instrumentPanel )
		this.isFormShowing = hidePersonalControlPanel( this.id, this.instrumentPanel )
	}

	/**
	 * Hide / Show the Person's control panel form
	 */
	toggleForm(){
		if (this.isFormShowing)
		{
			this.hideForm()
		}else{
			this.showForm()
		}
	}

	
	// DATA Import Export IO --------------------------------------------------------
	
	/**
	 * 
	 * @param {String} data 
	 */
	static parseDataExport( data){
		if (!data)
		{
			return null
		}
		const parts = String(data).split( EXPORT_DELIMITER )
		// part [0] is always PresetIndex
		// part [1] is always instrumentType
		// part [2] is always userMode but may be null or NaN
		
		const shape = {
			preset: parseInt(parts[0]) ?? 12,
			instrumentType: parts[1] ?? INSTRUMENT_TYPE_SOUNDFONT,
			userMode: parseInt(parts[2] ?? -1),
			autoRepeat: parts[3] === undefined ? undefined : parts[3] === "true",
			noteParticleGraphics:parts[4],
			showPointsOverride:parts[5] === undefined ? undefined : normalisePointsOverride(parts[5]),
			headNoteRangeOverride:parts[6] === undefined ? undefined : normaliseHeadNoteRangeOverride(parts[6]),
			headVerticalRangeOverride:parts[7] === undefined ? undefined : normaliseHeadVerticalRangeOverride(parts[7]),
			// Older links stored a numeric lip response here; those read as inherit.
			mouthDynamicsOverride:parts[8] === undefined ? undefined : normaliseMouthDynamicsOverride(parts[8]),
			lipRangeOverride:parts[9] === undefined ? undefined : normaliseLipRangeOverride(parts[9])
		}
				
		console.error( "parseDataExport", {data, parts, shape} )

		return shape
	}

	/**
	 * Create a string based URL style file from the data
	 * @param {Number} presetIndex 
	 * @param {String} instrumentType 
	 * @param {Number} userMode 
	 * @returns 
	 */
	static createDataExport( presetIndex, instrumentType=undefined, userMode=undefined, autoRepeat=undefined, noteParticleGraphics=undefined, showPointsOverride=undefined, headNoteRangeOverride=undefined, headVerticalRangeOverride=undefined, mouthDynamicsOverride=undefined, lipRangeOverride=undefined ){
		return Array.from(arguments).map(value => value ?? '').join(EXPORT_DELIMITER)
	}

	static getQueryPrefixes(personOrIndex=0){
		return getPersonQueryPrefixes(personOrIndex)
	}

	static getQueryOptionMap(){
		return getPersonQueryOptionMap()
	}

	static getQueryOptions(data, prefixes=[]){
		return getPersonQueryOptions(data, prefixes)
	}

	exportData(){
		return Person.createDataExport(
			this.activeInstrument?.activePresetIndex ?? -1,
			this.instrumentType,
			this.userMode,
			this.options.autoRepeat,
			this.options.noteParticleGraphics,
			this.options.showPointsOverride,
			this.options.headNoteRangeOverride,
			this.options.headVerticalRangeOverride,
			this.options.mouthDynamicsOverride,
			this.options.lipRangeOverride
		)
	}

	importData( data ){
		const options = {
			defaultPreset:data.preset,
			defaultInstrument:data.instrumentType
		}
		if (typeof data.autoRepeat === "boolean")
		{
			options.autoRepeat = data.autoRepeat
		}
		if (data.noteParticleGraphics)
		{
			options.noteParticleGraphics = data.noteParticleGraphics
		}
		if (data.showPointsOverride)
		{
			options.showPointsOverride = normalisePointsOverride(data.showPointsOverride)
		}
		if (data.headNoteRangeOverride !== undefined)
		{
			options.headNoteRangeOverride = normaliseHeadNoteRangeOverride(data.headNoteRangeOverride)
		}
		if (data.headVerticalRangeOverride !== undefined)
		{
			options.headVerticalRangeOverride = normaliseHeadVerticalRangeOverride(data.headVerticalRangeOverride)
		}
		if (data.mouthDynamicsOverride !== undefined) options.mouthDynamicsOverride = normaliseMouthDynamicsOverride(data.mouthDynamicsOverride)
		if (data.lipRangeOverride !== undefined) options.lipRangeOverride = normaliseLipRangeOverride(data.lipRangeOverride)
		return options
	}

	/**
	 * 
	 * @param {Object|String} data
	 * @param {String} prefix
	 * @returns {Object}
	 */
	importJSONData( data, prefix='' ){

		if (!data){
			throw Error("No data provided for Person to import")
		}
		const prefixes = prefix ?
			[prefix.endsWith('-') ? prefix.slice(0, -1) : prefix] :
			Person.getQueryPrefixes(this)
		Object.assign(this.options, getPersonQueryOptions(data, prefixes))

		return this.options
	}

	/**
	 * Save this person as something that can be put in the state
	 * @returns {String}
	 */
	exportJSONData(prefix='', asURL=false){
		const data = exportPersonQueryOptions(this, prefix)
		return asURL ? new URLSearchParams(data)  : data
	}

	/**
	 * String representation of this Person
	 */
	toString(){
		return `Person(${this.id}) ${this.activity.toString()} ${this.achievements.toString()}`
	}
}
