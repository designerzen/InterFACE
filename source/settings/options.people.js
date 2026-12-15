import { INSTRUMENT_TYPE_COMPOSITE } from "../audio/instrument-list.js"
import { TUNING_MODE_NAMES } from "../audio/tuning/scales.js"
import { EMOJI_MOOD_ALL } from "../models/emoji.js"
import { HARMONY_MODE_FREE_RANGE } from "../people/person.presets.js"
import {
	DEFAULT_HEAD_NOTE_RANGE_DEGREES,
	DEFAULT_HEAD_VERTICAL_OFFSET_DEGREES,
	DEFAULT_HEAD_VERTICAL_RANGE_DEGREES,
	HEAD_NOTE_RANGE_INHERIT,
	HEAD_VERTICAL_RANGE_INHERIT
} from "../people/head-note-range.js"
import {
	DEFAULT_STRUM_ROOT_CONTROLLER,
	DEFAULT_STRUM_STRINGS
} from "../people/head-strum.js"
import { DEFAULT_MOUTH_DYNAMICS } from "../people/lip-sensitivity.js"
import { INSTRUMENT_PACK_OPEN_SF } from "./options.instruments.js"
import { DEFAULT_COLOURS } from "./palette.js"

// NB. These must align with the button names
// 		in the DOM when the app is launched
export const NAMES = ['⯀','▲','⬣','◉'] // ♥︎
// export const NAMES = ['I','II','III','IV']

export const IDENTIFIERS = ['a','b','c','d'].map( m => `person-${m}` )


export const EYE_COLOURS = ['blue','green','brown','orange']

export const POINTS_OVERRIDE_INHERIT = "inherit"
export const POINTS_OVERRIDE_ON = "on"
export const POINTS_OVERRIDE_OFF = "off"

export const PLAY_MODE_AUTO = "auto"
export const PLAY_MODE_OPTIONS = Object.freeze([
	["chord", "Chords"],
	["strum", "Strum"],
	["arpeggio", "Arpeggio"],
	["harp", "Harp"],
	["single-note", "Single note"]
])
const PLAY_MODE_VALUES = new Set([PLAY_MODE_AUTO, ...PLAY_MODE_OPTIONS.map(([value]) => value)])

export const normalisePlayModeOption = value => PLAY_MODE_VALUES.has(value) ? value : PLAY_MODE_AUTO

export const normalisePointsOverride = value => {
	if (value === true || value === POINTS_OVERRIDE_ON)
	{
		return POINTS_OVERRIDE_ON
	}
	if (value === false || value === POINTS_OVERRIDE_OFF)
	{
		return POINTS_OVERRIDE_OFF
	}
	return POINTS_OVERRIDE_INHERIT
}

export const resolvePointsEnabled = (globalValue, override=POINTS_OVERRIDE_INHERIT) => {
	const normalisedOverride = normalisePointsOverride(override)
	if (normalisedOverride === POINTS_OVERRIDE_ON)
	{
		return true
	}
	if (normalisedOverride === POINTS_OVERRIDE_OFF)
	{
		return false
	}
	return Boolean(globalValue)
}

export const DEFAULT_VOICE_OPTIONS = {
	yaw:0, pitch:0, roll:0,
	hue:90,
	lipPercentage:0,
	eyeDirection:0,
	octave:4,
	note:-1,
	noteName:'',
	volume:0,
	singing:false,
	isMouthOpen:false,
	active:false
}

export const NOTE_PARTICLE_GRAPHICS_MUSIC_AND_STARS = "music-and-stars"
export const NOTE_PARTICLE_GRAPHICS_NONE = "none"
export const NOTE_PARTICLE_GRAPHICS_RANDOM = "random"
export const NOTE_PARTICLE_GRAPHICS_MUSIC = "music"
export const NOTE_PARTICLE_GRAPHICS_AMPLITUDE_MUSIC = "amplitude-music"
export const NOTE_PARTICLE_GRAPHICS_STARS = "stars"
export const NOTE_PARTICLE_GRAPHICS_SHAPES = "shapes"
export const NOTE_PARTICLE_GRAPHICS_BUBBLES = "bubbles"
export const NOTE_PARTICLE_GRAPHICS_POPPING_BUBBLES = "popping-bubbles"
export const NOTE_PARTICLE_GRAPHICS_BEES = "bees"
export const NOTE_PARTICLE_GRAPHICS_DINOSAURS = "dinosaurs"
export const NOTE_PARTICLE_GRAPHICS_FACE = "face"
export const NOTE_PARTICLE_GRAPHICS_EMOJI = "emoji"
export const NOTE_PARTICLE_GRAPHICS_NUMBERS = "numbers"
export const NOTE_PARTICLE_GRAPHICS_NOTE_NAME = "note-name"
// Musical notes mixed with the glyphs of the active celebration (snowflakes, hearts, eggs...)
export const NOTE_PARTICLE_GRAPHICS_CELEBRATION = "celebration"

export const NOTE_PARTICLE_GRAPHIC_OPTIONS = [
	[NOTE_PARTICLE_GRAPHICS_AMPLITUDE_MUSIC, "Music duration"],
	[NOTE_PARTICLE_GRAPHICS_RANDOM, "Random"],
	[NOTE_PARTICLE_GRAPHICS_NONE, "None"],
	[NOTE_PARTICLE_GRAPHICS_MUSIC_AND_STARS, "Music and stars"],
	[NOTE_PARTICLE_GRAPHICS_MUSIC, "Musical notes"],
	[NOTE_PARTICLE_GRAPHICS_STARS, "Stars"],
	[NOTE_PARTICLE_GRAPHICS_SHAPES, "Shapes"],
	[NOTE_PARTICLE_GRAPHICS_BUBBLES, "Bubbles"],
	[NOTE_PARTICLE_GRAPHICS_POPPING_BUBBLES, "Popping bubbles"],
	[NOTE_PARTICLE_GRAPHICS_BEES, "Bees"],
	[NOTE_PARTICLE_GRAPHICS_DINOSAURS, "Dinosaurs"],
	[NOTE_PARTICLE_GRAPHICS_FACE, "Current face"],
	[NOTE_PARTICLE_GRAPHICS_EMOJI, "Current emoji"],
	[NOTE_PARTICLE_GRAPHICS_NUMBERS, "Amplitude numbers"],
	[NOTE_PARTICLE_GRAPHICS_NOTE_NAME, "Note and octave"],
	[NOTE_PARTICLE_GRAPHICS_CELEBRATION, "Music and celebration"]
]

export const DEFAULT_NOTE_PARTICLE_OPTIONS = {
	noteParticles:true,
	noteParticleGraphics:NOTE_PARTICLE_GRAPHICS_AMPLITUDE_MUSIC,
	noteParticleAmplitudeThreshold:0.05,
	noteParticleGravity:760,
	noteParticleHorizontalDrag:0.87,
	noteParticleVerticalDrag:0.98,
	noteParticleMaxCount:220,
	noteParticleMaxTravel:185,
	noteParticleTravelMin:70,
	noteParticleTravelAmplitudeRange:115,
	noteParticleTravelDirectionRange:110,
	noteParticleTravelPitchRange:75,
	noteParticleFrameMinSeconds:1 / 120,
	noteParticleFrameMaxSeconds:1 / 30,
	noteParticleMinQuantity:1,
	noteParticleQuantityRange:3,
	noteParticleMinSize:7,
	noteParticleSizeRange:34,
	noteParticleInitialSize:1,
	noteParticleGrowDurationRatio:0.35,
	noteParticleGrowResponse:1.8,
	noteParticleSizeRandomMin:0.72,
	noteParticleSizeRandomRange:0.56,
	noteParticleHorizontalForceMin:260,
	noteParticleHorizontalForceRange:430,
	noteParticleHorizontalBias:0,
	noteParticleHorizontalBiasStrength:1,
	noteParticleHorizontalBiasResponse:0.35,
	noteParticleHorizontalSpreadMin:0.55,
	noteParticleHorizontalSpreadRange:0.45,
	noteParticleVerticalForceMin:210,
	noteParticleVerticalForceRange:390,
	noteParticleVerticalForceRandomMin:0.5,
	noteParticleVerticalForceRandomRange:0.4,
	noteParticleVerticalBias:0,
	noteParticleVerticalBiasStrength:1,
	noteParticleVerticalBiasResponse:2.8,
	noteParticlePitchDirection:1,
	noteParticleLifeMin:0.46,
	noteParticleLifeRange:0.38,
	noteParticleLifeRandom:0.18,
	noteParticleSpinRange:8,
	noteParticleNoteRotationLimit:Math.PI / 6,
	noteParticleNoteSpinRange:1.2,
	noteParticleNotesRequireAudio:true,
	noteParticleAudioActiveWindowMs:180,
	noteParticleStarProbability:0.48,
	noteParticleStarSizeScale:0.28,
	noteParticleStarColour:'#fff',
	noteParticleDefaultColour:'#fff',
	noteParticleDefaultFaceGlyph:'🙂',
	noteParticleBeeGlyph:'🐝',
	noteParticleGlyphs:['♪', '♫', '♬'],
	noteParticleDinosaurGlyphs:['🦕', '🦖'],
	// Replaced by the active celebration, see settings/celebrations.js
	noteParticleCelebrationGlyphs:['🎉', '✨', '🎈'],
	noteParticleAmplitudeNoteGlyphs:['♩', '♩', '♩', '♪', '♪', '♫', '♫', '♬', '𝅗𝅥']
}

export const DEFAULT_PERSON_OPTIONS = {
	...DEFAULT_COLOURS,
	...DEFAULT_NOTE_PARTICLE_OPTIONS,

	// show notes on a stave rather than A4, B7 etc
	musicTheory:true,

	// display active harmonies as chord labels instead of listing each note
	showChordNames:false,

	// "auto" follows the active instrument's default play mode; explicit values override it
	playMode:PLAY_MODE_AUTO,

	// play one note at a time instead of chords in the chord play modes
	singleNote:false,

	// inherit the global points display, or explicitly use "on" / "off"
	showPointsOverride:POINTS_OVERRIDE_INHERIT,

	// which ordered note set the player chooses from
	noteSequence:null,

	// silence this Person while leaving the rest of the ensemble active
	muted:false,

	// re-trigger a held note while the person continues singing
	autoRepeat:true,
	// retriggers per beat, or "template" for the instrument's own rate
	repetitionRate:"template",
	// open the mouth wider to repeat faster, up to the instrument's maximum rate
	mouthRepeatRate:false,

	// limit detected emoji faces before they drive music or UI
	emojiMood:EMOJI_MOOD_ALL,

	// Passed to the delay node
	// NB. There is a global delay too remember
	useDelay:false,
	delayTime: 0.14,
	delayLength: 10,

	// left / right ear stereo panning
	stereoPan:true,
	instrumentGestures:true,

	// Enable eyebrow expression (MIDI output type is chosen in MIDI settings).
	pitchBend:false,
	eyebrowStyle:'disabled',
	// Audio routing for the selected eyebrow style.
	eyebrowPitchBend:false,
	eyebrowReverb:false,
	eyebrowLowPass:false,
	eyebrowDelay:false,
	eyebrowCompression:false,
	lpf:true,

	// -1 means that the person index will be used to decide
	inputMode:-1,
	// Head nod strum options: root controller, string count ("auto" or 6–12), and clock quantisation
	strumRootController:DEFAULT_STRUM_ROOT_CONTROLLER,
	strumStrings:DEFAULT_STRUM_STRINGS,
	strumQuantise:false,
	// Adaptive One-Euro jitter filter on 3D head pose and eye gaze
	headPoseSmoothing:true,

	// scale is confusing as it can mean visual audio or physical
	tuning:TUNING_MODE_NAMES[0],
	octaveLow:2,
	octaveHigh:6,
	headNoteRangeDegrees:DEFAULT_HEAD_NOTE_RANGE_DEGREES,
	lipRange:100,
	mouthDynamics:DEFAULT_MOUTH_DYNAMICS,
	mouthDynamicsOverride:'inherit',
	lipRangeOverride:'inherit',
	headNoteRangeOverride:HEAD_NOTE_RANGE_INHERIT,
	headVerticalRangeDegrees:DEFAULT_HEAD_VERTICAL_RANGE_DEGREES,
	headVerticalRangeOverride:HEAD_VERTICAL_RANGE_INHERIT,
	headVerticalOffsetDegrees:DEFAULT_HEAD_VERTICAL_OFFSET_DEGREES,
	maximumAmplitude:0.6,
	trim:4 * 2 / 3,

	// musical for example F MAjorroot note
	// F (C=0, CΓÖ»=1, D=2, DΓÖ»=3, E=4, F=5)
	tonic:0,
	keyScale:"MAJOR_SCALE",
	harmonyMode:HARMONY_MODE_FREE_RANGE,

	// add a dynamic comp
	// limiter:true,

	// record data for each Person for use later in playback
	// and as a performance - NB. this *will* impact performance
	recordData:false,

	// send out MIDI per person...
	// see instrument-midi
	sendMIDI:true,
	midiDevice:"auto",
	midiPort:"auto",

	// if you want the axis to be switched
	swapControls:false,

	// Here we bind which model variables is assigned to
	// which audio selection mechanism.
	// can be 'gazeHorizontal', 'pitch', 'roll', 'yaw'
	// eyeSquintLeft, eyeSquintRight, leftSmirk, rightSmirk, 
	// see models/landmarks
	// noteController:'pitch',		// up down
	// octaveController:'roll',	// lean tilt
	
	noteController:'roll',		// up down
	octaveController:'pitch',	// lean tilt

	gateController:'mouth',

	pitchbendController:'leftSmirk',
	aftertouchController:'rightSmirk',
	// minorController:'eyebrowsRaisedBy',
	sharpController:'isFacingRight',

	stereoController:'eyesHorizontal',
	// eyeSquintLeft, leftSmirk, rightSmirk, 

	fxAController:'happiness',
	fxBController:'eyebrowsRaisedBy',


	// if the user has epilepsy, set to true
	photoSensitive:false,

	// force draw face mesh
	drawMesh:false,
	// force draw face blob nodes
	drawNodes:true,
	// alternate between mesh and blobs depending on mouth
	// NB. The two above will override this behaviour
	meshOnSing:false,

	// all the above can be disabled!
	drawMask:true,

	// draw these parts over the mesh...
	drawMouth:false,
	lipStyle:'disabled',
	// kid mode turns eyes googly!
	drawEyes:false,
	eyeDesign:'round',

	// extra controls
	drawEyebrows:false,
	drawOutline:false,

	// use the nostrils to alter the sound
	// NB. these are still disabled in media-vision
	// but hopefully will work in the future!
	drawNose:false,

	// ratios of size of eye
	// white bit
	scleraRadius:1,
	// blue bit
	irisRadius:0.8,
	// black bit
	pupilRadius:0.3,
	// frank sidebottom angle
	eyeRatio:0.8,

	// mouse hold for clicking in millseconds 0.5s and more feels weird
	// NB. if you use audioContext timer rather than Performance now then this will need to be 0.4!
	mouseHoldDuration:400,

	// for how many pixels do you have to drag before it becomes a swipe?
	mouseGestureDistance:40,


	// how much feedback to apply to the feedback node
	feedback:0.1,

	// to adjust the angle that the head has to roll...
	// larger means less movement required
	rollSensitivity:1.2,

	// to adjust the amount of pitching (head rocking)
	// depending on how complicated the piece is the octaves
	// can also be shifted between a certain range...
	pitchSensitivity:1,

	// size of the mouth to signal activity
	mouthCutOff:0.06,

	// size of the mouth to signal silence
	mouthSilence:0.03,

	// volume smooth rate = smaller means faster fades?
	volumeRate:0.7,

	// which instrument should each person load by default
	// TODO: this is currently set for all users
	// Samples to use for the audio engine INSTRUMENT_PACKS[0]
	instrumentPack:INSTRUMENT_PACK_OPEN_SF,

	// default person instument when a person is create
	// defaultInstrument:INSTRUMENT_TYPE_SAMPLE,
	// defaultInstrument:INSTRUMENT_TYPE_OSCILLATOR,
	defaultInstrument:INSTRUMENT_TYPE_COMPOSITE,
	// which instrument preset to load?
	defaultPreset:0,

	// this is the amount of decimal places used to smooth the mouth
	// the higher the number the less smooth the output is
	// 1 or 2 should be more than enough
	precision:3,

	// how long before we consider the person has left the playing arena
	timeToDie:1000,

	// set this to one of the interpolation methods above
	// IN means that it starts off slowly (prefered)
	// ease:easeInSine // easeInSine // linear
	// ease:easeInQuad // easeInSine // linear
	// ease:easeOutSine // easeInSine // linear

	scale:''
}

export const DEFAULT_CHILD_OPTIONS = {
	...DEFAULT_PERSON_OPTIONS
}

// Per Person Options 
export const DEFAULT_PEOPLE_OPTIONS = [
	{
		...DEFAULT_PERSON_OPTIONS,
		hue:72
	},
	// Bassline
	{
		...DEFAULT_PERSON_OPTIONS,
		octaveLow:0,
		octaveHigh:3,
		hue:72 * 2,
		
		// Here we bind which model variables is assigned to
		// which audio selection mechanism.
		// can be 'gazeHorizontal', 'pitch', 'roll', 'yaw'
		// eyeSquintLeft, eyeSquintRight, leftSmirk, rightSmirk, 
		// see models/landmarks
		// noteController:'pitch',
		// octaveController:'roll',
		// gateController:'mouth',
		// // minorController:'isFacingRight',
		// minorController:'eyebrowsRaisedBy',

		// pitchbendController:'leftSmirk',
		// aftertouchController:'rightSmirk',
		
		// stereoController:'roll',
		// // stereoController:'eyesHorizontal',
		// // eyeSquintLeft, leftSmirk, rightSmirk, 

		// fxAController:'happiness',
		// fxBController:'eyebrowsRaisedBy'
	},
	// Melody upper harmonic
	{
		...DEFAULT_PERSON_OPTIONS,
		octaveLow:4,
		octaveHigh:8,
		hue: 72 * 3
	},
	// Percussion - all octaves!
	{
		...DEFAULT_PERSON_OPTIONS,
		octaveLow:0,
		octaveHigh:8,
		hue: 72 * 4
	}
]
