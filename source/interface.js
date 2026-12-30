import { createOverlayRasterizer } from './display/overlay-rasterizer.js'
import { setupCameraLighting } from './dom/ui.camera-lighting.js'
import { watchCamera, createTrackingGate, getTrackingInterval } from './models/camera-frames.js'
import { createCameraRate } from './hardware/camera-frame-rate.js'
import { setupLookingGlassPanel } from './dom/ui.looking-glass.js'
import { normaliseMouthGate } from './people/lip-sensitivity.js'
import { setupMouthDynamicsInterface } from './dom/ui.mouth-dynamics.js'
import { setupHeadMovementInterface } from './dom/ui.head-movement.js'
import DirectionsSession from './models/directions-session.js'
import {createDirectionsFeedback} from './dom/directions-feedback.js'
// NB. Does *not* work with AudioWorklet
// import 'audioworklet-polyfill'
// import * as EMOJI from "./models/emoji.js"

// DOM UI
import { createMatchCache, createVisualMesh, createFrameBudget } from './display/frame-budget.js'
import { setupFeedbackControls } from './dom/text.js'
import { setupCommandPalette } from './dom/command-palette.js'
import { setupSettingsScreen } from './dom/ui.settings.js'
import { setupControlsList } from './dom/controls-list.js'
import { setupControlGrid } from './dom/control-grid.js'
import { setupEngineInterface } from './dom/ui.engine.js'
import setupDialogs from './dom/ui.dialog.js'
import {
	controlPanel,focusApp,
	isVideoVisible, toggleVideoVisiblity,  
	setupCameraForm, setupInterface
} from './dom/ui.js'

import { showPlayerSelector } from './dom/ui.player-selection.js'
import { prepareLookingGlassIntegration } from './dom/looking-glass-integration.js'
import { setToast, toggleTooltips, updateTooltipPositions } from './dom/tooltips.js'
import { createInputStatusOverlay } from './dom/ui.input-status.js'
import { createPerformanceHud } from './dom/performance-hud.js'
import { createPerformanceProfiler } from './utils/performance-profiler.js'
import { setupRecordings } from './dom/ui.recording.js'
import { connectSelect, connectReverbControls, connectReverbSelector, enhanceSelects, populateSelect } from './dom/select.js'
import { getReverbSpace } from './audio/effects/reverb-spaces.js'
import { optionLabel } from './dom/option-label.js'
import { setToggle, setPressureToggle } from './dom/toggle.js'
import { setButton, setPressureButton } from './dom/button.js'
import { appendPhotographElement } from './dom/photographs.js'
import { appendAudioElement} from './dom/audio-element.js'
import { connectDropZone } from './dom/drop-zone.js'
import { drawMousePressure } from './dom/mouse-pressure.js'
import { setupVolumeInterface } from './dom/ui.volume.js'
import { setMIDIControls, createMIDIButton } from './dom/ui.midi.js'
import { setupTempoInterface } from './dom/ui.tempo.js'
import { setupNetworkTiming } from './dom/ui.network-timing.js'
import { setupEnsemblePresetPanel } from './dom/ui.panel-ensemble-presets.js'
import { getEnsemblePresetInstruments, loadEnsembleInstrumentPresets } from './people/person.ensemble-presets.js'
import { toggleFullScreen } from './dom/full-screen.js'
import {
	hasVisiblePicadeMaxGamepad,
	requestPicadeSerialPortFromUserGesture,
} from './hardware/gamepad/picade-serial-pairing.js'
import { PICADE_MAX_PLAYER_COUNT } from './hardware/gamepad/picade-max-input-controller.js'
import { addPicadeMaxEvents } from './interface-picade-max.js'

import { Quanitiser } from './visual/quantise.js'

// SHARE
import { createQRCode, createSVGQRCodeFromURL } from './utils/barcodes.js'
import { convertOptionToObject } from './utils/utils.js'
import { fetchJSON } from './utils/fetch.js'

// STATE
import { EVENT_STATE_CHANGE, createStateFromHost, createStateOptionsFromHost, setElementCheckState } from './utils/state.js'
import StateWithIO from './utils/state-io.js'
import { createFrameStallMonitor } from './utils/frame-stall-monitor.js'

// MODELS
import { clamp } from "./maths/maths.js"
import { DEFAULT_TENSORFLOW_OPTIONS, MAX_CANVAS_WIDTH, getDomainDefaults } from './settings/options.js'
import { DEFAULT_OPTIONS_DISPLAY_COMPOSITE } from './display/display-options.js'
import { DEFAULT_PEOPLE_OPTIONS, NAMES, EYE_COLOURS, IDENTIFIERS } from './settings/options.people.js'
import { loadMLModels } from './models/load-models.js'
import { resolveFaceModelType } from './models/face-engine-choice.js'
import { createMovementSession } from './people/movement-session.js'

import { MAX_PERSON_TRIM, PersonManager } from './people/person-manager.js'
import { createLiveAppearanceSampler } from './people/face-appearance.js'
import { PlayerProfileStore } from './people/face-profiles.js'
import { createFaceInference } from './people/face-inference.js'
import { createProfileActions } from './people/profile-actions.js'
import { updateProfileControls } from './dom/ui.panel-instruments.js'
import Person, { getRandomPresetForPerson } from './people/person.js'
import { normaliseHeadNoteRangeDegrees, normaliseHeadVerticalOffsetDegrees, normaliseHeadVerticalRangeDegrees } from './people/head-note-range.js'

 import { 
	STATE_INSTRUMENT_SILENT, STATE_INSTRUMENT_ATTACK, STATE_INSTRUMENT_SUSTAIN,
	STATE_INSTRUMENT_PITCH_BEND, STATE_INSTRUMENT_DECAY, STATE_INSTRUMENT_RELEASE
 } from './people/person-states.js'

 import { 
	EVENT_INSTRUMENT_CHANGED, EVENT_INSTRUMENT_LOADING,
	EVENT_PERSON_OPTIONS_CHANGED,
	EVENT_PERSON_DEAD, EVENT_PERSON_BORN,
	EVENT_EMOTION_CHANGED,
	EVENT_USER_MODE_CHANGED
 } from './people/person-event.js'
 
// TIMING
// import {midiLikeEvents} from './timing/rhythm'
import { AudioTimer } from 'netronome'
import { resolveAudioLatencyHint } from './audio/audio-latency.js'
import { createAudioGlitchMonitor } from './audio/audio-glitches.js'
import { playNextPart, getKitSequence, getBeatTriggerTime } from './timing/patterns.js'
import { applyDrumSubHitEnvelope, createDrumArranger } from './timing/drum-arranger.js'
import { createDrumStepScheduler, getDrumPartTime } from './timing/drum-feel.js'
import { DRUM_GROOVES, createCompositeDrumGroove } from './timing/drum-patterns.js'
import {
	getArpeggioRateLabel,
	getArpeggioTiming,
	getArpeggioTimingOptionsForRate,
	hasPresentArpeggioPlayer,
	isArpeggioPlayMode,
	normaliseArpeggioRate
} from './timing/arpeggio.js'
import { isPersonNoteRepeatDue, isPersonNoteRepeatDueAt, markPersonNoteRepeatedAt } from './timing/person-note-repeat.js'
import {
	createPercussionHoldRepeater,
	createPercussionQuantiser,
	getPercussionTriggerTime,
	scheduleAtAudioTime,
} from './timing/percussion-quantise.js'
import { tapTempo } from 'netronome'
import { Timeout } from './timing/timeout.js'

// AUDIO 
import { say, hasSpeech, stopSpeaking} from './audio/speech.js'
import { recordAudio } from './audio/record/record.audio.js'
import { 
	active, playing, 
	setupAudio,stopAudio, getVolume, setVolume, getPercussionNode,
	getMasterMixdown,
	loadAudio,
	playTrack
} from './audio/audio.js'
import {
	setupAnalyser,
	sampleVisualiserAudio,
	sampleAmplitude
} from './audio/audio-visual.js'
import { getVisualiserMode, getMTVMode, normaliseMTVStrength, resolveMTVBlend } from './visual/visualiser-modes.js'
import { getCanvasMTVOffset, LIGHT_MY_FIRE, LET_IT_SNOW } from './visual/canvas-mtv.js'
import { setupVisualEffectsMenus } from './dom/ui.visual-effects.js'
import { createVisualiserNotes } from './visual/visualiser-notes.js'
import { createButterchurnVisualiser } from './visual/butterchurn-visualiser.js'
import { createMoodPresetSelector, MOOD_BLEND_SECONDS } from './visual/mood-presets.js'
import { observeSessionEvents } from './storage/session-events.js'
import { setupBackingMelody } from './dom/ui.backing-melody.js'
import { setupMusicFactory } from './dom/ui.music-factory.js'

// Different ways of playing sound!
import { createDrumkit } from './audio/drum-kit.js'
import {
	DEFAULT_PERCUSSION_PANNING_PRESET,
	PERCUSSION_PANNING_PRESETS,
	getPercussionStereoPositions,
	getPerformanceDrumStereoPan,
} from './audio/performance-drum-stereo.js'
import InstrumentFactory, { createInstrumentFromData, preloadInstrumentClasses, preloadSoundFontPreset } from './audio/instrument-factory.js'
import { VOICE_ENGINE_AUDIO_LOCKED } from './audio/voice-engine-options.js'
import InstrumentManager from './audio/instrument-manager.js'

// TODO: Replace with instrumentFactory
// we use this to load in the chord instruments
import SampleInstrument from './audio/instruments/instrument.sample.js'
// import MIDIInstrument from './audio/instruments/instrument-midi1.js'
// import OscillatorInstrument from './audio/instruments/instrument.oscillator'
// import ChordInstrument from './audio/instruments/chord.instrument.js'
import { INSTRUMENT_TYPE_CHORD } from './audio/instrument-list.js'

// VIDEO 
import { canvasVideoRecorder, createVideo, encodeVideo } from './audio/record/record.video.js'
import { createSessionController } from './storage/session-controller.js'
import { setupSessionRecordingUI } from './dom/ui.session-recording.js'
import { downloadBlob } from './dom/download.js'

// SYNTHESIS
import {
	getRandomHihatPreset,
	getHihatPair,
	PRESET_HIHATS,
	PRESET_HIHATS_CLOSED,
	PRESET_HIHATS_OPEN,
	OPEN_HIHAT_CRASH, OPEN_HIHAT_RIDE, OPEN_HIHAT_SPLASH, OPEN_HIHAT_CHINA,
} from './audio/synthesizers/hihat.js'
import { getRandomSnarePreset, PRESET_SNARES } from './audio/synthesizers/snare.js'
import { getRandomKickPreset, getKickPresets, PRESETS_KICKS } from './audio/synthesizers/kick.js'
import { getCowbellPresetForStyle, getRandomCowbellPreset, PRESET_COWBELLS, PRESET_COWBELLS_LOOP, PRESET_727_HIGH_AGOGO, PRESET_727_LOW_AGOGO } from './audio/synthesizers/cowbell-presets.js'
import {
	PRESET_BONGOS, PRESET_CONGAS,
	PRESET_LOW_BONGOS, PRESET_HIGH_BONGOS,
	PRESET_LOW_CONGAS, PRESET_HIGH_CONGAS, PRESET_MUTE_CONGAS,
} from './audio/synthesizers/hand-drum-presets.js'
import {
	PRESET_SHAKERS, PRESET_MARACAS, PRESET_CABASAS,
} from './audio/synthesizers/shaker-presets.js'
import {
	PRESET_TRIANGLES, PRESET_MUTED_TRIANGLES, PRESET_OPEN_TRIANGLES,
} from './audio/synthesizers/triangle-presets.js'
import { DEFAULT_CLACK_OPTIONS, PRESET_CLACKS, PRESET_METRONOME_CLACK, PRESET_RIM_CLACK, PRESET_CROSS_STICK, PRESET_CLAVE_CLACK, PRESET_WOODBLOCK_CLACK, PRESET_CASTANET_CLACK } from './audio/synthesizers/clack-presets.js'
import { DEFAULT_CLAP_OPTIONS, PRESET_CLAPS, PRESET_FINGER_SNAP } from './audio/synthesizers/clap-presets.js'
import { PRESET_LOW_TOM, PRESET_MID_TOM, PRESET_HIGH_TOM, PRESETS_TOMS, PRESET_727_HIGH_TIMBALE, PRESET_727_LOW_TIMBALE, PRESET_OPEN_SURDO, PRESET_MUTED_SURDO } from './audio/synthesizers/tom-presets.js'
import { PRESET_JINGLES, PRESET_707_TAMBOURINE, PRESET_CHEKERE } from './audio/synthesizers/jingle-presets.js'
import { PRESET_SCRAPES, PRESET_SHORT_GUIRO, PRESET_LONG_GUIRO, PRESET_727_QUIJADA } from './audio/synthesizers/scrape-presets.js'
import { PRESET_FRICTION_DRUMS, PRESET_MUTED_CUICA, PRESET_OPEN_CUICA } from './audio/synthesizers/friction-drum-presets.js'
import { PRESET_WHISTLES, PRESET_727_SHORT_WHISTLE, PRESET_727_LONG_WHISTLE } from './audio/synthesizers/whistle-presets.js'
import { PRESET_CHIMES, PRESET_727_STAR_CHIME, PRESET_WIND_CHIME } from './audio/synthesizers/chime-presets.js'
import { PRESET_ELECTRONIC_PERCUSSION, PRESET_SYNDRUM, PRESET_LASER_TOM, PRESET_METALLIC_HIT } from './audio/synthesizers/electronic-percussion-presets.js'
import {
	PRESET_ACOUSTIC_BASS_DRUM, PRESET_ELECTRIC_SNARE,
	PRESET_LOW_FLOOR_TOM, PRESET_HIGH_FLOOR_TOM, PRESET_HIGH_MID_TOM,
	PRESET_PEDAL_HIHAT, PRESET_RIDE_BELL, PRESET_CRASH_CYMBAL_2,
	PRESET_RIDE_CYMBAL_2, PRESET_VIBRASLAP, PRESET_JINGLE_BELL,
} from './audio/synthesizers/general-midi-percussion-presets.js'
import { PERCUSSION_PRESETS, PERCUSSION_SOUND_PRESET_GROUPS, getPercussionPreset } from './audio/synthesizers/percussion-presets.js'

const EXTENDED_PERCUSSION_PRESET_COLLECTIONS = Object.freeze({
	clap:PRESET_CLAPS, clack:PRESET_CLACKS,
	tomLow:PRESETS_TOMS, tomMid:PRESETS_TOMS, tomHigh:PRESETS_TOMS,
	kickAcoustic:[PRESET_ACOUSTIC_BASS_DRUM, ...PRESETS_KICKS], snareElectric:[PRESET_ELECTRIC_SNARE, ...PRESET_SNARES],
	tomFloorLow:[PRESET_LOW_FLOOR_TOM, ...PRESETS_TOMS], tomFloorHigh:[PRESET_HIGH_FLOOR_TOM, ...PRESETS_TOMS], tomMidHigh:[PRESET_HIGH_MID_TOM, ...PRESETS_TOMS],
	hatPedal:[PRESET_PEDAL_HIHAT, ...PRESET_HIHATS_CLOSED],
	rimshot:PRESET_CLACKS, crossStick:PRESET_CLACKS, claves:PRESET_CLACKS,
	woodblockHigh:PRESET_CLACKS, woodblockLow:PRESET_CLACKS, castanets:PRESET_CLACKS,
	crash:PRESET_HIHATS_OPEN, crash2:[PRESET_CRASH_CYMBAL_2, ...PRESET_HIHATS_OPEN.filter(preset => preset.cymbal)],
	ride:PRESET_HIHATS_OPEN, ride2:[PRESET_RIDE_CYMBAL_2, ...PRESET_HIHATS_OPEN.filter(preset => preset.cymbal)], rideBell:[PRESET_RIDE_BELL, ...PRESET_COWBELLS],
	splash:PRESET_HIHATS_OPEN, china:PRESET_HIHATS_OPEN,
	tambourine:PRESET_JINGLES, chekere:PRESET_JINGLES,
	agogoHigh:PRESET_COWBELLS, agogoLow:PRESET_COWBELLS,
	timbaleHigh:PRESETS_TOMS, timbaleLow:PRESETS_TOMS,
	guiroShort:PRESET_SCRAPES, guiroLong:PRESET_SCRAPES,
	cuicaMute:PRESET_FRICTION_DRUMS, cuicaOpen:PRESET_FRICTION_DRUMS,
	whistleShort:PRESET_WHISTLES, whistleLong:PRESET_WHISTLES,
	surdoMute:PRESETS_TOMS, surdoOpen:PRESETS_TOMS,
	quijada:PRESET_SCRAPES, starChime:PRESET_CHIMES, windChime:PRESET_CHIMES,
	fingerSnap:PRESET_CLAPS,
	jingleBell:[PRESET_JINGLE_BELL, ...PRESET_JINGLES], vibraslap:[PRESET_VIBRASLAP, ...PRESET_SCRAPES],
	syndrum:PRESET_ELECTRONIC_PERCUSSION, laserTom:PRESET_ELECTRONIC_PERCUSSION, metalHit:PRESET_ELECTRONIC_PERCUSSION,
})

const DEFAULT_EXTENDED_PERCUSSION_TIMBRES = Object.freeze({
	clap:DEFAULT_CLAP_OPTIONS, clack:DEFAULT_CLACK_OPTIONS,
	tomLow:PRESET_LOW_TOM, tomMid:PRESET_MID_TOM, tomHigh:PRESET_HIGH_TOM,
	kickAcoustic:PRESET_ACOUSTIC_BASS_DRUM, snareElectric:PRESET_ELECTRIC_SNARE,
	tomFloorLow:PRESET_LOW_FLOOR_TOM, tomFloorHigh:PRESET_HIGH_FLOOR_TOM, tomMidHigh:PRESET_HIGH_MID_TOM,
	hatPedal:PRESET_PEDAL_HIHAT,
	rimshot:PRESET_RIM_CLACK, crossStick:PRESET_CROSS_STICK, claves:PRESET_CLAVE_CLACK,
	woodblockHigh:PRESET_WOODBLOCK_CLACK, woodblockLow:{ ...PRESET_WOODBLOCK_CLACK, name:"Low Woodblock", octave:0.76 }, castanets:PRESET_CASTANET_CLACK,
	crash:OPEN_HIHAT_CRASH, crash2:PRESET_CRASH_CYMBAL_2,
	ride:OPEN_HIHAT_RIDE, ride2:PRESET_RIDE_CYMBAL_2, rideBell:PRESET_RIDE_BELL,
	splash:OPEN_HIHAT_SPLASH, china:OPEN_HIHAT_CHINA,
	tambourine:PRESET_707_TAMBOURINE, chekere:PRESET_CHEKERE,
	agogoHigh:PRESET_727_HIGH_AGOGO, agogoLow:PRESET_727_LOW_AGOGO,
	timbaleHigh:PRESET_727_HIGH_TIMBALE, timbaleLow:PRESET_727_LOW_TIMBALE,
	guiroShort:PRESET_SHORT_GUIRO, guiroLong:PRESET_LONG_GUIRO,
	cuicaMute:PRESET_MUTED_CUICA, cuicaOpen:PRESET_OPEN_CUICA,
	whistleShort:PRESET_727_SHORT_WHISTLE, whistleLong:PRESET_727_LONG_WHISTLE,
	surdoMute:PRESET_MUTED_SURDO, surdoOpen:PRESET_OPEN_SURDO,
	quijada:PRESET_727_QUIJADA, starChime:PRESET_727_STAR_CHIME, windChime:PRESET_WIND_CHIME,
	fingerSnap:PRESET_FINGER_SNAP,
	jingleBell:PRESET_JINGLE_BELL, vibraslap:PRESET_VIBRASLAP,
	syndrum:PRESET_SYNDRUM, laserTom:PRESET_LASER_TOM, metalHit:PRESET_METALLIC_HIT,
})

const EXTENDED_PERCUSSION_PART_ALIASES = Object.freeze(Object.fromEntries(
	Object.keys(DEFAULT_EXTENDED_PERCUSSION_TIMBRES).flatMap(part => {
		const kebab = part.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`)
		return [[part, part], [kebab, part]]
	})
))

// HARDWARE
import { watchMouseCoords  } from './hardware/mouse.js'
import { ERROR_NO_CAMERAS, fetchVideoCameras, findBestCamera, loadCamera } from './hardware/camera.js'
import { isMissingCamera, waitForCamera } from './hardware/wait-for-camera.js'
import { isSupportedMediaFile, loadDisplayMediaSource, loadMediaUrlSource, loadUploadedMediaSource, stopUploadedMediaSource } from './hardware/media-source.js'
import { setLoadWaitingMessage } from './dom/load-progress.js'
import { showCameraUploadDialog } from './dom/camera-upload-dialog.js'

// MIDI
import MIDIConnectionManager from './audio/midi/midi-connection-manager.js'
import WebMIDIClass from './audio/midi/midi-connection-webmidi.js'
import { getMIDIOutputs, isMIDIEnabled } from './audio/midi/midi-ports.js'
import { setMIDINotesSetKeyByDefault } from './audio/midi/midi-device-integration.js'
import { WebMidi } from 'webmidi'

// FIXME: 
// import { loadMIDIFile, loadMIDIFileThroughClient } from './audio/midi/midi-file-load.js'
// import { loadMIDIFile, loadMIDIFileThroughClient } from './audio/midi/midi-file-load'
// import { saveMIDIFile, createMIDIFileFromTrack} from './audio/midi/midi-file-create.js'
// import { COMMAND_NOTE_ON, COMMAND_NOTE_OFF } from './audio/midi/midi-commands'

// THEME
import { getThemeFromReferer, setTheme, setupAppearanceControls, setupThemeControls } from './theme/theme.js'
import { getCelebrationKeyboardSamples, getCelebrationPersonOptions } from './settings/celebrations.js'
import { setupCelebration, setupMTVSnow } from './dom/ui.celebration-ambience.js'
import { KEYBOARD_SAMPLE_ASSIGNMENTS } from './hardware/keyboard/keyboard-performance.js'
import { fetchBrandColor as fetchBrandColour } from './settings/palette.js'

// DISPLAYS
import DisplayManager, { getDisplaysInformation, loadDisplayClass, normalizeDisplayType } from './display/display-manager.js'
import { DISPLAY_TYPES, DISPLAY_LABELS } from './display/display-types.js'
import DisplayOverlay2d from './display/display-overlay-2d.js'
import { createDisplayStageController } from './display/display-stage.js'
import VisualiserManager from './visual/visualiser/visualiser-manager.js'

// IO
import { observeInactivity } from './utils/inactivity.js'
import { notifyObserversThatWeblinkIsAvailable, observeWeblink } from './audio/instrumentMediators/mediator.weblink-instrument.js'

// CONTROLS
import { updateInstrumentWithPerson } from './audio/instrumentMediators/mediator.person-instrument.js'
import { updtateDrumkitWithPerson } from './audio/instrumentMediators/mediator.person-drumkit.js'
import { stopWebMIDIForPerson, updateWebMIDIWithPerson } from './audio/instrumentMediators/mediator.person-webmidi.js'
import { stopMIDIEyebrowsForPerson } from './audio/midi/person-eyebrow-expression.js'
import { sendGuardedMIDIOutput, stopActiveMIDIOutputNotes, stopAllActiveMIDIOutputNotes } from './audio/midi/midi-echo-guard.js'
import {
	getMIDIClockStatus,
	getMIDISyncSettings,
	isFollowingMIDIClock,
	isMIDIClockTempoKnown,
	onMIDISyncSettingsChanged,
	queueMIDIStart,
	refreshMIDIClockStatus,
	sendMIDIPulsesToOutputs,
	sendMIDITransportToOutputs,
	setMIDISyncSettings,
} from './audio/midi/midi-clock-sync.js'

import { setupReporting, track, trackError, trackExit } from './reporting.js'
import { getCameraErrorCode, showError, showErrorCode } from './dom/errors.js'
import { getPitchClassForKey, normaliseKeyName } from './audio/tuning/keys.js'

import { observeOrientationChange } from './display/display-abstract.js'
import { formatTimeStampFromSeconds } from 'netronome'
import { createDisplayOptions, getDisplayFallbackMessage } from './dom/ui.display.js'
import { observeMIDIInputs, stopMIDIInputForPerson } from './interface-midi.js'
import { setupMIDICC } from './interface-midi-cc.js'

import InterfaceEvent, { EVENT_STATE_INITIALISING, EVENT_STATE_LOADED, EVENT_STATE_LOADING, EVENT_STATE_PARKED, EVENT_VIDEO_STARTED } from './interface-event.js'

export const APPLICATION_EVENTS = {
	INITIALISING: EVENT_STATE_INITIALISING,
	LOADING: EVENT_STATE_LOADING,
	LOADED: EVENT_STATE_LOADED,
	PARKED: EVENT_STATE_PARKED,
	VIDEO_STARTED: EVENT_VIDEO_STARTED
}

// Singleton
let instance = null
class PhotoSYNTH{
	constructor( publicMethods )
	{
		Object.assign( this, publicMethods )
	}
}

// Saved profiles are only applied by hand for now: hair, clothes and rough face
// proportions accept too many strangers. Turn on once a face recognition model
// feeds matchContext.sampleEmbedding.
const RECOGNISE_FACES_AUTOMATICALLY = false

// Seconds of percussion to schedule ahead of an external MIDI clock
const MIDI_SYNC_LOOKAHEAD = 0.2

/**
 * This is the actual method "app" that acts as a 
 * Singleton Factory for a single instance of the PhotoSYNTH Class
 * @param {Object} defaultOptions - options to overwrite
 * @param {Function} store - state management
 * @param {Capabilities} capabilities - object to represent device specs
 * @param {?Function} midiConnectionClass - MIDI connector
 * @param {?String} language - language code
 * @param {?Function} onLoadProgress - method to call on progress
 * @returns {PhotoSYNTH} Restricted access to properties and methods
 */
export const createInterface = ( 
	defaultOptions, 
	store, 
	capabilities,
	instrumentListURIorObject,
	MIDIConnectionClasses = [],
	language = "en",
	onLoadProgress = null
) => new Promise( (resolve,reject) => {

	// Enforce Singleton and return Class with public methods only
	// This allows us to load all the data upfront and then create a single
	// instance only of this class. Any subsequent instances created will return 
	// the same original instance.
	if (instance)
	{
		return resolve(instance)
	}

	// save timestamp
	const timeInitialised = Date.now()

	const doc = document	// using a reference allows truncation
	const body = doc.documentElement
	const lookingGlassStartup = prepareLookingGlassIntegration()

	// fetch some elements from the DOM
	const main = doc.querySelector("main")
	const appFrame = doc.getElementById("app-frame")
	const video = main.querySelector("video")	// this can point to the camera stream or a custom local video

	// Buttons + Toggles
	const buttonRecordAudio = doc.getElementById("button-record-audio")
	const buttonDiscoModeToggle = doc.getElementById("button-disco")
	const buttonClearToggle = doc.getElementById("button-clear")
	const buttonSpeakToggle = doc.getElementById("button-speak")
	const buttonMetronomeToggle = doc.getElementById("button-metronome")
	const buttonPercussion = document.getElementById("button-percussion")

	const shareCodeElement = doc.querySelector(".qr")
	const feedbackElement = doc.getElementById("feedback")
	const inputStatusListElement = doc.getElementById("input-status-list")
	const countdownProgressElement = doc.getElementById("countdown-progress")
	const timeElapsedElement = doc.getElementById("time-elapsed")
	const timeTotalElement = doc.getElementById("time-total")
	let lastTimeElapsedText = null

	// pop up infomation box with html content
	const setFeedbackText = setupFeedbackControls( feedbackElement, 42, 200, false )
	let feedbackSpeechEnabled = false
	let lastSpokenFeedback = ''
	let directionOwnsFeedback = false
	const setFeedback = (message, rate, style, announce=true, directionMessage=false) => {
		if (message) directionOwnsFeedback = directionMessage
		const result = setFeedbackText(message, rate, style)
		if (announce && message && feedbackSpeechEnabled && hasSpeech())
		{
			const text = feedbackElement.textContent.trim()
			if (text && text !== lastSpokenFeedback)
			{
				lastSpokenFeedback = text
				say(text, false).catch(error => console.error("Speech Synthesis Error", error))
			}
		}
		return result
	}
	const inputStatusOverlay = createInputStatusOverlay(inputStatusListElement)
	inputStatusOverlay.setEnabled(defaultOptions.hud !== false)
	const stopUnavailablePersonNotes = person => {
		if (!person)
		{
			return false
		}

		person.stopAllNotes?.()
		stopMIDIInputForPerson(person)
		stopWebMIDIForPerson(person, true)
		return true
	}

	// Fix dialogs and bind them with events
	const dialogs = setupDialogs()

	let canvasOverlayElement = doc.getElementById('photosynth-overlay')

	// where we extract the face data from
	let inputElement = video // image

	// dom elements wrapped in js
	let camera
	let photo

	let audioContext
	let offlineAudioContext
	// Browser-reported audio underruns, shown in the performance HUD
	let audioGlitches = null
	let audioChain
	let sampleOutput
	let analyser

	let instrumentManager 
	let instrumentFactory 
	let sessionUI
	let backingMelody
	let musicFactory
	let initialiseMusicFactory
	let instrumentTiming
	const reportSessionRecordingError = error => {
		console.error('Session recording error', error)
		setFeedback(error?.message ?? 'Session recording failed', 0)
	}
	// JSON object of available instruments
	let instrumentList

	// VIZ
	let visualiserManager
	const visualiserNotes = createVisualiserNotes()
	const moodPresets = createMoodPresetSelector()
	const butterchurnVisualiser = createButterchurnVisualiser({ onError:error => {
		console.error('Butterchurn visualisation failed', error)
		setFeedback('Butterchurn could not start. WebGL 2 is required.', 0)
	} })
	const stopVisualiserNotes = observeSessionEvents(event => visualiserNotes.record(event))
	window.addEventListener('pagehide', event => {
		butterchurnVisualiser.stop()
		if (!event.persisted) butterchurnVisualiser.destroy()
		if (!event.persisted) stopVisualiserNotes()
	})

	// canvas / GL adapters for front end
	let lookingGlassPanel
	let display = null
	let displayManager
	let overlayDisplay = canvasOverlayElement ? new DisplayOverlay2d(canvasOverlayElement, undefined, undefined, createOverlayRasterizer()) : null
	
	// lazy loaded imports
	let getInstruction, getHelp
	let instructionTools
	let directionTools
	let directions = null
	let directionsSession = null
	const directionsFeedback = createDirectionsFeedback(setFeedback, () => directionOwnsFeedback)
	document.addEventListener('visibilitychange', () => {
		if (document.hidden) directionsSession?.pause()
	})
	let textInstructionIndex = 0
	let textHelpIndex = 0
	let quantityInstructions = 0
	let quantityHelp = 0
	let quantityOfActivePlayers = 0

	// Store for gagdets, widgets and buttons
	const toggles = {}
	const selects = {}
	let enginePanel
	let cameraPanel = null
	let cameraRuntime = {
		devices: [],
		usingUploadedMedia: false,
		usingDisplayCapture: false,
		uploadedMediaName: '',
		selectCamera: null,
		refreshDevices: null,
		useMediaFile: null,
		useDisplayMedia: null,
		useLiveCamera: null
	}
	const buttons = {}

	// SharedLocal cookie data includes time played for, return visits etc.
	const applicationMetrics = Object.assign({
		lastTime:-1,
		count:0
	}, store.getItem('meta'))

	const sessionController = createSessionController({
		getContext:()=>audioContext, getOutput:getMasterMixdown, getCanvas:()=>display?.canvas,
		getTempo:()=>clock?.BPM, onChange:state=>sessionUI?.update(state),
		onError:error=>sessionUI ? sessionUI.fail(error) : reportSessionRecordingError(error)
	})
	const startSessionRecording = () => sessionController.start()
	const stopSessionRecording = () => sessionController.stop()
	const exportSessionMIDI = async (fileName='photosynth.mid', options={}) => {
		const blob=await sessionController.exportMIDI(undefined,options)
		if(options.download!==false) downloadBlob(blob,fileName)
		return blob
	}
	const flushSessionOnLifecycle = () => sessionController.flush()
	window.addEventListener('pagehide', flushSessionOnLifecycle)
	document.addEventListener('visibilitychange', () => {
		if (document.visibilityState === 'hidden') flushSessionOnLifecycle()
	})

	// Allow parents to see what is happening
	const addListener = ( type, callback ) =>{
	 	main.addEventListener( type, callback )	
	}
	const dispatchEvent = ( type, details ) => {
		main.dispatchEvent( new InterfaceEvent(type, details) )
	}

	const updateInstructionCache = instructions => {
		getInstruction = instructions.getInstruction
		getHelp = instructions.getHelp
		quantityInstructions = instructions.getQuantityOfInstructions()
		quantityHelp = instructions.getQuantityOfHelp()
		textInstructionIndex = 0
		textHelpIndex = 0
	}

	const loadInstructionSet = async instructionLanguage => {
		instructionTools ??= await import('./models/instructions.js')

		const selectedLanguage = instructionLanguage ?? language
		const instructionOptions = {
			advancedMode: stateMachine.get('advancedMode'),
			automationMode: stateMachine.get('automationMode')
		}

		let instructions = await instructionTools.getInstructions( selectedLanguage, referer, instructionOptions )

		if (!instructions && selectedLanguage !== "en")
		{
			// native language instructions missing... should we load english as a fallback
			instructions = await instructionTools.getInstructions( "en", referer, instructionOptions )
		}

		if (instructions)
		{
			updateInstructionCache( instructions )
			return true
		}

		console.error("Couldn't load in languages")
		return false
	}

	const updateDirectionCache = loadedDirections => {
		directions = loadedDirections
		if (directions) {
			if (directionsSession) directionsSession.setEngine(directions)
			else directionsSession = new DirectionsSession(directions)
		} else {
			directionsSession = null
			directionsFeedback.render(null)
		}
	}

	const loadDirectionSet = async directionLanguage => {
		directionTools ??= await import('./models/directions.js')

		const selectedLanguage = directionLanguage ?? language
		const directionOptions = {
			advancedMode: stateMachine.get('advancedMode'),
			progress:directions?.progress
		}

		let loadedDirections = await directionTools.getDirections(selectedLanguage, referer, directionOptions)

		if (!loadedDirections && selectedLanguage !== "en")
		{
			loadedDirections = await directionTools.getDirections("en", referer, directionOptions)
		}

		updateDirectionCache(loadedDirections)
		return Boolean(loadedDirections)
	}


	

	// update progress gradually like the old flash days!
	let loadPercent = 0
	let loadProgressFrame
	let loadProgressMediator = ( newValue, message, hideLoader )=>{
		
		if (!onLoadProgress)
		{
			return
		}

		cancelAnimationFrame(loadProgressFrame)
		newValue = Math.max(0, Math.min(1, newValue))
		if (newValue === 1 && hideLoader)
		{
			loadPercent = 1
			onLoadProgress(1, message, true)
			dispatchEvent(EVENT_STATE_LOADING, {loadPercent, message})
			return
		}

		if (loadPercent < newValue)
		{
			// loadPercent = newValue
			// lerp towards
			loadPercent = Math.min(newValue, loadPercent + Math.max(0.005, (newValue - loadPercent) * 0.35))
			onLoadProgress(loadPercent, message, hideLoader)
			dispatchEvent(EVENT_STATE_LOADING, {loadPercent, message})
		}

		if (loadPercent < newValue)
		{
			loadProgressFrame = requestAnimationFrame(() => loadProgressMediator(newValue, message, hideLoader))
		}else{
			loadPercent = newValue
		}
	}


	// COLOURS ---------------------------------------------------------------

	// start with default theme colour
	let colourBrand = fetchBrandColour()
	
	// STATE -----------------------------------------------------------------
	const barcodeCache = new Map()
	const createQRCodeFromURL = async (bookmark) => {
		
		let svg
		if ( barcodeCache.has(bookmark) )
		{
			svg = barcodeCache.get(bookmark) 
		}else{
			svg = await createSVGQRCodeFromURL( {
				content:bookmark,
				color :colourBrand,
				// background : PALETTE.white, // "#ffffff",		
			} ) 
			barcodeCache.set(bookmark, svg)
		}
		
		//shareCodeElement.innerText = "" // clear existing
		// const hole = document.createElement("div")
		// const space = shareCodeElement.appendChild( hole )
		// const qrcode = await createQRCode( space, {text:bookmark} ) 
		// const qrcode = await createQRCode( shareCodeElement, {text:bookmark} ) 
				
		// console.info("Created QR code", {bookmark, svg}, shareCodeElement.innerHTML )
		// console.info("Created QR code", {bookmark, qrcode}, shareCodeElement.innerHTML )
		// console.info("Created QR code", {bookmark, qrcode, space, hole}, hole.innerHTML )
		shareCodeElement.innerHTML = svg
		
		// return qrcode
		return svg
	}

	// State management based on HTML globalThis and domain specific options and finally query string overrides
	// const hostName = getRefererHostname()
	// const globalOptions = Object.assign({}, globalThis._synth)
	// const domainOptions = getDomainDefaults( hostName )
	// const defaultOptions = { ...domainOptions, ...globalOptions }
	const stateOptions = createStateOptionsFromHost(defaultOptions)
	
	// State Machine & Query handler
	const stateMachine = createStateFromHost( main, stateOptions, StateWithIO ) // State.getInstance()
	const appearanceControls = setupAppearanceControls({
		stateMachine,
		siteDefaultTheme: defaultOptions?.theme ?? stateOptions.theme ?? getThemeFromReferer(stateMachine.get('referer')),
		onThemeChange: () => { colourBrand = fetchBrandColour() }
	})
	feedbackSpeechEnabled = Boolean(stateMachine.get('speak'))
	stateMachine.addEventListener((key, value) => {
		if (key !== 'speak') return
		feedbackSpeechEnabled = Boolean(value)
		lastSpokenFeedback = ''
		if (!feedbackSpeechEnabled) stopSpeaking()
	})
	const syncOverlayCanvasVisibility = () => {
		const showOverlay = stateMachine.get("showOverlay") !== false
		if (canvasOverlayElement)
		{
			canvasOverlayElement.hidden = !showOverlay
		}
		if (!showOverlay)
		{
			overlayDisplay?.clear()
		}
		return showOverlay
	}
	
	// debug
	// starSize
	// stereo
	// stereoPan

	// TODO : Export as base 64 URL
	// now create a sharable compressed URL for reference...
	// const zipArray = stateMachine.createEncodedString()
	// const zipArray = stateMachine.createURLAsEncodedString()
	// const unzippedData = stateMachine.loadFromEncodedString(zipArray)
	const getShareableStateURL = () => typeof stateMachine.createEncodedURL === 'function'
		? stateMachine.createEncodedURL()
		: stateMachine.asURI

	let pendingHarmonyOptionsUpdate = false
	const updatePlayerHarmonyOptions = () => {
		personManager.setPlayerOptions({
			tonic:stateMachine.get("key") ?? 0,
			keyScale:stateMachine.get("keyScale"),
			harmonyMode:stateMachine.get("harmonyMode")
		})
		kit?.setTonic(
			stateMachine.get("harmonyMode") === "global-key"
				? getPitchClassForKey(stateMachine.get("key"))
				: undefined
		)
	}
	const updateKeyScaleControlVisibility = () => {
		const keyScaleControl = doc.querySelector('label[for="select-key-scale"]')
		if (keyScaleControl)
		{
			keyScaleControl.hidden = stateMachine.get("harmonyMode") === "free-range"
		}
	}

	// The share menu and QR code reuse each settled URL rather than
	// encoding the state again on every change
	stateMachine.addLocationListener( async href => {
		const shareElement = doc.querySelector("share-menu")
		if (shareElement)
		{
			shareElement.url = href
		}
		if (stateMachine.get("qr") && shareCodeElement)
		{
			await createQRCodeFromURL( href )
		}
	})

	//State.getInstance().addEventListener( event => {
	stateMachine.addEventListener( async (key,value) => {
		if (key === "showOverlay")
		{
			syncOverlayCanvasVisibility()
		}

		if (key === "photoSensitive")
		{
			const safe = Boolean(value)
			if (safe && stateMachine.get("disco"))
			{
				setDiscoMode(false)
			}
			personManager.setPlayerOptions({ photoSensitive: safe })
		}
		
		if (["key", "keyScale", "harmonyMode"].includes(key))
		{
			if (key === "harmonyMode")
			{
				updateKeyScaleControlVisibility()
			}
			if (!pendingHarmonyOptionsUpdate)
			{
				pendingHarmonyOptionsUpdate = true
				queueMicrotask(() => {
					pendingHarmonyOptionsUpdate = false
					updatePlayerHarmonyOptions()
				})
			}
		}
		// TODO: Update GUI with the key value even if toggled manually
		// console.info("State Changed", { key,value, stateMachine } )
		// stateMachine.get()
		// associate inputs and selects with the state keys
		// const method = uiMap.get(key)
		// setElementCheckState(method, value)
	})

	if (!stateMachine.get("qr")){
		// if the QR code is not enabled, hide the element
		shareCodeElement.parentElement.style.display = "none"
	}
	syncOverlayCanvasVisibility()

	// http://localhost:909/?display=DisplayMediaVision2D&tooltips=true&advancedMode=false&showSettings=false&showPiano=false&metronome=true&backingTrack=true&clear=false&synch=true&disco=false&overlays=true&masks=true&eyes=true&quantise=true&text=true&spectrogram=true&speak=true&debug=false&stats=false&muted=false&players=1&stereo=true&stereoPan=true&midi=true&midiChannel=all&starSize=1&autoHide=true&loadMIDIPerformance=false&gamePad=false&model=face&qr=false&theme=theme-mit&instrumentPack=OpenGM24&photoSensitive=true&automationMode=true&referer=mit&bpm=81.56038486395421
	const referer = stateMachine.get("referer")
	
	const modelOptions = Object.assign( {}, DEFAULT_TENSORFLOW_OPTIONS )

	// Record stuff
	const { 
		getRecordedDuration, 
		isRecordingAvailable, 
		isRecording, 
		startRecording, 
		stopRecording
	} = recordAudio(sessionController)
	
	const personManager = new PersonManager()
	const playerProfiles = new PlayerProfileStore({ saveDebounceMs: 0 })
	const liveAppearanceSampler = createLiveAppearanceSampler(() => inputElement, 80)
	const matchFrameSize = { width: 0, height: 0 }
	const matchContext = {
		now: 0,
		frameSize: matchFrameSize,
		sampleAppearance: liveAppearanceSampler,
		profileStore: RECOGNISE_FACES_AUTOMATICALLY ? playerProfiles : null
	}
	const matchFaces = createMatchCache(personManager)
	let inference = null, modelRequest = 0, modelId = null
	const loadFaceModel = async file => {
		const request = ++modelRequest
		inference?.close()
		inference = null
		matchContext.sampleEmbedding = null
		modelId = null
		personManager.people.forEach((_, index) => {
			const slot = personManager.getSlotState(index)
			if (slot) slot.hasEmb = false
		})
		matchFaces.invalidate()
		if (!file) return setToast('Face model disabled.')
		try {
			const { createLiteRtFaceEmbedder } = await import('./people/face-embedder.js')
			const modelBytes = new Uint8Array(await file.arrayBuffer())
			const digest = await crypto.subtle.digest('SHA-256', modelBytes)
			const model = await createLiteRtFaceEmbedder({ modelBytes })
			if (request !== modelRequest) return model.close()
			modelId = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
			inference = createFaceInference(model, () => {
				loadFaceModel(null)
				setToast('Face model inference failed. Using standard tracking.')
			})
			matchContext.sampleEmbedding = inference.sample
			setToast('Local face model enabled for this session.')
		} catch {
			if (request === modelRequest) setToast('Could not load this face model. Using standard tracking.')
		}
	}
	const resetFaceTrackingState = () => {
		movement?.reset()
		personManager.resetFaceTracking()
		profileActions.reset()
		matchFaces.invalidate?.()
		liveAppearanceSampler.reset?.()
		inference?.reset()
	}
	const profileActions = createProfileActions({
		profiles: playerProfiles,
		embeddingModel: () => modelId,
		personManager,
		sampleAppearance: liveAppearanceSampler,
		frameSize: matchFrameSize,
		saveName: (person, name) => store.setItem('playerNames', { [person.storageKey]: name }),
		notify: message => setToast(message),
		refreshControls: person => updateProfileControls(person.controls, person),
		onSwap: () => matchFaces.invalidate?.()
	})

	// MIDI ---
	const midiManager = new MIDIConnectionManager()

	let webMidi
	let midi
	let midiButton
	let midiDevices = []

	// MIDI File ---
	// load MIDI Track model midi track  / save midi track
	let midiPerformance
	let midiPlayer
	let savedPerformance

	let globalChordPlayer

	// notify when users have played for more than X amount of time...
	const TIME_WHILE_PLAYING = stateMachine.get("timeout") ?? 3000
	const countdown = TIME_WHILE_PLAYING > 0 ? new Timeout( TIME_WHILE_PLAYING ) : null
	// immediately set the total time element on screen
	if (countdown ) { 
		document.getElementById("transport").hidden = false
		timeTotalElement.textContent = formatTimeStampFromSeconds( countdown.duration * 0.001, false ) // + " @ " + clock.timeCode
	}

	// timer (24 cycles per tick) metronome
	let clock

	let tempoUI
	let networkTiming

	// samples and synths
	let kit
	let patterns
	let drumArranger
	const drumStepScheduler = createDrumStepScheduler()
	let backingClockStart
	let lastBackingStepAt = 0
	let recorder
	let percussionPanKit
	let appliedPercussionStereoEnabled
	const appliedPercussionPan = new Map()

	// UI elements
	let waveforms = []
	let musicalKeyboard	
	let quanitiser

	// Automation & engager for installation booth setup
	let automator
	let useAutomator = true

	// public method to overwrite
	let callbackUpdate
	const drumPartListeners = new Set()
	const primaryBackingDrumParts = new Set(['kick', 'snare', 'hat', 'hatOpen', 'clap', 'cowbell', 'events'])
	const percussionQuantiser = createPercussionQuantiser()
	const scheduleMIDIInput = (callback, inputPerformanceTimeMs = clock.performanceTimeMs) => {
		const now = clock.audioTimeSeconds
		const inputAudioTime = clock.performanceToAudioTimeSeconds(inputPerformanceTimeMs)
		const triggerAt = getPercussionTriggerTime({
			inputAudioTime,
			now,
			quantise: stateMachine.get("quantise"),
			quantiser: percussionQuantiser,
		})
		return scheduleAtAudioTime({ now, triggerAt, callback })
	}
	let playPercussionPart
	const percussionHoldRepeater = createPercussionHoldRepeater({
		onRepeat: (part, options) => {
			const { onPercussionRepeat, ...soundOptions } = options
			onPercussionRepeat?.(part, soundOptions)
			return playPercussionPart?.(part, {
			...soundOptions,
			source: 'hold-repeat',
			})
		},
	})

	// Flags
	let isLoading = true
	let isOnline = navigator ? navigator.onLine : true

	// Machine Learning Model connections
	let isPredictionEngineBusy = false
	let fetchPredictionFromEngine
	let peoplePredictions = []
	let movement, receiveFaces, rejectFaces
	let faceRequest = 0
	const installFaceEngine = engine => {
		fetchPredictionFromEngine = engine
		isPredictionEngineBusy = false
		// Ignore late replies after a switch without a closure per frame.
		receiveFaces = data => { if (engine===fetchPredictionFromEngine) onPredictionResolved(data) }
		rejectFaces = error => { if (engine===fetchPredictionFromEngine) onPredictionRejected(error) }
	}
	const switchFaceTracking = async enabled => {
		const request = ++faceRequest
		if (!enabled) {
			fetchPredictionFromEngine?.dispose?.()
			installFaceEngine(null)
			peoplePredictions = []
			performanceProfiler.updateMetadata({trackingLatencyMs:null,trackingRoundTripMs:null})
			personManager.people.forEach(person=>{
				if (!movement.ownsGate(person)) stopPersonAudio(person)
			})
			resetFaceTrackingState()
			movement.status('face','')
			return
		}
		if (fetchPredictionFromEngine) return
		movement.status('face','Starting face tracking…')
		try {
			const type = await resolveFaceModelType(stateMachine.get('faceModel'))
			const models = await loadMLModels([type])
			const engine = await models.face(inputElement,modelOptions)
			if (request!==faceRequest) return engine.dispose?.()
			installFaceEngine(engine)
			movement.status('face','Face tracking ready')
		} catch (error) {
			if (request!==faceRequest) return
			console.warn('Face tracking unavailable',error)
			movement.status('face','Face tracking unavailable. Switch off and on to retry.')
		}
	}
	const frameStallMonitor = createFrameStallMonitor({
		onGap: () => {
			if (!display?.animationLoopRunning) return false
			predictionLoop(true)
		}
	})
	const performanceProfiler = createPerformanceProfiler({ frameStallMonitor })
	// Available after a long session without keeping a profiler recording open.
	globalThis.photosynthFrameStalls = frameStallMonitor
	globalThis.photosynthProfiler = performanceProfiler
	document.addEventListener('visibilitychange', () => frameStallMonitor.reset())
	window.addEventListener('pagehide', () => frameStallMonitor.reset())

	let performanceHud = null
	let setStatsEnabled = enabled => {
		const next = Boolean(enabled)
		stateMachine.set('stats', next)
		performanceHud?.toggle(next)
		const statsInput = doc.getElementById('button-stats')
		if (statsInput && statsInput.checked !== next) {
			statsInput.checked = next
			statsInput.parentElement?.classList.toggle('checked', next)
		}
		return next
	}
	performanceHud = createPerformanceHud(performanceProfiler, {
		doc,
		onClose: () => setStatsEnabled(false),
	})
	if (stateMachine.get('stats')) {
		performanceHud.show()
	}
	globalThis.electron?.profiler?.onToggle?.(() => {
		setStatsEnabled(!performanceHud.isVisible())
	})
	const trackedDialogs = Array.from(doc.querySelectorAll('dialog'))
	const hasOpenDialog = () => {
		for (let i = 0; i < trackedDialogs.length; i++) {
			if (trackedDialogs[i].open) return true
		}
		return false
	}

	// As each sample is 2403 ms long, we should try and do it 
	// as a factor of that, so perhaps bars would be better than BPM?
	let hasBeatJustPlayed = false
	let ultimateFailure = false
	let noFacesFound = false
	let isPersonLocatable = false
	let quantityOfActivePeople = 0

	let isMIDIAvailable = false

	let isCameraLoading = true
	// if the user leaves the tab or removes their face from the frame
	let isUserActive = false

	let hasUserStayedAfterTimeout = false
	
	// Comms IO
	let isBroadcastSlave = false
	let broadCast

	// Socket & WebRTC comms
	let channel

	let recordRequested = false
	let recordCancelRequested = false

	// for disco mode!
	const cameraPan = {x:1,y:1}
	// smoothed loudness that sways Light My Fire
	let fireLevel = 0

	// This allows us to determine how long the app has been running for?
	let counter = 0

	const killMIDI = (source = 'interface-killMIDI') =>{
		personManager.people.forEach(stopMIDIEyebrowsForPerson)
		stopAllActiveMIDIOutputNotes(source)
		getMIDIOutputs().forEach( MIDIoutput => stopActiveMIDIOutputNotes(MIDIoutput, source) )
	}
	
	// performance indicators
	const statistics = {
		lag:0, 
		drift:0
	}

	// UI ---------------------------------------------------------
	const showLoading = () => {
		body.classList.toggle("loading", true)
		main.setAttribute("aria-busy", true)
	}

	const hideLoading = () => {
		body.classList.toggle("loading", false)
		main.setAttribute("aria-busy", false)
	}

	// TODO : video or canvas copy
	// should canvas be transparent to let video bleed through?#
	// retrun true if we should copy the video output
	// onto the canvas.
	// NB. This should be only possible if we 
	// are *not* showing the video element underneith
	const shouldCopyVideoFrame = () => {
		return  stateMachine.get("clear") ? 
			false :  stateMachine.get("synch") ? 
				true : false
	}

	/**
	 * For Demonstration and automation purposes 
	 * where you want the entire app to be remote
	 * controlled, you can pass in an instance of the Automator
	 * @param {Automator} automataton 
	 * @returns Automator instance
	 */
	const setAutomator = automataton => {
		automator = automataton
		// console.log("Automator set", {useAutomator, automator} )
		return automator
	}



	const setBroadCaster = broadCaster => broadCast = broadCaster

	/**
	 *  Vocal mode uses speech synthesis to talk the toSay string
	 * and uses the accent dictated usually by the IP output
	 * @param {String} toSay Audio phrase to repeat
	 * @param {Boolean} clear Immediately end any xisting speech
	 */
	const speak = (toSay, clear=true) => {
		if ( stateMachine.get("speak") && hasSpeech() ) 
		{
			try{
				say(toSay,clear).catch(error => console.error("Speech Synthesis Error", error))
			}catch(error){
				console.error("Speech Synthesis Error", error)	
			}
		}
	}

	/**
	 * Set the tool tip toast popover
	 * TODO: a version of the instructor that also reads out the messages
	 * @param {String} message - String to write
	 * @param {?Number} time - time to display for
	 */
	const setToaster = (message, time=0) => {
		speak( message,true)
		setToast(message,time)
	}

	// AUDIO --------------------------------------------------

	let kickTimbreOptions = PRESETS_KICKS[0]  
	let snareTimbreOptions = PRESET_SNARES[0]
	let hatTimbreOptions = PRESET_HIHATS[0]
	let closedHatTimbreOptions = PRESET_HIHATS_CLOSED[0]
	let openHatTimbreOptions = PRESET_HIHATS_OPEN[0]
	let cowbellTimbreOptions = getCowbellPresetForStyle("Organic", "default")
	let bongoLowTimbreOptions = PRESET_LOW_BONGOS[0]
	let bongoHighTimbreOptions = PRESET_HIGH_BONGOS[0]
	let congaLowTimbreOptions = PRESET_LOW_CONGAS[0]
	let congaHighTimbreOptions = PRESET_HIGH_CONGAS[0]
	let congaMuteTimbreOptions = PRESET_MUTE_CONGAS[0]
	let cabasaTimbreOptions = PRESET_CABASAS[0]
	let maracasTimbreOptions = PRESET_MARACAS[0]
	let triangleMuteTimbreOptions = PRESET_MUTED_TRIANGLES[0]
	let triangleOpenTimbreOptions = PRESET_OPEN_TRIANGLES[1]
	const backingSnareSubHitTimbre = {}
	const backingHatSubHitTimbre = {}
	const extendedPercussionTimbreOptions = { ...DEFAULT_EXTENDED_PERCUSSION_TIMBRES }
	const capturePercussionSound = () => {
		const saved = [kickTimbreOptions, snareTimbreOptions, hatTimbreOptions, closedHatTimbreOptions, openHatTimbreOptions,
			cowbellTimbreOptions, bongoLowTimbreOptions, bongoHighTimbreOptions, congaLowTimbreOptions, congaHighTimbreOptions,
			congaMuteTimbreOptions, cabasaTimbreOptions, maracasTimbreOptions, triangleMuteTimbreOptions, triangleOpenTimbreOptions]
		const extended = {...extendedPercussionTimbreOptions}
		return () => {
			;[kickTimbreOptions, snareTimbreOptions, hatTimbreOptions, closedHatTimbreOptions, openHatTimbreOptions,
				cowbellTimbreOptions, bongoLowTimbreOptions, bongoHighTimbreOptions, congaLowTimbreOptions, congaHighTimbreOptions,
				congaMuteTimbreOptions, cabasaTimbreOptions, maracasTimbreOptions, triangleMuteTimbreOptions, triangleOpenTimbreOptions] = saved
			Object.assign(extendedPercussionTimbreOptions, extended)
		}
	}
	const getAuxiliaryPercussionTimbre = part => {
		switch (part) {
			case 'bongoLow': return bongoLowTimbreOptions
			case 'bongoHigh': return bongoHighTimbreOptions
			case 'congaLow': return congaLowTimbreOptions
			case 'congaHigh': return congaHighTimbreOptions
			case 'congaMute': return congaMuteTimbreOptions
			case 'cabasa': return cabasaTimbreOptions
			case 'maracas': return maracasTimbreOptions
			case 'triangleMute': return triangleMuteTimbreOptions
			case 'triangleOpen': return triangleOpenTimbreOptions
			default: return extendedPercussionTimbreOptions[part]
		}
	}
	const percussionPatternPresets = PERCUSSION_PRESETS.filter(preset => preset.groove)
	let eyeControlledDrumTimbreCache
	let mutedPartsArranger
	let mutedKick
	let mutedSnare
	let mutedHat
	const setHatPair = hat => {
		const pair = getHihatPair(hat)
		hatTimbreOptions = hat
		closedHatTimbreOptions = pair.closed
		openHatTimbreOptions = pair.open
	}

	const scaleDrumValue = (value, amount, min, max) => clamp(value * amount, min, max)
	const shiftDrumValue = (value, amount, min, max) => clamp(value + amount, min, max)
	const getFiniteDrumControl = (value) => Number.isFinite(value) ? value : 0
	const eyeDrumControls = {}
	const getPersonEyeDrumControls = (person) => {
		const prediction = person && person.data ? person.data : {}
		const leftEye = clamp(getFiniteDrumControl(prediction.leftEyeDirection ?? prediction.eyeDirection), -1, 1)
		const rightEye = clamp(getFiniteDrumControl(prediction.rightEyeDirection ?? prediction.eyeDirection), -1, 1)
		const leftEyeClosed = prediction.leftEyeClosed ?? (person ? !person.isLeftEyeOpen : false)
		const rightEyeClosed = prediction.rightEyeClosed ?? (person ? !person.isRightEyeOpen : false)

		eyeDrumControls.leftEyeLeft = Math.max(0, -leftEye)
		eyeDrumControls.leftEyeRight = Math.max(0, leftEye)
		eyeDrumControls.rightEyeLeft = Math.max(0, -rightEye)
		eyeDrumControls.rightEyeRight = Math.max(0, rightEye)
		eyeDrumControls.crossEyed = Math.abs(leftEye - rightEye) * 0.5
		eyeDrumControls.leftEyeClosed = leftEyeClosed
		eyeDrumControls.rightEyeClosed = rightEyeClosed
		return eyeDrumControls
	}
	const playNextEyeControlledDrumPart = (pattern, instrument, options, muted, triggerAt) => {
		if (muted)
		{
			pattern.next()
			return false
		}
		return playNextPart( pattern, instrument, options, triggerAt )
	}
	const notifyDrumPart = (part, detail={}) => {
		if (!part) return
		for (const listener of drumPartListeners) {
			listener(part, detail)
		}
	}
	const notifyBackingDrumPart = (part, velocity, triggerAt, source='backingTrack', open) => {
		if (!drumPartListeners.size) return
		const detail = { velocity, triggerAt, source }
		if (open !== undefined) detail.open = open
		notifyDrumPart(part, detail)
	}
	const addDrumPartListener = listener => {
		drumPartListeners.add(listener)
		return () => drumPartListeners.delete(listener)
	}
	const createEyeControlledDrumTimbres = () => {
		const person = personManager.getPerson(0)
		const eyes = getPersonEyeDrumControls(person)
		const snappy = eyes.leftEyeLeft
		const roomy = eyes.leftEyeRight
		const beef = eyes.rightEyeLeft
		const tight = eyes.rightEyeRight
		const chatter = eyes.crossEyed
		const cached = eyeControlledDrumTimbreCache
		if (cached &&
			cached.kickPreset === kickTimbreOptions &&
			cached.snarePreset === snareTimbreOptions &&
			cached.hatPreset === hatTimbreOptions &&
			cached.snappy === snappy && cached.roomy === roomy &&
			cached.beef === beef && cached.tight === tight && cached.chatter === chatter &&
			cached.leftEyeClosed === eyes.leftEyeClosed &&
			cached.rightEyeClosed === eyes.rightEyeClosed)
		{
			return cached.timbres
		}

		const kick = Object.assign({}, kickTimbreOptions)
		const snare = Object.assign({}, snareTimbreOptions)
		const hat = Object.assign({}, hatTimbreOptions)

		// Left eye sculpts snare length: left snaps, right blooms.
		snare.length = scaleDrumValue(snare.length, 1 - snappy * 0.55 + roomy * 1.35, 0.035, 1.5)
		snare.attack = scaleDrumValue(snare.attack, 1 - snappy * 0.9 + roomy * 1.5, 0.0002, 0.09)
		snare.decay = scaleDrumValue(snare.decay, 1 - snappy * 0.65 + roomy * 1.15, 0.012, 0.6)
		snare.highpassStart = scaleDrumValue(snare.highpassStart, 1 + snappy * 0.7 - roomy * 0.25, 250, 11000)
		snare.highpassEnd = scaleDrumValue(snare.highpassEnd, 1 + snappy * 0.45 - roomy * 0.2, 120, 9000)
		snare.bandpassEnd = scaleDrumValue(snare.bandpassEnd, 1 + snappy * 0.55 + chatter * 0.4, 500, 12000)
		snare.triStart = scaleDrumValue(snare.triStart, 1 + snappy * 0.3 - roomy * 0.1, 30, 650)
		snare.type = snappy > 0.65 ? "square" : snare.type

		// Right eye sculpts the kick: left adds body, right tucks it in.
		kick.length = scaleDrumValue(kick.length, 1 + beef * 1.2 - tight * 0.55, 0.035, 1.8)
		kick.decay = scaleDrumValue(kick.decay, 1 + beef * 0.8 - tight * 0.45, 0.002, 0.16)
		kick.sustain = shiftDrumValue(kick.sustain, beef * 0.22 - tight * 0.18, 0.05, 1.25)
		kick.release = scaleDrumValue(kick.release, 1 + beef * 1.4 - tight * 0.65, 0.001, 1.4)
		kick.sineSustain = scaleDrumValue(kick.sineSustain || kick.sineApex, 1 - beef * 0.35 + tight * 0.2, 18, 180)
		kick.sineEnd = scaleDrumValue(kick.sineEnd, 1 - beef * 0.35 + tight * 0.45, 18, 120)
		kick.triEnd = scaleDrumValue(kick.triEnd, 1 - beef * 0.25 + tight * 0.35, 20, 160)
		kick.sineApex = scaleDrumValue(kick.sineApex, 1 + tight * 0.22, 35, 260)

		// When the eyes disagree, let the hats fizz and chatter a little.
		hat.length = scaleDrumValue(hat.length, 1 + roomy * 0.75 - tight * 0.35 + chatter * 0.5, 0.015, 0.7)
		hat.release = scaleDrumValue(hat.release, 1 + roomy * 1.2 - tight * 0.45 + chatter * 0.8, 0.002, 0.2)
		hat.decay = scaleDrumValue(hat.decay, 1 + chatter * 0.8, 0.002, 0.2)
		hat.highpass = scaleDrumValue(hat.highpass, 1 + snappy * 0.25 + tight * 0.18 - beef * 0.22, 1500, 18000)
		hat.bandpass = scaleDrumValue(hat.bandpass, 1 + snappy * 0.35 + chatter * 0.5, 2500, 22000)
		hat.fundamental = scaleDrumValue(hat.fundamental, 1 + chatter * 0.7 - beef * 0.15, 20, 95)

		const timbres = {
			kick,
			snare,
			hat,
			muteKick:eyes.rightEyeClosed,
			muteSnare:eyes.leftEyeClosed,
			muteHat:eyes.leftEyeClosed && eyes.rightEyeClosed,
		}
		eyeControlledDrumTimbreCache = {
			kickPreset:kickTimbreOptions,
			snarePreset:snareTimbreOptions,
			hatPreset:hatTimbreOptions,
			snappy,
			roomy,
			beef,
			tight,
			chatter,
			leftEyeClosed:eyes.leftEyeClosed,
			rightEyeClosed:eyes.rightEyeClosed,
			timbres
		}
		return timbres
	}
	const syncDrumMutedParts = timbres => {
		if (mutedPartsArranger !== drumArranger ||
			mutedKick !== timbres.muteKick ||
			mutedSnare !== timbres.muteSnare ||
			mutedHat !== timbres.muteHat)
		{
			mutedPartsArranger = drumArranger
			mutedKick = timbres.muteKick
			mutedSnare = timbres.muteSnare
			mutedHat = timbres.muteHat
			drumArranger?.setMutedParts({ kick:mutedKick, snare:mutedSnare, hat:mutedHat })
		}
	}

	const setRandomDrumTimbres = (notify=true) => {
		const randomPreset = presets => presets[Math.floor(Math.random() * presets.length)]
		kickTimbreOptions = getRandomKickPreset()
		snareTimbreOptions = getRandomSnarePreset()
		setHatPair(getRandomHihatPreset())
		cowbellTimbreOptions = getRandomCowbellPreset()
		bongoLowTimbreOptions = randomPreset(PRESET_LOW_BONGOS)
		bongoHighTimbreOptions = randomPreset(PRESET_HIGH_BONGOS)
		congaLowTimbreOptions = randomPreset(PRESET_LOW_CONGAS)
		congaHighTimbreOptions = randomPreset(PRESET_HIGH_CONGAS)
		congaMuteTimbreOptions = randomPreset(PRESET_MUTE_CONGAS)
		cabasaTimbreOptions = randomPreset(PRESET_CABASAS)
		maracasTimbreOptions = randomPreset(PRESET_MARACAS)
		triangleMuteTimbreOptions = randomPreset(PRESET_MUTED_TRIANGLES)
		triangleOpenTimbreOptions = randomPreset(PRESET_OPEN_TRIANGLES)
		const randomExtendedPools = {
			rideBell:[PRESET_RIDE_BELL, ...PRESET_COWBELLS_LOOP],
			agogoHigh:PRESET_COWBELLS_LOOP,
			agogoLow:PRESET_COWBELLS_LOOP,
		}
		for (const [part, presets] of Object.entries(EXTENDED_PERCUSSION_PRESET_COLLECTIONS)) {
			extendedPercussionTimbreOptions[part] = randomPreset(randomExtendedPools[part] ?? presets)
		}
		// console.info("Setting drum timbres!", 
		// 	{
		// 		kickTimbreOptions,
		// 		snareTimbreOptions,
		// 		hatTimbreOptions
		// 	}
		// )
		// only show percussion change notification if playing percussion
		if (notify && stateMachine.get("backingTrack"))
		{
			setFeedback( `Percussion REMIX [${kickTimbreOptions.name}, ${snareTimbreOptions.name}, ${hatTimbreOptions.name}]`, 0, 'beats' )	 
		}
	}

	const percussionPresetIndexes = new Map([
		[PRESETS_KICKS, new Map(PRESETS_KICKS.map(preset => [preset.name, preset]))],
		[PRESET_SNARES, new Map(PRESET_SNARES.map(preset => [preset.name, preset]))],
		[PRESET_HIHATS, new Map(PRESET_HIHATS.map(preset => [preset.name, preset]))],
		[PRESET_COWBELLS, new Map(PRESET_COWBELLS.map(preset => [preset.name, preset]))],
		[PRESET_BONGOS, new Map(PRESET_BONGOS.map(preset => [preset.name, preset]))],
		[PRESET_CONGAS, new Map(PRESET_CONGAS.map(preset => [preset.name, preset]))],
		[PRESET_SHAKERS, new Map(PRESET_SHAKERS.map(preset => [preset.name, preset]))],
		[PRESET_TRIANGLES, new Map(PRESET_TRIANGLES.map(preset => [preset.name, preset]))],
	])
	for (const presets of Object.values(EXTENDED_PERCUSSION_PRESET_COLLECTIONS)) {
		if (!percussionPresetIndexes.has(presets)) {
			percussionPresetIndexes.set(presets, new Map(presets.map(preset => [preset.name, preset])))
		}
	}

	const findPercussionPreset = (presets, name) => {
		return percussionPresetIndexes.get(presets)?.get(name)
	}

	const applyPercussionKitPreset = (kitPreset={}) => {
		const kick = findPercussionPreset(PRESETS_KICKS, kitPreset.kick)
		const snare = findPercussionPreset(PRESET_SNARES, kitPreset.snare)
		const hat = findPercussionPreset(PRESET_HIHATS, kitPreset.hat)
		const cowbell = findPercussionPreset(PRESET_COWBELLS, kitPreset.cowbell)
		const bongoLow = findPercussionPreset(PRESET_BONGOS, kitPreset.bongoLow)
		const bongoHigh = findPercussionPreset(PRESET_BONGOS, kitPreset.bongoHigh)
		const congaLow = findPercussionPreset(PRESET_CONGAS, kitPreset.congaLow)
		const congaHigh = findPercussionPreset(PRESET_CONGAS, kitPreset.congaHigh)
		const congaMute = findPercussionPreset(PRESET_CONGAS, kitPreset.congaMute)
		const cabasa = findPercussionPreset(PRESET_SHAKERS, kitPreset.cabasa)
		const maracas = findPercussionPreset(PRESET_SHAKERS, kitPreset.maracas)
		const triangleMute = findPercussionPreset(PRESET_TRIANGLES, kitPreset.triangleMute)
		const triangleOpen = findPercussionPreset(PRESET_TRIANGLES, kitPreset.triangleOpen)

		if (kick)
		{
			kickTimbreOptions = kick
		}
		if (snare)
		{
			snareTimbreOptions = snare
		}
		if (hat)
		{
			setHatPair(hat)
		}
		if (cowbell)
		{
			cowbellTimbreOptions = cowbell
		}
		else if (kitPreset.cowbell === false)
		{
			cowbellTimbreOptions = null
		}
		if (bongoLow) bongoLowTimbreOptions = bongoLow
		if (bongoHigh) bongoHighTimbreOptions = bongoHigh
		if (congaLow) congaLowTimbreOptions = congaLow
		if (congaHigh) congaHighTimbreOptions = congaHigh
		if (congaMute) congaMuteTimbreOptions = congaMute
		if (cabasa) cabasaTimbreOptions = cabasa
		if (maracas) maracasTimbreOptions = maracas
		if (triangleMute) triangleMuteTimbreOptions = triangleMute
		if (triangleOpen) triangleOpenTimbreOptions = triangleOpen
		for (const [part, presets] of Object.entries(EXTENDED_PERCUSSION_PRESET_COLLECTIONS)) {
			const selected = findPercussionPreset(presets, kitPreset[part])
			if (selected) extendedPercussionTimbreOptions[part] = selected
		}
	}

	const applyPercussionSoundPreset = presetName => {
		const preset = getPercussionPreset(presetName)
		if (!preset)
		{
			return null
		}

		applyPercussionKitPreset(preset.kit)
		if (preset.kit.cowbell === undefined)
		{
			cowbellTimbreOptions = getCowbellPresetForStyle(preset.group, preset.id)
		}
		return preset
	}

	const readPercussionPatternSelection = value => {
		const values = Array.isArray(value) ? value : String(value ?? '').split(',')
		const selected = [...new Set(values.filter(Boolean))].slice(0, 3)
		return selected.length ? selected : ['random']
	}

	const applyPercussionPatternPresets = presetNames => {
		const presets = readPercussionPatternSelection(presetNames)
			.map(getPercussionPreset)
			.filter(preset => preset?.groove)
		if (!presets.length) return []

		const groove = createCompositeDrumGroove(presets.map(preset => DRUM_GROOVES[preset.groove]))
		const intent = presets[0].intent ?? {}
		drumArranger = createDrumArranger({
			seed:presets.map(preset => preset.seed ?? preset.id).join('+'),
			groove,
			bpm:clock?.BPM ?? stateMachine.get("bpm") ?? 0,
			rapidPercussion:stateMachine.get("rapidPercussion") === true,
			performanceControl:stateMachine.get("performanceDrums") !== false,
			intent,
			phraseBars:Math.max(...presets.map(preset => preset.phraseBars ?? 1)),
			stepsPerBar:Math.max(...presets.map(preset => preset.stepsPerBar ?? 16))
		})
		drumArranger.setIntent(intent)

		const program = presets.find(preset => Number.isFinite(preset.program))?.program
		if (Number.isFinite(program)) changeDrumPattern(program, false)
		return presets
	}

	const applyPercussionPatternPreset = presetName => applyPercussionPatternPresets([presetName])[0] ?? null

	const applyPercussionPreset = presetName => {
		const soundPreset = applyPercussionSoundPreset(presetName)
		const patternPreset = applyPercussionPatternPreset(presetName)
		return soundPreset && patternPreset ? soundPreset : null
	}

	/**
	 * Set the drum pattern number
	 * @param {Number} program 
	 */
	const changeDrumPattern = ( program=0, notify=true ) => {
		patterns = getKitSequence( program )
		if (notify && stateMachine.get("backingTrack"))
		{
			setFeedback( "Backing Track REMIX!", 0, 'beats' )	
		}
		return patterns
	}

	/**
	 * Randomise the drum patterns to create a distinct
	 * and unique style and sound 
	 */
	const setRandomDrumPattern = (notify=true) => {
		const randomProgram = Math.floor( 17 + Math.random() * 23 )
		const preset = percussionPatternPresets[Math.floor(Math.random() * percussionPatternPresets.length)]
		drumArranger = createDrumArranger({
			seed:`random-${Date.now()}-${preset.id}`,
			groove:preset.groove,
			bpm:clock?.BPM ?? stateMachine.get("bpm") ?? 0,
			rapidPercussion:stateMachine.get("rapidPercussion") === true,
			performanceControl:stateMachine.get("performanceDrums") !== false,
			intent:preset.intent ?? {},
			phraseBars:preset.phraseBars,
			stepsPerBar:preset.stepsPerBar,
		})
		changeDrumPattern(randomProgram, notify)
	} 

	const percussionPanAliases = Object.freeze({
		'low-tom':'tomLow',
		'mid-tom':'tomMid',
		'high-tom':'tomHigh',
	})
	const getCurrentPercussionPanPositions = () => {
		const prediction = personManager.getPerson(0)?.data ?? {}
		const stereoEnabled = stateMachine.get('stereo') !== false
		if (percussionPanKit !== kit) {
			percussionPanKit = kit
			appliedPercussionStereoEnabled = undefined
			appliedPercussionPan.clear()
		}
		if (appliedPercussionStereoEnabled !== stereoEnabled) {
			kit?.setStereoEnabled?.(stereoEnabled)
			appliedPercussionStereoEnabled = stereoEnabled
		}
		const performancePan = getPerformanceDrumStereoPan(
			prediction.eyesHorizontal ?? prediction.eyeDirection,
			stateMachine.get('performanceDrums') !== false && stereoEnabled
		)
		return getPercussionStereoPositions(
			stateMachine.get('percussionPanning') ?? DEFAULT_PERCUSSION_PANNING_PRESET,
			performancePan,
			stereoEnabled
		)
	}
	const setPercussionPartPan = (part, positions, triggerAt) => {
		const panPart = percussionPanAliases[part] ?? part
		const pan = positions[panPart]
		if (Number.isFinite(pan) && Math.abs((appliedPercussionPan.get(panPart) ?? Infinity) - pan) > 0.001) {
			kit?.setPartPan?.(panPart, pan, triggerAt)
			appliedPercussionPan.set(panPart, pan)
		}
		return pan
	}
	const triggerDrumVoice = (voice, timbre, velocity, triggerAt) => {
		if (typeof voice?.trigger === 'function') return voice.trigger(timbre, velocity, triggerAt)
		return voice?.({ ...(timbre ?? {}), velocity, triggerAt })
	}
	const applyPercussionPanning = () => {
		const positions = getCurrentPercussionPanPositions()
		for (const part of Object.keys(positions)) setPercussionPartPan(part, positions)
		return positions
	}

	playPercussionPart = (part, options={}) => {
		resumeAudio()

		const now = audioContext.currentTime
		const triggerAt = getPercussionTriggerTime({
			now,
			triggerAt: options.triggerAt,
			quantise: stateMachine.get("quantise"),
			quantiser: percussionQuantiser,
		})
		const eyeControlledTimbres = createEyeControlledDrumTimbres()
		const panningPositions = getCurrentPercussionPanPositions()
		const triggerOptions = { velocity: 1, ...options, triggerAt }
		const play = (name, trigger, voiceOptions={}) => {
			const resolvedOptions = { ...voiceOptions, ...triggerOptions }
			setPercussionPartPan(name, panningPositions, triggerAt)
			notifyDrumPart(name, resolvedOptions)
			return trigger(resolvedOptions)
		}
		const extendedPart = EXTENDED_PERCUSSION_PART_ALIASES[part]
		if (extendedPart) {
			if (extendedPart === 'cuicaMute') kit.cuicaOpen.choke(0.006, triggerAt)
			if (extendedPart === 'surdoMute') kit.surdoOpen.choke(0.006, triggerAt)
			return play(part, kit[extendedPart], extendedPercussionTimbreOptions[extendedPart])
		}

		switch(part)
		{
			case 'kick':
				return play('kick', kit.kick, eyeControlledTimbres.kick)

			case 'sub-kick':
				return play('sub-kick', kit.kick, {
					...eyeControlledTimbres.kick,
					length: 0.62, triStart: 92, triEnd: 34, sineStart: 110, sineApex: 70, sineEnd: 30,
				})

			case 'low-tom':
				return play('low-tom', kit.tomLow, extendedPercussionTimbreOptions.tomLow)

			case 'mid-tom':
				return play('mid-tom', kit.tomMid, extendedPercussionTimbreOptions.tomMid)

			case 'high-tom':
				return play('high-tom', kit.tomHigh, extendedPercussionTimbreOptions.tomHigh)

			case 'snare':
				return play('snare', kit.snare, eyeControlledTimbres.snare)

			case 'rim':
				return play('rim', kit.rimshot, extendedPercussionTimbreOptions.rimshot)

			case 'hat':
				return play('hat', kit.hat, eyeControlledTimbres.hat)

			case 'shaker':
			case 'maracas':
				return play('maracas', kit.maracas, maracasTimbreOptions)

			case 'cabasa':
				return play('cabasa', kit.cabasa, cabasaTimbreOptions)

			case 'high-bongo':
				return play('high-bongo', kit.bongoHigh, bongoHighTimbreOptions)

			case 'low-bongo':
				return play('low-bongo', kit.bongoLow, bongoLowTimbreOptions)

			case 'mute-conga':
				return play('mute-conga', kit.congaMute, congaMuteTimbreOptions)

			case 'high-conga':
				return play('high-conga', kit.congaHigh, congaHighTimbreOptions)

			case 'low-conga':
				return play('low-conga', kit.congaLow, congaLowTimbreOptions)

			case 'mute-triangle':
				kit.triangleOpen.choke(0.006, triggerAt)
				return play('mute-triangle', kit.triangleMute, triangleMuteTimbreOptions)

			case 'open-triangle':
			case 'triangle':
				return play('open-triangle', kit.triangleOpen, triangleOpenTimbreOptions)

			case 'crash':
				return play('crash', kit.crash, extendedPercussionTimbreOptions.crash)

			case 'ride':
				return play('ride', kit.ride, extendedPercussionTimbreOptions.ride)

			case 'clap':
				return play('clap', kit.clap)

			case 'cowbell':
				return cowbellTimbreOptions ? play('cowbell', kit.cowbell, cowbellTimbreOptions) : false

			case 'clack':
				return play('clack', kit.clack)

			default:
				return null
		}
	}

	// A drum hit that came in over MIDI, already quantised if it should be
	const CHOKED_BY = { triangleMute:'triangleOpen', cuicaMute:'cuicaOpen', surdoMute:'surdoOpen', hatPedal:'hat' }
	const playMIDIDrum = ({ part, open }, velocity=1) => {
		if (!kit?.[part] || stateMachine.get("muted")) return
		const triggerAt = audioContext.currentTime
		const timbre = part === 'hat' ? (open ? openHatTimbreOptions : closedHatTimbreOptions)
			: part === 'cowbell' ? cowbellTimbreOptions
			: createEyeControlledDrumTimbres()[part] ?? getAuxiliaryPercussionTimbre(part)
		if (CHOKED_BY[part]) kit[CHOKED_BY[part]].choke(0.006, triggerAt)
		setPercussionPartPan(part, getCurrentPercussionPanPositions(), triggerAt)
		notifyDrumPart(part, { velocity, triggerAt, source:'midi', open })
		kit[part]({ ...timbre, ...(part === 'hat' && { open }), velocity, triggerAt, sendMIDI:false })
	}

	const setPercussionInput = (inputId, part, pressed, options={}) => {
		if (!pressed) {
			percussionHoldRepeater.release(inputId)
			return false
		}
		if (!percussionHoldRepeater.press(inputId, part, options)) return false
		const { onPercussionRepeat, ...soundOptions } = options
		playPercussionPart(part, soundOptions)
		return true
	}

	const releasePercussionInputs = prefix =>
		percussionHoldRepeater.releasePrefix(prefix)

	const getClockPulse = () => clock.totalBarsElapsed * clock.totalDivisions + clock.divisionsElapsed

	// Start tells devices to play from the top on the next beat, so the drums
	// join them there
	const startMIDIDevices = () => {
		if (!isMIDIEnabled()) return
		const beat = queueMIDIStart(getClockPulse() + 1)
		if (beat === null) return
		drumArranger?.restart()
		drumStepScheduler.reset(beat)
	}

	/**
	 * Toggle the background synthesized percussion
	 */
	const startBackgroundPercussion = (updateGUI=true) => {
		stateMachine.set( 'backingTrack', true, updateGUI ? buttonPercussion : null )
		startMIDIDevices()
		setFeedback( "Backing track starting", 0, 'beats'  )
	}	
	
	const stopBackgroundPercussion = (updateGUI=true) => {
		stateMachine.set( 'backingTrack', false, updateGUI ? buttonPercussion : null )
		if (isMIDIEnabled()) sendMIDITransportToOutputs('stop', getMIDIOutputs())
		setFeedback( "Ending Backing Track", 0, 'silence' )
	}
	const toggleBackgroundPercussion = (updateGUI=true) => {
		const isEnabled = stateMachine.toggle( 'backingTrack', updateGUI ? buttonPercussion : null )
		if (isEnabled) startMIDIDevices()
		else if (isMIDIEnabled()) sendMIDITransportToOutputs('stop', getMIDIOutputs())
		setFeedback( isEnabled ? "Backing track starting" : "Ending Backing Track", 0, isEnabled ? 'beats' : 'silence' )
	}
	const isPhotosensitiveSafe = () => Boolean(
		stateMachine.get("photoSensitive") ||
		document.documentElement.classList.contains('a11y-photoSensitive') ||
		document.documentElement.classList.contains('a11y-reduce-motion')
	)

	/**
	 * Control the "visualiser" feedback
	 * @param {Boolean} enabled 
	 */
	const setDiscoMode = (enabled=null, updateGUI=true) => {
		if (enabled === null)
		{
			enabled = !stateMachine.get("disco")
		}
		if (enabled && isPhotosensitiveSafe())
		{
			enabled = false
			setFeedback("Disco Mode is disabled while photosensitive-safe mode is active", 0, 'disco')
		}
		if (enabled)
		{
			setFeedback("Disco Mode UNLOCKED!",0, 'disco')
			display.nextFilter( )
		}else{
			if (!isPhotosensitiveSafe()) {
				setFeedback("Disco Mode disabled",0, 'disco')
			}
			display.resetFilter( )
		}
		stateMachine.set("disco", enabled, updateGUI ? buttonDiscoModeToggle : null )
	}

	/**
	 * 
	 */
	const toggleDiscoMode = () => {
		const isEnabled = !stateMachine.get( 'disco' )
		setDiscoMode( isEnabled )
	}
	/**
	 * FIXME: Update GUI
	 * This sets the master volume below the compressor
	 * @param {Number} value 
	 * @returns volume
	 */
	const setMasterVolume = value => {
		const volume = setVolume(value)
		stateMachine.set('volume', volume)
		const percentage = Math.ceil(volume * 100)
		store.setItem('audio', { ...(store.getItem('audio') ?? {}), volume })
		// console.info("Setting volume", volume, "to", percentage + "%")
		setFeedback(`Volume ${percentage}%`,0, 'volume')
		return volume
	}

	const resumeAudio = () => {
		instrumentFactory?.voiceEngineHost.backend?.resume?.()
		if (audioContext?.state === 'suspended')
		{
			return audioContext.resume()
		}
		return Promise.resolve(audioContext?.state)
	}

	const explainMIDITempo = () => setFeedback( `Tempo follows ${getMIDIClockStatus().leaderName}. Choose the internal clock in MIDI to set it here`, 0, 'tempo' )

	/**
	 *  This sets the rate of the master clock that gets transported 
	 *  through the app in order to perform time based actions
	 *  Set the speed of this track by how many ticks per minute
	 *  60,000 / BPM = one beat in milliseconds
	 * @param {Number} bpm Beats per minute
	 * @returns {Number} New Tempo
	 */
	const setBPM = (bpm, save=true) => {
		if (networkTiming?.room.active) {
			const requested = Number(bpm)
			if (networkTiming.room.canEdit && Number.isFinite(requested) && requested >= 10 && requested <= 300) networkTiming.room.setTransport({ bpm: requested })
			return clock.BPM
		}
		if (isFollowingMIDIClock())
		{
			explainMIDITempo()
			return clock.BPM
		}
		clock.BPM = bpm
		sessionController.setTempo(bpm)
		refreshMIDIClockStatus()
		if (save)
		{
			stateMachine.set( 'bpm', bpm, selects.tempo )
			setFeedback( `Tempo set to ${Math.ceil(bpm)} BPM (Period set at ${Math.ceil(clock.period)} ms between bars)`, 0, 'tempo' )
		}
		return clock.BPM
	}

	const getGlobalArpeggioRate = () => normaliseArpeggioRate(stateMachine.get('arpRate'))
	const getArpeggioRateFeedbackMessage = rate => {
		const label = getArpeggioRateLabel(rate)
		return hasPresentArpeggioPlayer(personManager.people) ?
			`ARP rate set to ${label}` :
			`ARP rate set to ${label}. To hear it, someone present needs to be set to ARP mode.`
	}

	const syncTempoControls = () => {
		const tempoRange = document.getElementById("tempo-input-range")
		const tempoField = document.getElementById("tempo-input-text")
		const swingRange = document.getElementById("tempo-swing-range")
		const swingOutput = document.getElementById("tempo-swing-output")

		if (tempoRange)
		{
			tempoRange.value = clock.BPM
		}
		if (tempoField)
		{
			tempoField.value = Number(clock.BPM).toFixed(1)
		}
		if (swingRange)
		{
			swingRange.value = clock.swing
		}
		if (swingOutput)
		{
			swingOutput.value = `${Math.round(clock.swing * 100)}%`
			swingOutput.innerText = swingOutput.value
		}
	}

	const applyEnsemblePresetOptions = (preset={}) => {
		const { tempo, harmony, percussion } = preset

		if (tempo && clock)
		{
			if (Number.isFinite(tempo.bpm))
			{
				setBPM(tempo.bpm)
			}
			if (Number.isFinite(tempo.swing))
			{
				if (networkTiming?.room.active) networkTiming.room.setTransport({ swing: tempo.swing })
				else clock.swing = tempo.swing
				stateMachine.set("swing", clock.swing)
			}
			syncTempoControls()
		}

		if (harmony)
		{
			if (harmony.mode === "free-range")
			{
				stateMachine.set("harmonyMode", "free-range")
				if (selects.key)
				{
					selects.key.value = "free-range"
				}
			}else{
				stateMachine.set("harmonyMode", "global-key")
				if (harmony.key)
				{
					stateMachine.set("key", harmony.key, selects.key)
					if (selects.key)
					{
						selects.key.value = normaliseKeyName(getPitchClassForKey(harmony.key))
					}
				}
				if (harmony.scale)
				{
					stateMachine.set("keyScale", harmony.scale, selects.keyScale)
					if (selects.keyScale)
					{
						selects.keyScale.value = harmony.scale
					}
				}
			}
			updateKeyScaleControlVisibility()
		}

		if (percussion)
		{
			const patternPreset = getPercussionPreset(percussion.pattern)
			const soundPreset = getPercussionPreset(percussion.sound)
			if (patternPreset?.groove)
			{
				stateMachine.set("percussionPattern", patternPreset.id, selects.percussionPattern)
				if (selects.percussionPattern) selects.percussionPattern.value = patternPreset.id
			}
			if (soundPreset)
			{
				applyPercussionSoundPreset(soundPreset.id)
				stateMachine.set("percussionSound", soundPreset.id, selects.percussionSound)
				if (selects.percussionSound) selects.percussionSound.value = soundPreset.id
			}
			if (patternPreset || soundPreset)
			{
				stateMachine.set("drumkit", "", selects.drumkit)
				if (selects.drumkit) selects.drumkit.value = ""
			}
			applyPercussionKitPreset(percussion.kit)
			if (percussion.enabled === false)
			{
				stateMachine.set("backingTrack", false, buttonPercussion)
				setElementCheckState(buttonPercussion, false)
				kit?.cancel()
			}
			if (percussion.enabled === true)
			{
				stateMachine.set("backingTrack", true, buttonPercussion)
				setElementCheckState(buttonPercussion, true)
			}
			if (percussion.seed || percussion.intent || percussion.groove || patternPreset?.groove)
			{
				drumArranger = createDrumArranger({
					seed:percussion.seed ?? patternPreset?.seed ?? preset.id,
					groove:percussion.groove ?? patternPreset?.groove,
					bpm:clock?.BPM ?? stateMachine.get("bpm") ?? 0,
					rapidPercussion:stateMachine.get("rapidPercussion") === true,
					performanceControl:stateMachine.get("performanceDrums") !== false,
					intent:percussion.intent ?? patternPreset?.intent ?? {},
					phraseBars:percussion.phraseBars ?? patternPreset?.phraseBars,
					stepsPerBar:percussion.stepsPerBar ?? patternPreset?.stepsPerBar
				})
			}
			if (percussion.intent)
			{
				drumArranger?.setIntent(percussion.intent)
			}
			if (Number.isFinite(percussion.program))
			{
				changeDrumPattern(percussion.program)
			}
			if (percussion.fill)
			{
				drumArranger?.requestFill(1)
			}
		}
	}

	// PRESETS & INSTRUMENTS ==========================================================================================

	/**
	 * Instruments : Load for all people!
	 * @param {String} method Name of method to call on Person
	 * @param {Function} callback Method to run once instruments have loaded
	 * @returns {Function} instrument name (raw)
	 */
	let instrumentFeedbackBatch = null
	const formatInstrumentFeedback = (entries, loading=true) => {
		const descriptions = entries.map(({person, title}) => loading ?
			`${person.name} is loading ${title}` :
			`${person.name} has loaded ${title}`
		)
		if (descriptions.length < 2)
		{
			return `${descriptions[0] ?? "No instruments are loading"}.`
		}
		return `${descriptions.slice(0, -1).join(", ")}, and ${descriptions.at(-1)}.`
	}
	const loadInstrumentPreset = async (method, callback, skipLoading = true) => {
		if (skipLoading && instrumentFeedbackBatch)
		{
			setFeedback(formatInstrumentFeedback(instrumentFeedbackBatch.entries), 0, 'instrument')
			return instrumentFeedbackBatch.promise
		}

		const batch = { people:new Set(), entries:[], promise:null }
		instrumentFeedbackBatch = batch
		const loads = personManager.people.map(person => {
			// if the previous instrument hasn't finished loading,
			// we don't want to flood everything so we wait for it
			// to finish loading before allowing any new ones
			if (skipLoading && person.activeInstrument && person.activeInstrument.isLoading)
			{
				batch.entries.push({ person, title:person.loadingInstrumentTitle ?? person.instrumentTitle })
				return Promise.resolve(person.activeInstrument.name)
			}

			batch.people.add(person)
			const load = person[method](callback)
			batch.entries.push({ person, title:person.loadingInstrumentTitle ?? person.instrumentTitle })
			return load
		})

		setFeedback(formatInstrumentFeedback(batch.entries), 0, 'instrument')
		if (batch.people.size === 0)
		{
			instrumentFeedbackBatch = null
			return Promise.all(loads)
		}

		batch.promise = Promise.all(loads).then(instruments => {
			if (instrumentFeedbackBatch === batch)
			{
				setFeedback(formatInstrumentFeedback(batch.entries, false), 0, 'instrument')
			}
			return instruments
		}).finally(() => {
			if (instrumentFeedbackBatch === batch)
			{
				instrumentFeedbackBatch = null
			}
		})
		return batch.promise
	}

	/**
	 * Be *sure* to make these the identical same as the names in the instrument Interface
	 */
	const loadRandomInstrument = async (callback, skipLoading = true) => await loadInstrumentPreset('loadRandomPreset', callback, skipLoading )
	const previousInstrument = async (callback, skipLoading = true) => await loadInstrumentPreset('loadPreviousPreset', callback, skipLoading )
	const nextInstrument = async (callback, skipLoading = true) => await loadInstrumentPreset('loadNextPreset', callback, skipLoading )
	const reloadInstrument = async (callback, skipLoading = true) => await loadInstrumentPreset('reloadPreset', callback, skipLoading )


	// PEOPLE ==========================================================================================

	/**
	 * Instantiate a Person Class and connect it up accordingly
	 * @param {Number} index Player's index
	 * @param {String} eyeColour Player's eye colour
	 * @returns {Person} Person fully wired
	 */
	const createPerson = (index, eyeColour) => {
			
		const person = personManager.getPerson(index)
		person.getBarDuration = () => clock?.timePerBar
		person.getSavedProfiles = () => playerProfiles.list()
		person.canSwapPlayerSlot = () => personManager.people.length > 1
		person.loadFaceModel = loadFaceModel
		person.onProfileAction = profileActions.handle
		person.trackingInfo = () => profileActions.info(person)
		// each player has their own hue and octave range
		const defaultOptions = DEFAULT_PEOPLE_OPTIONS[person.personIndex] ?? DEFAULT_PEOPLE_OPTIONS[0]
		const queryPersonOptions = Person.getQueryOptions(
			stateMachine.asObject,
			Person.getQueryPrefixes(person)
		)

		const syncPersonQueryState = () => {
			// replace every key this person owns, including legacy prefixes
			// and aliases from older links, with the compact record and
			// the options that differ from this person's defaults
			const prefixes = Person.getQueryPrefixes(person).flatMap(prefix => [`${prefix}-`, `${prefix}.`])
			const exportedQueryOptions = person.exportJSONData()
			stateMachine.replaceGroup(
				key => prefixes.some(prefix => key.startsWith(prefix)),
				{ [person.storageKey]:person.exportData(), ...exportedQueryOptions }
			)
		}

		// state can contain more data than simple the options!
		// so let us loop through the stateMachine and extract any person data...
		// &p1=1
		const personData = {}
		let importedData
		const savedOptions = store.has(person.storageKey) ? store.getItem(person.storageKey) : {}
		person.setDisplayName(store.getItem('playerNames')?.[person.storageKey])
		const personMeta = stateMachine.get( person.storageKey )
		if (personMeta)
		{
			importedData = Person.parseDataExport( personMeta )
			Object.assign( personData, person.importData( importedData ) )
			// const personData = person.importJSONData( importedData )
		}else{
			console.info("No Saved Setttings for User "+ person.storageKey)
		}
		
		const personOptions = Object.assign({},
			defaultOptions,
			// festive colours and particles, under anything the player saved
			getCelebrationPersonOptions(stateMachine.get('celebration'), person.personIndex),
			{
				dots:eyeColour, 
				leftEyeIris:eyeColour, 
				rightEyeIris:eyeColour,
				// FIXME: should probably use a set hue for consistency...
				// hue:Math.random() * 360,
				debug:stateMachine.get('debug'),
				// FIXME: why is this per person? should always set per screen
				photoSensitive:stateMachine.get('photoSensitive'),

				tonic:stateMachine.get("key") ?? 0,
				keyScale:stateMachine.get("keyScale"),
				harmonyMode:stateMachine.get("harmonyMode"),
				instrumentPack:stateMachine.get('instrumentPack'),
				midiPercussion:stateMachine.get('midi') && stateMachine.get('midiPercussion'),
				performanceDrums:stateMachine.get('performanceDrums') !== false,
				mouthRepeatRate:stateMachine.get('mouthRepeatRate') === true,
				showPoints:stateMachine.get('showPoints') === true,
				headNoteRangeDegrees:normaliseHeadNoteRangeDegrees(stateMachine.get('headNoteRangeDegrees')),
				lipRange:stateMachine.get('lipRange'),
				mouthDynamics:stateMachine.get('mouthDynamics'),
				headVerticalRangeDegrees:normaliseHeadVerticalRangeDegrees(stateMachine.get('headVerticalRangeDegrees')),
				headVerticalOffsetDegrees:normaliseHeadVerticalOffsetDegrees(stateMachine.get('headVerticalOffsetDegrees')),

				stereoPan:stateMachine.get('stereo'),

				// alternate between mesh and blobs depending on mouth
				// NB. The two above will override this behaviour
				// meshOnSing:false,
				// force draw face mesh
				// drawMesh:false,
				// force draw face blob nodes
				drawMask:stateMachine.get('masks'),
				// drawNodes:ui.masks,
				drawEyes:stateMachine.get('eyes'),
				drawEyebrows:stateMachine.get('eyebrows'),
				drawMouth:stateMachine.get('lips'),
				lipStyle:stateMachine.get('lipStyle') === 'disabled' && stateMachine.get('lips') ? 'music' : stateMachine.get('lipStyle'),

				recordData:stateMachine.get('recordData')				
			},
			
			// overwrite these with any user set
			savedOptions,
			personData,
			queryPersonOptions,
			{ lipRange:stateMachine.get('lipRange'), mouthDynamics:stateMachine.get('mouthDynamics'), mouthCutOff:normaliseMouthGate(stateMachine.get('mouthGate')) / 100, mouthSilence:normaliseMouthGate(stateMachine.get('mouthGate')) / 200 }
		)
		
		// The mixer owns voice trim; older per-player settings must not reset it.
		person.setOptions({...personOptions,trim:personManager.trimLevel})
		console.info("Person", person.storageKey, { personMeta, importedData, personData} )		
	
		// Events dispatched by Person :
		const markInstrumentProgress = (progress,instrumentName) =>{ 
			const percent = Math.ceil(progress*100)
			//setFeedback( `${instrumentName} ${Math.ceil(progress*100)} Loading` )
			if (percent < 99){
				setToast( `${instrumentName} ${percent}% Loading...` )
			}else{
				setToast( `${person.instrumentTitle} Loaded!` )
			}
		}

		// the instrument has changed / loaded so show some feedback
		// person.addEventListener( EVENT_EMOTION_CHANGED,  (event) => {
			
		// })

		person.addEventListener(EVENT_EMOTION_CHANGED, event => {
			const {emoticon, person} = event.data.detail
			const completion = directionsSession?.respond(emoticon, person)
			if (completion) person.applyDirectionCompletion?.(completion)
			if (directionsSession && stateMachine.get('text')) directionsFeedback.render(directionsSession.getSnapshot())
		})

		person.addEventListener( EVENT_PERSON_BORN,  (event) => {
			const {detail} = event.data
			// console.info("Person has been born!", detail)
			// dispatchEvent(event)
			dispatchEvent(event.type, detail)
		})

		person.addEventListener( EVENT_PERSON_DEAD,  (event) => {
			const {detail} = event.data
			const deadPerson = detail?.person
			if (!movement?.ownsGate(deadPerson)) stopUnavailablePersonNotes(deadPerson)
			// console.info("Person has died!", detail)
			// dispatchEvent(event)
			dispatchEvent(event.type, detail)
		})

		// A person's instrument has loaded into memory, so we
		// update the state options to show the user also
		person.addEventListener( EVENT_INSTRUMENT_LOADING, (event) => {
			const {detail} = event.data
			const { progress, instrumentName, instrumentPack, presetTitle } = detail
			markInstrumentProgress( progress, presetTitle ?? instrumentName )

			// console.info("Person preset ["+instrumentName+"] loading!", Math.floor(progress*100))
			dispatchEvent(event.type, detail)
		})


		person.addEventListener( EVENT_INSTRUMENT_CHANGED,  (event) => {
			const {detail} = event.data
			const { presetIndex, presetName, presetTitle, instrumentPack } = detail
			//console.log("External event for ",{ person, detail , cache})
			if (!instrumentFeedbackBatch?.people.has(person))
			{
				setFeedback( `${person.instrumentTitle} Ready!`.toUpperCase(), 0, 'instrument' )
			}
			// dispatchEvent(event)
			syncPersonQueryState()
			
			dispatchEvent(event.type, detail)
		})

		person.addEventListener(EVENT_PERSON_OPTIONS_CHANGED, event => {
			if (Object.prototype.hasOwnProperty.call(event.data.detail, 'displayName'))
			{
				store.setItem('playerNames', { [person.storageKey]:person.displayName })
				return
			}
			syncPersonQueryState()
		})

		const specifiedPreset = [queryPersonOptions.defaultPreset, personData.defaultPreset, savedOptions?.defaultPreset]
			.find(value => (Number.isInteger(value) && value >= 0 && value < 128) || (typeof value === 'string' && value.trim() !== ''))
		let preset
		if (specifiedPreset !== undefined)
		{
			preset = specifiedPreset

		}else if (midiPerformance){

			// override with MIDI performance if available
			preset = midiPerformance.instruments[0]
			// TODO: Test this is a valid GM instrument!
		}else{
			// We assign certain random instruments from groups to each user
			// we want this to happen in the background
			// see if there is a stored name for the instrument...
			preset = preselectedPresets.get(person.personIndex) ?? getRandomPresetForPerson(person.personIndex)
		}
					
		console.info("Person "+index+" preference", { personMeta}, {person, index} )

		// console.info("Person created", {preset}, {person})

		// const preset = midiPerformance ? 
		// 	midiPerformance.instruments[0] : 
		// 		locationPreset ?? 
		// 		options.instrument ?? 
		// 		getRandomInstrument()

		// const preset = getFolderNameForInstrument( presetName )
		//console.error("Person created", {instrument}, {person})
	
		// console.error(">>> PERSON Creating Person "+person.playerNumber+" setupAudio", {person, preset})
		
		// we need to wait for the instrument to be loaded before we can start
		// await person.setupAudio(audioContext, offlineAudioContext, audioChain)
		person.ready = person.setupAudio(audioContext, audioChain, instrumentManager.clone(), offlineAudioContext, preset, stateMachine.get("players")).then(async( playerIndex )=>{
			// FIXME: now append this person's options to the URL
			// const personExportData = person.exportData()
			
			// check for imported stata
			personManager.configurePerson(person, personOptions, importedData )

			if (personOptions.debug)
			{
				console.info("Created Person", {midiPerformance, person, preset, options:personOptions})
				console.info(personOptions)
			}
			return person
		}).catch(error => {
			console.error(`Failed to initialise ${person.name}'s instrument`, error)
			setFeedback(`${person.name} instrument failed to load`, 0, 'instrument')
			throw error
		})

		// now watch for any future operating mode changes
		person.addEventListener( EVENT_USER_MODE_CHANGED, event => {
			const {detail} = event.data
			const mode = detail.mode
			const exportData = person.exportData()
			syncPersonQueryState()
			console.info("Person", person, exportData )
			if (!detail.automatic)
			{
				setFeedback( `${person.userModeDesicription}`.toUpperCase(), 0, 'userMode' )
			}
		})
		
		//console.error(name, {instrument, person, savedOptions})
		
		// if (midi && midi.outputs && midi.outputs.length > 0) 
		// {
		// 	person.setMIDI( midi.outputs[0] )
		// }
		return person
	}



	// MIDI --------------------------------------------------------

	/**
	 * name: "midi_banjos.mid"
	 * size: 19444
	 * type: "audio/mid"
	 * @param {File} file - object with above meta
	 */
	const userUploadMediaFile = async (file) => {
		if (file)
		{
			// Load a MIDI file
			switch (file.type)
			{
				case "application/json":
					console.warn("Instrument Pack loading is not supported at this time")
					break

				// case "application/json":
				// 	console.warn("Instrument Pack loading is not supported at this time")
				// 	break

				case "audio/midi":
				case "audio/mid":
					const midiFile = await loadMIDIFileThroughClient( file )
					midiPerformance = midiFile
					onMIDIPerformanceAvailable(midiFile)
					return midiFile

				default:
					if (isSupportedMediaFile(file))
					{
						destroyCamera(video)
						const loaded = await setupVideoStream(video, file)
						setToast(`Using uploaded ${loaded.kind}: ${loaded.name}`, 0, 'camera')
						setFeedback(`Using uploaded ${loaded.kind} in place of camera`, 0, 'camera')
						return loaded
					}
					console.warn("Dropped file", {file} , "Ignoring as not sure how to interpret it")
			}
			return null
		}
	}

	/**
	 * Connect one person to a MIDI port
	 * NB. start on click as things require gesture for permission
	 * @param {Number} personIndex - person index (player1 is 0)
	 * @param {Array} midiDevices - 
	 * @param {Number} midiChannel - zero means all!
	 * @returns {Number} Port
	 */
	const connectMIDIForPerson = (personIndex=0, midiDevices=[], midiChannel=0) => {
		const person = personManager.getPerson(personIndex)
		// try and determine which port the user is expecting
		//const p = midiChannel === "all" ? 0 : midiChannel
		// select instrument
		const port = midiDevices[ personIndex < midiDevices.length ? personIndex : 0 ]
		if (port)
		{
			person.setMIDI(port, midiChannel)	
			//console.info(midiChannel, person.hasMIDI ? `Replacing` : `Enabling` , `MIDI #${midiChannel} for ${person.name}` ,{ui, port, midiDevices, personIndex, midiChannel}, midi.outputs[midiChannel])
		}else{
			console.error("No matching MIDI Instrument", midiChannel, person.hasMIDI ? `Enabling` : `Disabling` , `MIDI #${midiChannel} for ${person.name}` ,{stateMachine, port, portIndex: midiChannel} )
		}
		return port
	}

	// AUDIO -----------------------------------------------------------------


	/**
	 * Play Audio for a Person using their current face status
	 * 
	 * @param {Person} person 
	 * @returns {Object} of metadata
	 */
	const playPersonAudio = ( person, repeatTick, scheduledTime, arpeggioStepDue = false ) => {
		if (musicFactory?.enabled || movement?.ownsGate(person)) return
		
		// Quantised calls carry a clock pulse; free play runs repeats from the last hit
		const isQuantisedCall = Number.isInteger(repeatTick)
		const quantiseActive = Boolean(stateMachine.get("quantise"))
		const flushStrumQueue = isQuantisedCall && person.isStrumInputMode && Boolean(person.options?.strumQuantise)

		// yaw, pitch, lipPercentage, eyeDirection etc
		const modelData = person.sing({ quantiseActive, flushStrumQueue })
		person.markPlayPersonAudioInactive?.()
		const isFreshAttack = person.state === STATE_INSTRUMENT_ATTACK
		const isArpMode = !person.isStrumInputMode && isArpeggioPlayMode(person.playMode)
		const repeatNow = performance.now()
		if (isFreshAttack)
		{
			if (isQuantisedCall) person.lastNoteRepeatedTick = repeatTick
			person.lastNoteRepeatedAt = repeatNow
		}
		let unquantisedArpInterval = 0
		let shouldRepeatNote = false
		if (!isFreshAttack && !person.isStrumInputMode)
		{
			if (isQuantisedCall)
			{
				shouldRepeatNote = isArpMode ?
					arpeggioStepDue :
					isPersonNoteRepeatDue(person, repeatTick, clock?.totalDivisions, clock?.timeBetween)
			}else if (isArpMode){
				const arpeggioRateOptions = getArpeggioTimingOptionsForRate(getGlobalArpeggioRate(), person.playMode)
				const arpeggioTiming = person.activeInstrument?.getArpeggioTiming?.(clock?.BPM, {
					totalDivisions:clock?.totalDivisions,
					tickDurationMs:clock?.timeBetween,
					...arpeggioRateOptions
				}) ?? getArpeggioTiming(clock?.BPM, arpeggioRateOptions)
				person.activeInstrument?.setArpeggioGate?.(arpeggioTiming.gateMs)
				unquantisedArpInterval = arpeggioTiming.intervalMs
				shouldRepeatNote = person.singing && person.noteVelocity > 0 && unquantisedArpInterval > 0 &&
					(!Number.isFinite(person.lastNoteRepeatedAt) || repeatNow - person.lastNoteRepeatedAt >= unquantisedArpInterval)
			}else{
				shouldRepeatNote = isPersonNoteRepeatDueAt(person, repeatNow, clock?.totalDivisions, clock?.timeBetween)
			}
		}
		if (person.options?.muted)
		{
			stopPersonAudio(person)
			return modelData
		}
		
		// no instruments set in Person - exit now - nothing to make sing
		if( !person.hasInstrument )
		{
			return modelData
		}
		
		// instrument exists but we can't access that part yet
		// NB. probably still loading...
		// if (!person.instrument[ noteName ])	
		if ( person.instrumentLoading )
		{
			//console.warn("SING Exit as no note with that name exists",{noteName,stuff, person:person.instrument})
			return modelData
		}
		person.markPlayPersonAudioActive?.()
	
		// If there is a MIDI file in memory, we can use the data to overwrite the
		// person data with the next part from the MIDI file data
		// we can have some fun here and inercept the output
		// and replace them with MIDI performance commands :P
		if ( midiPerformance && person.singing )
		{
			const command = midiPerformance.getNextNoteOnCommand()
			if (command)
			{
				person.setNoteDateFromCommand( command )
			}
		}

		person.trackNoteAchievement?.(person.noteNumber, person.state)


		// if (stateMachine.get("midiOnly") && person.singing)
			// const commands = midiPerformance.getNextCommands() || []
			// commands.forEach( command => {
				
			// 	switch(command.subtype)
			// 	{
			// 		case COMMAND_NOTE_ON:
			// 			// FIXME:
			// 			noteName = getMIDINoteNumberAsName(command.noteNumber)
			// 			noteNumber = command.noteNumber
			// 			noteVelocity = command.velocity * 0.01
			// 			person.setNoteDateFromCommand( command )

			// 			// playTrack( note, 0, audioContext )
			// 			// samplePlayer.noteOn()
			// 			console.log("Person:intercept", {commands, noteName, noteNumber, noteVelocity } )
			// 			break

			// 		default:
			// 		case COMMAND_NOTE_OFF:
			// 			// playTrack( note, 0, audioContext )
			// 			// samplePlayer.noteOff()
			// 			console.log("Person:intercept ignord", command.subtype, {commands, noteName, noteNumber, noteVelocity } )
			// 			break
			// 	}
			// })
		// }
			
		// console.log("Person:sing", { stuff,noteName,note}, person.instruments )

		// SONIFICATION
		let audioOutput
		const useAudioEngine = !stateMachine.get("midiOnly")
		// Make the Person SING!
		// Each instrument is isolated so one failing voice cannot silence the rest
		const instruments = person.instruments
		for (let i = 0, l = instruments.length; i < l; ++i)
		{
			const instrument = instruments[i]
			try {
				instrument.scheduleAt?.(scheduledTime)
				const instrumentOutput = instrument.type === "percussion" ?
					updtateDrumkitWithPerson( instrument, person, useAudioEngine ) :
					updateInstrumentWithPerson( instrument, person, useAudioEngine, shouldRepeatNote )
				if (instrument.type !== "midi")
				{
					audioOutput = instrumentOutput
				}
			} catch (error) {
				console.error("Instrument failed to play", instrument?.type, error)
			}
		}
		if (shouldRepeatNote)
		{
			if (isQuantisedCall)
			{
				// Grid hits record when they really happened, ready for a switch to free play
				person.lastNoteRepeatedTick = repeatTick
				person.lastNoteRepeatedAt = repeatNow
			}else if (isArpMode && unquantisedArpInterval > 0){
				const last = person.lastNoteRepeatedAt
				person.lastNoteRepeatedAt = Number.isFinite(last) && repeatNow - last < unquantisedArpInterval * 2 ?
					last + unquantisedArpInterval :
					repeatNow
			}else{
				markPersonNoteRepeatedAt(person, repeatNow, clock?.totalDivisions, clock?.timeBetween)
			}
		}
		if (person.singing && person.noteVelocity > 0 && (isFreshAttack || shouldRepeatNote) && !stateMachine.get('muted') && !isPhotosensitiveSafe()) {
			display?.emitNoteParticles?.(person, {
				at: performance.now() + (Number.isFinite(scheduledTime) ? (scheduledTime - audioContext.currentTime) * 1000 : 0),
				velocity: person.noteVelocity
			})
		}
		// Send person created data to midi
		if (audioOutput && audioOutput.length > 0)
		{
			/*
			audioOutput.forEach( (output, index) => {
			// console.log("Person:sing", { stuff,noteName,note, output
				visualiserManager && visualiserManager.noteOn( audioOutput[index] )
			})
			*/
		}else{
			// no notes to play
		}

		// dispatch midi to devices based on the above outputs
		if ( isMIDIEnabled() && stateMachine.get("midiControl") )
		{
			updateWebMIDIWithPerson(person, personManager.people, audioOutput, undefined, {
				mode:stateMachine.get('midiEyebrowMode'),
				cc:stateMachine.get('midiEyebrowCC')
			})
		}

		// update the stave with X amount of notes
		// stave.draw(stuff)
		// update the stave with X amount of notes
		if (stateMachine.get("showPiano"))
		{
			// Update visual elements
			switch(person.state)
			{
				case STATE_INSTRUMENT_SILENT:
					musicalKeyboard.noteOff( person.noteNumber, person.noteVelocity )
					break

				case STATE_INSTRUMENT_ATTACK:
					musicalKeyboard.noteOn( person.noteNumber, person.noteVelocity )
					break

				case STATE_INSTRUMENT_SUSTAIN:
					musicalKeyboard.noteOn( person.noteNumber, person.noteVelocity )
					break

				case STATE_INSTRUMENT_PITCH_BEND:
					break

				case STATE_INSTRUMENT_DECAY:
					break

				case STATE_INSTRUMENT_RELEASE:
					musicalKeyboard.noteOff( person.noteNumber, person.noteVelocity )
					break
			}	
		}
		

		//const personalSamplePlayer = person.samplePlayer

		// // FIXME: Don't play the audio directly in Person
		// // but instead extract it and pass it to the audioBus
		// // stuff.played is an array of notes
		// // update the stave with X amount of notes
		// // stave.draw(stuff)
		// // update the stave with X amount of notes
		// if (person.singing)
		// {
		// 	musicalKeyboard.noteOn( noteNumber, noteVelocity )
		// 	personalSamplePlayer && personalSamplePlayer.noteOnByName( noteName, noteVelocity )
		// 	//midiPlayer && midiPlayer.noteOn( noteNumber, noteVelocity )
		// 	// person.midiPlayer && person.midiPlayer.noteOn( noteNumber, noteVelocity )
		// 	console.log("Person wants to sing", {note, noteNumber, noteName, track, samplePlayer})
		// 	// stave.noteOn( person.lastNoteName, person.name )

		// 	//person.sendMIDI( "noteOn", noteNumber, noteVelocity )
		// }else{
		// 	// FIXME: We need to send a noteOff when the note
		// 	// changes too, rather than just letting it continue playing?
		// 	// or should we pitch bend to that key?


		// 	musicalKeyboard.noteOff( noteNumber, noteVelocity )
		// 	// FIXME: Gets sent even when not playing!
		// 	personalSamplePlayer && personalSamplePlayer.noteOff( noteNumber )
		// 	//midiPlayer && midiPlayer.noteOff( noteNumber )
		// 	//person.midiPlayer && person.midiPlayer.noteOff( noteNumber )
		// 	console.log("Person silenced", {note, noteNumber, noteName, track, samplePlayer})
		// 	// stave.noteOff( person.name )
		// 	//person.sendMIDI( "noteOff", noteNumber )
		// }
		
		// return modelData
	}
	
	/**
	 * if the user has left the area, then ensure that there
	 * is no lingering audio playing
	 * @param {Person} person 
	 */
	const stopPersonAudio = ( person ) => {
		stopUnavailablePersonNotes(person)
		if (!person)
		{
			return
		}
		person.markPlayPersonAudioInactive?.()
		const instruments = person.instruments
		for (let i = 0, l = instruments.length; i < l; ++i)
		{
			try {
				instruments[i].noteOff()
			} catch (error) {
				console.error("Instrument failed to stop", instruments[i]?.type, error)
			}
		}
	}

	const stopAllPersonAudio = () => {
		movement?.reset()
		backingMelody?.stop()
		musicFactory?.stop()
		const amountOfPeople = personManager.quantityOfPlayers
		for ( let i=0; i<amountOfPeople; ++i )
		{
			const person = personManager.getPerson(i)
			if (person)
			{
				stopPersonAudio(person)
			}
		}
	}

	/**
	 * Toggle Start / Stop of the Recording
	 * with optional defering where the record
	 * start and stop occur at the start of bars
	 * only rather than immediately when requested
	 * @param {Boolean} defer 
	 */
	const toggleRecording = (defer = true) => {
		if (recordRequested)
		{
			// console.log("recordRequested")
		}
		if (recordCancelRequested)
		{
			// console.log("recordCancelRequested")
		}

		if ( (defer && recordRequested) || isRecording())
		{
			recordRequested = false
			if (defer){
				setToast("Recording Ending...")
				recordCancelRequested = true
			}else{
				setToast("Recording Ended - now encoding")
				stopRecordingAudio()
			}
			
		}else if ( (defer && !recordRequested) || !isRecording() ){
			
			if (defer){
				setToast("Recording ARMED")
				recordRequested = true
			}else{
				
				startRecordingAudio()
			}
		}else{
			// console.log("record button ignored")
		}
	}

	/**
	 * allows us to record the video stream as audio
	 * @returns  
	 */
	const startRecordingAudio = () => {

		if (!isRecordingAvailable())
		{
			// not supported on this browser
			return
		}
		
		// empty waveform collector
		waveforms = []
		
		buttonRecordAudio.parentElement.classList.toggle("recording", true)
		
		setToast("Recording STARTED")

		startRecording().then( recorderInstance => {
			recorder = recorderInstance 
			buttonRecordAudio.classList.toggle("progress", true)
		}).catch(reportSessionRecordingError)
	}

	/**
	 * stop recording audio
	 */
	const stopRecordingAudio = () => {
		buttonRecordAudio.parentElement.classList.toggle("cancelling", true)
		
		stopRecording().then(recording=>{
			buttonRecordAudio.parentElement.classList.remove("recording","progress","cancelling")
	
			// get user's instrument names...tempo etc...
			const person = personManager.getPerson(0)
			const fileName = person.instrumentTitle || `Sample`
			const svg = createSVGWaveformFromData(waveforms)
			
			// first thing we do before encoding is add it to our output window
			// along with our photos and video recordings
			appendAudioElement(recording,fileName,extension=>{
				downloadBlob(recording,`${fileName}.${extension}`)
			},svg)

			// console.error("Recording END", {recording, ogg})
			// console.error("Recording END", {recording, mp3})
			// clear memory
			recorder = null
			setToast( `Recording saved` )
		}).catch(reportSessionRecordingError)
	}

	
	// DISPLAYs ===============================================================

	// Stored as JSON like voiceEngineSettings: an object would serialise as "[object Object]"
	const getLookingGlassSettings = () => {
		const stored = stateMachine.get('lookingGlassSettings')
		if (stored && typeof stored === 'object') return stored
		try { return JSON.parse(stored) ?? {} } catch { return {} }
	}
	const saveLookingGlassSettings = values => stateMachine.set('lookingGlassSettings', JSON.stringify({ ...getLookingGlassSettings(), ...values }))

	const notifyDisplayFallback = (requested, fallback) => {
		const message = getDisplayFallbackMessage(requested, fallback)
		setFeedback(message, 0, 'display')
		setToast(message, 0)
	}

	/**
	 * switch display to the specifed one and destroy any existing
	 * ensuring to wipe the canvas ad recrate a new one if required
	 * @param {String} displayType 
	 * @param {Function} predictionLoop 
	 * @param {Boolean} saveAndExclaim 
	 * @returns 
	 */
	const switchDisplay = async (displayType, predictionLoop, saveAndExclaim=true) => {

		// use the default options and overwrite
		const displayOptions = {
			...DEFAULT_OPTIONS_DISPLAY_COMPOSITE,
			autoStart:saveAndExclaim,
			geometrySubdivisions: stateMachine.get( "divisions" ) ?? 0,
			lookingGlassSettings: getLookingGlassSettings(),
			onLookingGlassSettingsChange: (values, { persist = true } = {}) => {
				// Dragging previews only; saving adds a history entry
				if (persist) saveLookingGlassSettings(values)
				if ('headParticleMode' in values) stateMachine.set('headParticleMode', values.headParticleMode)
				if ('headParticleGridSpacing' in values) stateMachine.set('headParticleGridSpacing', values.headParticleGridSpacing)
				lookingGlassPanel?.sync()
			},
			headParticleMode: stateMachine.get('headParticleMode') ?? 'surface',
			headParticleGridSpacing: stateMachine.get('headParticleGridSpacing') ?? .04,
			onHeadParticleModeChange: mode => {
				stateMachine.set('headParticleMode', mode)
				const selector = document.getElementById('select-looking-glass-particles')
				if (selector) selector.value = mode
				const spacing = document.getElementById('select-looking-glass-grid-spacing')
				if (spacing) spacing.closest('.control-settings-field').hidden = mode === 'surface'
			},
			displays: stateMachine.get('compositeDisplays') ?? undefined,
			layout: stateMachine.get('compositeLayout') ?? 'layers',
			onError: async error => {
				if (displayManager.type !== displayType) return
				console.error('Display failed; switching to Canvas 2D', error)
				display = await switchDisplay(DISPLAY_TYPES.DISPLAY_CANVAS_2D, predictionLoop)
				notifyDisplayFallback(displayType, display.type)
			}
		}
		const newDisplay = await displayManager.switchTo(displayType, predictionLoop, displayOptions)
		// Apply the denser Portrait preset once, including installations that saved
		// the previous level. Later manual changes to the selector remain available.
		if (newDisplay.nativeMirrorDisplay && (stateMachine.get('lookingGlassDensityVersion') ?? 0) < 1) {
			const subdivisions = Math.max(3, newDisplay.options.geometrySubdivisions ?? 0)
			newDisplay.setGeometrySubdivisions(subdivisions)
			saveLookingGlassSettings({ geometrySubdivisions: subdivisions })
			stateMachine.set('lookingGlassDensityVersion', 1)
		}
		const displaySelect = document.getElementById('select-display')
		if (displaySelect) displaySelect.value = newDisplay.type
		lookingGlassPanel?.sync(newDisplay)
		const sharedDensity = document.getElementById('select-subdivisions')
		if (sharedDensity) sharedDensity.closest('label').hidden = Boolean(newDisplay.nativeMirrorDisplay)
		const layers = document.getElementById('select-composite-displays')
		if (layers) layers.closest('label').hidden = displayType !== DISPLAY_TYPES.DISPLAY_COMPOSITE
		const layout = document.getElementById('select-composite-layout')
		if (layout) layout.closest('label').hidden = displayType !== DISPLAY_TYPES.DISPLAY_COMPOSITE
		main.classList.toggle("flag-transparent", Boolean(newDisplay.transparentCanvas))
		syncDisplayToMedia(inputElement)
		performanceProfiler.updateMetadata({
			displayType: newDisplay.type,
			canvasWidth: newDisplay.width,
			canvasHeight: newDisplay.height,
		})

		// save the display type for next time
		if (saveAndExclaim)
		{
			stateMachine.set( "display", displayType )
			setFeedback(`${DISPLAY_LABELS[newDisplay.type] ?? 'Display'} selected.`, 0, 'display' )
		}
		// console.info("Display Created", displayType, display) 
		return newDisplay
	}

	/**
	 * 
	 * @param {Number} width 
	 * @param {Number} height 
	 */
	const stageController = createDisplayStageController({
		mainElement: main,
		frameElement: appFrame,
		getDisplayManager: () => displayManager,
		getOverlayDisplay: () => overlayDisplay,
		getFlood: () => stateMachine.get('flood')
	})
	const { syncToMedia: syncDisplayToMedia } = stageController

	window.addEventListener('resize', () => {
		syncDisplayToMedia( inputElement )
	})

	/**
	 * Use the specified video or image file in place of a live camera stream
	 * @param {HTMLVideoElement} videoStream
	 * @param {File} file 
	 */	
	const setupVideoStream = async (videoStream, file) => {
		const wasLoading = isLoading
		isLoading = true
		try{
			const loaded = await loadUploadedMediaSource(videoStream, file)
			camera = loaded.stream ?? null
			resetFaceTrackingState()
			syncDisplayToMedia( videoStream )
			console.info("Uploaded media loaded in place of camera", {file, video: videoStream, loaded})
			return loaded
		} finally {
			isLoading = wasLoading
		}
	}

	/**
	 * Load a direct CORS-enabled HTTP(S) video URL in place of a live camera stream
	 * @param {HTMLVideoElement} videoStream
	 * @param {string} url
	 */
	const setupMediaUrlStream = async (videoStream, url) => {
		const wasLoading = isLoading
		isLoading = true
		try{
			const loaded = await loadMediaUrlSource(videoStream, url)
			camera = null
			resetFaceTrackingState()
			syncDisplayToMedia( videoStream )
			console.info("Video URL loaded in place of camera", {url, video: videoStream, loaded})
			return loaded
		} finally {
			isLoading = wasLoading
		}
	}

	/**
	 * Capture a browser tab or window in place of a live camera stream
	 * @param {HTMLVideoElement} videoStream
	 * @param {{ onEnded?: () => void }} [options]
	 */
	const setupDisplayStream = async (videoStream, options = {}) => {
		const wasLoading = isLoading
		isLoading = true
		try{
			const loaded = await loadDisplayMediaSource(videoStream, options)
			camera = loaded.stream ?? null
			resetFaceTrackingState()
			syncDisplayToMedia( videoStream )
			console.info("Display capture loaded in place of camera", {video: videoStream, loaded})
			return loaded
		} finally {
			isLoading = wasLoading
		}
	}

	/**
	 * Destroy the video stream
	 */
	const destroyVideoStream = (videoStream) => {
		
		if (!videoStream) {
			throw Error("No Video Element to target")
		}

		stopUploadedMediaSource(videoStream)

		// Stop all media tracks from the video stream
		if (videoStream.srcObject) {
			const tracks = videoStream.srcObject.getTracks()
			tracks.forEach(track => {
				track.stop()
			})
			videoStream.srcObject = null
		}

		// Clear src attribute if video element has a file source
		if (videoStream.src) {
			if (videoStream.src.startsWith('blob:')) {
				URL.revokeObjectURL(videoStream.src)
			}
			videoStream.removeAttribute('src')
			videoStream.src = ''
		}

		// Pause and reset the video element
		videoStream.pause()
		videoStream.currentTime = 0
		videoStream.controls = false
		videoStream.removeAttribute('controls')
	}

	/**
	 * Setup the Web Camera in relation to the video element, falling back to a
	 * non-fatal video/image upload dialog when no camera is found.
	 * @param {HTMLVideoElement} videoStream 
	 * @param {Function} onProgress 
	 * @returns {Promise<Object>} Status result
	 */
	const setupCamera = async( videoStream, onProgress ) => {

		//const deviceId = store.has('camera') ? store.getItem('camera').deviceId : undefined
		let investigation
		let quantityOfCameras = 0
		let uploadedMedia = null
		let usingUploadedMedia = false
		let uploadDialogController = null
		let triggerCameraRetry = null
		const waitAbortController = new AbortController()

		const openCameraUploadDialog = () => {
			if (uploadDialogController) return
			uploadDialogController = showCameraUploadDialog({
				onFileSelected: async file => {
					const loaded = await loadUploadedMediaSource(videoStream, file)
					uploadedMedia = loaded
					usingUploadedMedia = true
					cameraRuntime.usingDisplayCapture = false
					waitAbortController.abort(loaded)
				},
				onCaptureDisplay: async () => {
					const loaded = await loadDisplayMediaSource(videoStream, {
						onEnded: () => {
							if (uploadedMedia === loaded) {
								uploadedMedia = null
								usingUploadedMedia = false
								cameraRuntime.usingUploadedMedia = false
								cameraRuntime.usingDisplayCapture = false
								cameraRuntime.uploadedMediaName = ''
								setToast('Shared tab or window stopped', 0, 'camera')
								setFeedback('Shared tab or window stopped. Choose another source in Camera settings.', 0, 'camera')
								cameraPanel?.syncHardwareControls?.()
							}
						}
					})
					uploadedMedia = loaded
					usingUploadedMedia = true
					cameraRuntime.usingDisplayCapture = true
					waitAbortController.abort(loaded)
				},
				onRetryCamera: async () => {
					const videoCameraDevices = await fetchVideoCameras()
					if (videoCameraDevices.length > 0) {
						triggerCameraRetry?.()
						return true
					}
					return false
				},
				onClose: () => {
					uploadDialogController = null
				}
			})
		}

		videoStream.classList.toggle("reverse", false)
		
		// attempt to get a camera that is suitable for the app
		try{
			investigation = await waitForCamera(() => findBestCamera(store, videoStream, status => {
				// console.info("Camera status", status)
				onProgress && onProgress(status)
			}), waiting => {
				if (waiting) {
					const message = 'No camera found. Upload a video or image, or connect a camera to continue.'
					setLoadWaitingMessage(message, {
						label: 'Upload video or image',
						onClick: openCameraUploadDialog,
					})
					setFeedback(message, 0, 'camera')
					openCameraUploadDialog()
				} else {
					setLoadWaitingMessage('')
					uploadDialogController?.close('resolved')
					uploadDialogController = null
				}
			}, {
				signal: waitAbortController.signal,
				onRetryReady: retry => {
					triggerCameraRetry = retry
				}
			})
			quantityOfCameras = investigation.videoCameraDevices.length
		
		}catch(error){
			if (uploadedMedia) {
				quantityOfCameras = 0
			} else {
				console.error("Camera error", error)
				setToast("Camera could not be accessed on this device", 0, 'camera')

				return {
					success:false,
					error
				}
			}
		}
		
		if (!uploadedMedia && quantityOfCameras < 1)
		{
			console.error( "No Camera found" )
			setToast("No cameras located on this device", 0, 'camera')
			
			return {
				success:false,
				error:new DOMException('No cameras located on this device', 'NotFoundError')
			}
		}
		
		camera = uploadedMedia ? (uploadedMedia.stream ?? null) : investigation.camera
		
		// resize canvas to fit video with repect to orientation
		const resizeCanvasAndVideo = () => {
			syncDisplayToMedia( videoStream )
		}

		resizeCanvasAndVideo()

		observeOrientationChange((width, height)=>{
			console.info("Orientation changed", {width, height, camera, video: videoStream } )
			// FIXME: Also resize based on camera
			// resizeCanvasAndVideo()
		})

		isCameraLoading = false
		
		const onCameraSelected = async (selected) => {
			isCameraLoading = true
			let newCamera
			try{
				stopUploadedMediaSource(videoStream)
				newCamera = await loadCamera( videoStream, selected.value, selected.label )
			
				console.info("New camera selected", newCamera, {video: videoStream})
				// if successful store for next time
				if (newCamera)
				{
					camera = newCamera
					usingUploadedMedia = false
					uploadedMedia = null
					cameraRuntime.usingUploadedMedia = false
					cameraRuntime.usingDisplayCapture = false
					cameraRuntime.usingMediaUrl = false
					cameraRuntime.uploadedMediaName = ''
					resetFaceTrackingState()
					// resize canvvas to match video!
					// otherwise the aspect-ratio might not be the same
					resizeCanvasAndVideo()

					// save the name of the camera locally
					store.setItem('camera', {deviceId:selected.value})
					//console.log( selected.value , "Camera selected",selected, camera)
					setToast( `Camera ${selected.label} changed`, 0 )
					cameraPanel?.syncDevices?.(cameraRuntime.devices, selected.value)
				}else{
					// no camera?
					console.warn( selected.value , "Camera selected but could not load",selected, camera)
					throw Error( `Camera ${selected.label} changed` )
				}

			}catch(error){
				console.error("Camera:Error > ",{selected,error})
				if (isMissingCamera(error)) {
					setToast(`Camera ${selected.label} was not found — upload a video or image instead`, 0, 'camera')
					showCameraUploadDialog({
						onFileSelected: async file => {
							const loaded = await loadUploadedMediaSource(videoStream, file)
							camera = loaded.stream ?? null
							usingUploadedMedia = true
							uploadedMedia = loaded
							cameraRuntime.usingDisplayCapture = false
							resizeCanvasAndVideo()
							setToast(`Using uploaded ${loaded.kind}: ${loaded.name}`, 0, 'camera')
							setFeedback(`Using uploaded ${loaded.kind} in place of camera`, 0, 'camera')
							updateCameraSelector(cameraRuntime.devices)
						},
						onCaptureDisplay: async () => {
							const loaded = await cameraRuntime.useDisplayMedia()
							return loaded
						},
						onRetryCamera: async () => {
							const videoCameraDevices = await fetchVideoCameras()
							updateCameraSelector(videoCameraDevices)
							return videoCameraDevices.length > 0
						}
					})
				} else {
					setToast( `Camera ${selected.label} could not be accessed`, 0 )
					showError( `Camera ${selected.label} could not be accessed`, "the requested camera appears to either be already in use by other software, or it cannot be directly accessed. Try closing other programs and swapping the USB port if possible.", true, "", { cameraHelp:true })
				}
			}
			 
			isCameraLoading = false
		}

		const getActiveCameraDeviceId = () =>
			videoStream.srcObject?.getVideoTracks?.()?.[0]?.getSettings?.()?.deviceId ?? ''

		// show / hide camera button
		const updateCameraSelector = videoCameraDevices => {
			cameraRuntime.devices = videoCameraDevices
			cameraRuntime.usingUploadedMedia = usingUploadedMedia
			cameraRuntime.usingDisplayCapture = uploadedMedia?.kind === 'display'
			cameraRuntime.usingMediaUrl = uploadedMedia?.kind === 'url'
			cameraRuntime.uploadedMediaName = uploadedMedia?.name ?? ''
			const activeDeviceId = usingUploadedMedia ? '' : getActiveCameraDeviceId()
			if (videoCameraDevices.length > 0) {
				setupCameraForm(videoCameraDevices, onCameraSelected, activeDeviceId)
			}
			cameraPanel?.syncDevices?.(videoCameraDevices, activeDeviceId)
			main.classList.toggle( "multiple-cameras", usingUploadedMedia ? videoCameraDevices.length > 0 : videoCameraDevices.length > 1 )
		}

		cameraRuntime.selectCamera = (deviceId, label) => onCameraSelected({ value: deviceId, label })
		cameraRuntime.refreshDevices = async () => {
			const videoCameraDevices = await fetchVideoCameras()
			updateCameraSelector(videoCameraDevices)
			return videoCameraDevices
		}
		cameraRuntime.useMediaFile = async file => {
			destroyCamera(videoStream)
			const loaded = await setupVideoStream(videoStream, file)
			usingUploadedMedia = true
			uploadedMedia = loaded
			cameraRuntime.usingUploadedMedia = true
			cameraRuntime.usingDisplayCapture = false
			cameraRuntime.usingMediaUrl = false
			cameraRuntime.uploadedMediaName = loaded?.name ?? file?.name ?? ''
			setToast(`Using uploaded ${loaded.kind}: ${loaded.name}`, 0, 'camera')
			setFeedback(`Using uploaded ${loaded.kind} in place of camera`, 0, 'camera')
			updateCameraSelector(cameraRuntime.devices)
			return loaded
		}
		cameraRuntime.useMediaUrl = async url => {
			destroyCamera(videoStream)
			const loaded = await setupMediaUrlStream(videoStream, url)
			usingUploadedMedia = true
			uploadedMedia = loaded
			cameraRuntime.usingUploadedMedia = true
			cameraRuntime.usingDisplayCapture = false
			cameraRuntime.usingMediaUrl = true
			cameraRuntime.uploadedMediaName = loaded?.name ?? url
			setToast(`Using video URL: ${loaded.name}`, 0, 'camera')
			setFeedback('Using video URL in place of camera', 0, 'camera')
			updateCameraSelector(cameraRuntime.devices)
			return loaded
		}
		cameraRuntime.useDisplayMedia = async () => {
			let captured
			const loaded = await setupDisplayStream(videoStream, {
				onEnded: () => {
					if (uploadedMedia !== captured) return
					usingUploadedMedia = false
					uploadedMedia = null
					camera = null
					cameraRuntime.usingUploadedMedia = false
					cameraRuntime.usingDisplayCapture = false
					cameraRuntime.usingMediaUrl = false
					cameraRuntime.uploadedMediaName = ''
					setToast('Shared tab or window stopped', 0, 'camera')
					setFeedback('Shared tab or window stopped. Choose a camera or another source.', 0, 'camera')
					updateCameraSelector(cameraRuntime.devices)
				}
			})
			captured = loaded
			usingUploadedMedia = true
			uploadedMedia = loaded
			cameraRuntime.usingUploadedMedia = true
			cameraRuntime.usingDisplayCapture = true
			cameraRuntime.uploadedMediaName = loaded?.name ?? 'Shared tab or window'
			setToast(`Using shared view: ${loaded.name}`, 0, 'camera')
			setFeedback('Using shared tab or window in place of camera', 0, 'camera')
			updateCameraSelector(cameraRuntime.devices)
			return loaded
		}
		cameraRuntime.useLiveCamera = async () => {
			const videoCameraDevices = await fetchVideoCameras()
			const target = videoCameraDevices[0]
			if (!target) throw new Error('No live camera available.')
			await onCameraSelected({ value: target.deviceId, label: target.label || 'Camera' })
			updateCameraSelector(videoCameraDevices)
		}

		// Populate selectors even with a single camera so the Camera panel always shows the active device
		if ( quantityOfCameras > 0)
		{
			updateCameraSelector( investigation.videoCameraDevices )
		}

		// now ensure that we update the list when devices are added
		if (navigator.mediaDevices)
		{
			navigator.mediaDevices.ondevicechange = async (event) => {
				
				// FIXME: Sometimes software triggers updates here where no devices
				// have been addeed or removed so we should compare first
				const videoCameraDevices = await fetchVideoCameras()
				updateCameraSelector( videoCameraDevices )
				
				console.info("New Camera Detected", {videoCameraDevices, event })
				if (videoCameraDevices.length > 0) {
					setFeedback( `New cameras detected!`, 0, 'camera' )
				}
			}
		}
		
		const cameraFeedbackMessage = uploadedMedia ?
										`Using uploaded ${uploadedMedia.kind}: ${uploadedMedia.name}` :
										investigation.saved ? 
											"Found saved camera" : 
											quantityOfCameras > 1 ? 
												"Located a Camera but you can change it in Settings > Camera" : 
												"Located front facing camera"		
		return {
			success:true,
			message:cameraFeedbackMessage
		}
	}

	/**
	 * Destroy any camera connections
	 * @returns 
	 */
	const destroyCamera = ( videoStream ) => {
		destroyVideoStream( videoStream )
		camera = null
	}


	// --------------------------------------------------------------

	/**
	 * Associate file types with actions here
	 */
	const handlePWADataTypes = () => {
		// PWA file types! Check manifest and 
		// https://web.dev/file-handling/
		if (capabilities.fileHandlerAvailable) 
		{
			// The File Handling API is supported.
			launchQueue.setConsumer((launchParams) => {
				// Nothing to do when the queue is empty.
				if (!launchParams.files.length) {
					return
				}
				// load associated files
				for (const fileHandle of launchParams.files) {
					// Handle the file.
				}
			})
		}
	}

	const establishMIDI = async ( timeOut=5000 ) => new Promise( (resolve,reject) => {
		const MIDI_OPTIONS =  {sysex:false, software:true }
		const timeoutMessage = "MIDI connection timed out<br>Please check your MIDI device and try reconnecting"
		let didSettle = false
		let timeoutId

		const resolveOnce = value => {
			if (didSettle)
			{
				return
			}
			didSettle = true
			clearTimeout(timeoutId)
			resolve(value)
		}

		const rejectOnce = error => {
			if (didSettle)
			{
				return
			}
			didSettle = true
			clearTimeout(timeoutId)
			reject(error)
		}

		// This occassionaly breaks for no reason that can be tracked
		// so we run it inside a await with a timeout
		try{
			// FIXME: use the midi manager
			console.info("WebMidi.enabling...",MIDI_OPTIONS)

			// webMidi = await WebMidi.enable(MIDI_OPTIONS)
			WebMidi.enable(MIDI_OPTIONS).then( lib => {
				webMidi = lib
				resolveOnce(true)
			}).catch( error => {
				console.error("WebMidi is available but a connection cannot be established", error)
				rejectOnce(error)
			})

			// for reasons undiagnosed, midi doesn't always load here
			// so we add a timeout
			timeoutId = setTimeout( _ => {
				console.warn("WebMidi enable timed out", {timeOut})
				setFeedback(timeoutMessage, 0, 'midi')
				resolveOnce(false)
			}, timeOut )
			
			console.info("WebMidi.enabled", MIDI_OPTIONS )
			
		}catch(error){

			console.error("WebMidi is available but a connection cannot be established", error)
			rejectOnce(error)
		}
	})

	// TIMING LOOPS -----------------------------------------------------------------

	// Ensure that the video element is always being fed data
	// return if camera is still connecting...
	// otherwise tensorflow will try and calculate blankness
	let cameraReady = () => true
	// Video frame callbacks can be paused alongside requestAnimationFrame.
	let lastSubmittedTime = -1
	let lastFaceSeenAt = performance.now()
	const trackingGate = createTrackingGate()
	const cameraRate = createCameraRate()
	const hasNewVideoTime = () => inputElement.currentTime !== lastSubmittedTime
	const shouldLoopBeAllowed = controlsOnly => {
		if (!fetchPredictionFromEngine || isCameraLoading || isLoading) return false
		const now = performance.now()
		const interval = controlsOnly ? 0 : Math.max(movement?.enabled ? 33 : 0,
			getTrackingInterval({ qualityLevel, players:peoplePredictions.length, idleMs:now - lastFaceSeenAt }))
		if (!controlsOnly) fetchPredictionFromEngine.setTrackingInterval?.(interval)
		// The worker is already reading the camera, so only wait for its next result
		if (fetchPredictionFromEngine.streaming) return true
		if (!trackingGate(now, interval, controlsOnly ? hasNewVideoTime : cameraReady)) return false
		lastSubmittedTime = inputElement.currentTime
		return true
	}
	const getParticleTarget = () => display?.getParticleContext?.() ?? display?.canvas2DContext ?? null

	/**
	 * Loop 1 - triggered by a prediction becoming available
	 * Pass in the prediction from the Machine Learning
	 * Model and use it to update the app accordingly
	 * @param {Object} predictions 
	 * @returns 
	 */
	// Reused every frame to avoid allocating a new Set per prediction
	const assignedPersonIndexes = new Set()
	const visualMesh = createVisualMesh()
	const frameBudget = createFrameBudget()
	let qualityLevel = 0
	const prepareDisplayFrame = (discoMode, showOverlayCanvas) => {
		// console.error("where does this loop start?")
		// NB. always update the counter
		counter++

		// If there is a attract mode supervisor
		// we update it every tick so that it can 
		// control this class automatically
		if (useAutomator && automator)
		{
			automator.tock(clock.timeElapsed, clock )
		}
	
		const visualiserMode = stateMachine.get("spectrogram") ? getVisualiserMode(stateMachine.get("visualiser")) : null
		const mtvMode = getMTVMode(discoMode, stateMachine.get('mtvEffect'))
		const blendVideo = !!mtvMode
		overlayDisplay?.setSuspended(!showOverlayCanvas)
		overlayDisplay?.setSkipEmoticons(display?.drawsSceneEmoticon)

		// no display so nothing visual to update!
		// so we can have a black mirror mode
		if (display){
			if (showOverlayCanvas)
			{
				overlayDisplay?.clearDirty()
			}
				
			if (blendVideo) {
				// Canvas blending needs the video pixels in the same canvas, even when
				// the normal video presentation is a separate DOM layer.
				display.clearFaceFeatures?.()
				display.clear()
				display.drawElement(inputElement, 0, 0, true, display.width, display.height)
			} else if (discoMode && !isPhotosensitiveSafe())
			{	
				// FUNKY DISCO MODE...
				// Face Brush Painting follows the eyes, Light My Fire rises with the music
				const effect = stateMachine.get('mtvEffect')
				if (effect === LIGHT_MY_FIRE || effect === LET_IT_SNOW) fireLevel += (sampleAmplitude(analyser) - fireLevel) * 0.25
				display.postProcess(getCanvasMTVOffset(effect, { frame:counter, pan:cameraPan, level:fireLevel }))
		
				// this will change the filter
				// if (counter% 100 === 0)
				// {
				// 	display.nextFilter()
				// }
				
			}else{

				// do we clear the canvas?
				// if it is disco mode, we always want it to 
				// copy the previous frames otherwise it will
				// just look like it is janking
				// we also clear if sync is not set to true
				// as this means the video is playing behind
				// the canvas on the DOM
				display.clearFaceFeatures?.()
				if (display.transparentCanvas || stateMachine.get("clear") || !stateMachine.get("synch"))
				{
					// clear for invisible canvas but 
					// NB. this may cause visual disconnect
					display.clear()
				
				}else if (stateMachine.get("synch")){
					
					// paste video frame if the video is hidden
					display.drawElement( inputElement, 0, 0, true, display.width, display.height )
					// drawElement( canvasContext, inputElement )

				}else{
					// video is already showing
				}
			}	
			
			if (mtvMode && !isPhotosensitiveSafe()) {
				const vizStart = performance.now()
				const canvas = mtvMode.mood ?
					butterchurnVisualiser.render(audioContext, getMasterMixdown(), display.width, display.height, moodPresets.update(personManager.getPeople(), vizStart), MOOD_BLEND_SECONDS) :
					butterchurnVisualiser.render(audioContext, getMasterMixdown(), display.width, display.height, mtvMode.preset)
				if (canvas) display.drawElement(canvas, 0, 0, false, display.width, display.height, { blendMode:resolveMTVBlend(mtvMode, stateMachine.get('mtvBlend')), opacity:normaliseMTVStrength(stateMachine.get('mtvStrength')) })
				performanceProfiler.recordPhase('visualiser', performance.now() - vizStart)
			}
			if (visualiserMode)
			{
				const vizStart = performance.now()
				const audioFrame = sampleVisualiserAudio(analyser, visualiserMode, !!recorder)
				display.drawVisualiser(audioFrame.frequency, audioFrame.length, visualiserMode.id, audioFrame.time, visualiserNotes.update())
				if (recorder && waveforms.length < 3600) waveforms.push(audioFrame.frequency.slice())
				performanceProfiler.recordPhase('visualiser', performance.now() - vizStart)
			}
		}

		// On BEAT if beatjustplayed
		// TODO: convert this into a per user bar and use the last played note to 
		// change the colour of the indicator
		if (stateMachine.get("quantise"))
		{
			// Start on BAR
			// show quantise
			// fetch notes played from user?
			const barColour = personManager.getPerson(0).hsla
			//drawQuantise( canvasContext, beatJustPlayed, clock.bar, clock.totalBars, barColour)
			quanitiser.draw( hasBeatJustPlayed, clock.bar, clock.totalBars, barColour )
		}
	}

	const usePredictions = (predictions, controlsOnly) =>{

		const discoMode = stateMachine.get("disco")
		const showOverlayCanvas = !controlsOnly && stateMachine.get("showOverlay") !== false && !display?.suppressMainOverlay
		if (!controlsOnly) prepareDisplayFrame(discoMode, showOverlayCanvas)

		let haveFacesBeenDetected = false	
		const hasPredictions = predictions && predictions.length > 0
		
		// if (hasPredictions)
		// {
			const timeNow = clock.now

			// console.log(predictions.length, "predictions", predictions)
			// loop through all predictions...
			
			// for (let i=0, l=predictions.length; i < l; ++i)
			// for (let i=0, l=people.length; i < l; ++i)
			quantityOfActivePeople = 0

			// NB: The order of persons will be different
			// from the order of model predictions
			// so lets compare the two and tie each prediction 
			const activePeople = personManager.people
			const frameTime = performance.now()
			matchContext.now = frameTime
			matchFrameSize.width = inputElement?.videoWidth || inputElement?.naturalWidth || inputElement?.width || 0
			matchFrameSize.height = inputElement?.videoHeight || inputElement?.naturalHeight || inputElement?.height || 0
			inference?.update(inputElement, predictions, frameTime, matchFrameSize,
				activePeople.some(person => person?.isFormShowing))
			const personPredictionMatches = matchFaces(predictions, matchContext)
			profileActions.updateTracking(frameTime)
			if (!controlsOnly) qualityLevel = frameBudget(frameTime, audioGlitches?.underruns)
			if (overlayDisplay) overlayDisplay.qualityLevel = qualityLevel
			if (display) display.qualityLevel = qualityLevel
			const interpolate = qualityLevel === 0 && !isPhotosensitiveSafe()
			assignedPersonIndexes.clear()
			for (let i = 0, l = personPredictionMatches.length; i < l; ++i) assignedPersonIndexes.add(personPredictionMatches[i].personIndex)
			if (directionsSession) {
				const challengeSnapshot = directionsSession.update(personPredictionMatches.map(match => match.person), {
					paused:document.hidden || isRecording() || hasUserStayedAfterTimeout || !stateMachine.get('text') || hasOpenDialog() || (setFeedback() && !directionOwnsFeedback)
				})
				directionsFeedback.render(stateMachine.get('text') ? challengeSnapshot : null)
			}

			const personPhaseStart = performance.now()
			// to the person that was nearest in the last prediction
			for (let i=0, l=personPredictionMatches.length; i < l; ++i)
			{
				const { prediction, person, personIndex } = personPredictionMatches[i]
				if (!prediction)
				{
					// console.info("No Prediction for Person", i ) 
					continue
				}

				// const prediction = hasPredictions ? predictions[i] : person.data

				// create as many people as we need...
				// console.info("Binding Prediction to Person", personIndex, i, prediction, person, activePeople[personIndex] )

				// a person may have been removed dyring this operation
				if (!person)
				{
					continue
				}

				profileActions.syncPerson(person)

				// face available!
				if (prediction)
				{
					quantityOfActivePeople++
					//if (!act)
					//main.classList.toggle("active", true)
					// playAudio()

					// reset no faces found state
					if (noFacesFound)
					{
						noFacesFound = false
						main.classList.toggle( `${person.name}-active`, true)
						main.classList.toggle( `no-faces`, false)
					}

					isPersonLocatable = true
					haveFacesBeenDetected = true

					// first update the person - this allows us to sing at will
					if (person.data !== prediction) {
						person.update(prediction, timeNow)
						musicFactory?.observe(personIndex, prediction, timeNow, person)
					}
					person.visualData = null
						
					// add face overlay
					if (!controlsOnly && display && (discoMode || stateMachine.get("overlays")))
					{
						// FIXME:
						// TODO:
						// prediction, forceRefresh=false
						person.visualData = visualMesh(person, prediction, frameTime, interpolate)
						const colours = person.setColours( prediction, false, hasBeatJustPlayed)
					// TODO: Add highlighted and selected variants
						display.drawPerson( person, hasBeatJustPlayed, colours )
						display.drawFaceFeatures?.(person, colours, hasBeatJustPlayed)
	
						// emoji always draws, Subtitles only toggles the labels
						const textDisplay = showOverlayCanvas ? (overlayDisplay ?? display) : null
						textDisplay && person.drawText( prediction, textDisplay, true, stateMachine.get("text") )
					}
	
					// then whenever you fancy it,
					if (!stateMachine.get("muted") && !movement?.ownsGate(person))
					{
						const quantiseOn = Boolean(stateMachine.get("quantise"))
						if (!quantiseOn || (person.isStrumInputMode && !person.options?.strumQuantise))
						{
							// Free play, or unquantised Head Nod Strum: trigger in realtime
							if (person.alive)
							{
								playPersonAudio( person )
							}else{
								stopPersonAudio( person )
							}
						}else if (person.isStrumInputMode && person.options?.strumQuantise && person.alive){
							// Quantised Head Nod Strum still tracks head travel per frame
							// so crossed strings queue cleanly for the next clock subdivision
							person.sing({ quantiseActive:true })
						}
						
						// add some visual effects to the post processor			
						if (!quantiseOn && stateMachine.get("disco") && personIndex===0)
						{
							// use person 1's eyes to control other stuff too?
							// in this case the direction of the pan in disco mode
							cameraPan.x = prediction.eyeDirection ?? 0
							cameraPan.y = prediction.pitch ?? 1
						}
					}
						
					// you want a tight curve
					//setFrequency( 1/4 * 261.63 + 261.63 * lipPercentage)
					// tickerTape += `<br>PITCH:${Math.ceil(100*prediction.pitch)} ROLL:${Math.ceil(100*prediction.roll)} YAW:${180*prediction.yaw} MOUTH:${Math.ceil(100*prediction.mouthRange/DEFAULT_OPTIONS.LIPS_RANGE)}%`
					// console.info(i, "Person "+person.name, person, prediction )
				
				}
				
			}

			activePeople.forEach( (person, index) => {
				if (!person || assignedPersonIndexes.has(index))
				{
					return
				}

				person.visualData = null
				const cachedPrediction = person.data
				if (!cachedPrediction?.box)
				{
					return
				}

				// Person exists but does not have any matching new prediction,
				// so let it fade out and stop once it has fully left.
				const wasAvailable = person.alive && person.deadForDuration === 0
				if ( person.setAsLost() )
				{
					if (!movement?.ownsGate(person)) stopPersonAudio( person )
					//console.info(index, "Person "+person.name+" dead", person.percentageDead * 100 + "%")
				}else{
					if (wasAvailable && !movement?.ownsGate(person))
					{
						stopUnavailablePersonNotes(person)
					}

					// Keep drawing the last face without counting it as fresh gesture input.
					person.update(null, timeNow)

					if (!controlsOnly && display && (discoMode || stateMachine.get("overlays")))
					{
						const colours = person.setColours(cachedPrediction, false, hasBeatJustPlayed)
						display.drawPerson( person, hasBeatJustPlayed, colours )
						display.drawFaceFeatures?.(person, colours, hasBeatJustPlayed)

						const textDisplay = showOverlayCanvas ? (overlayDisplay ?? display) : null
						textDisplay && person.drawText( cachedPrediction, textDisplay, true, stateMachine.get("text") )
					}
					//console.info(index, "KILLING for time" + person.name, person.deadForDuration * 0.001 )
				}
			})
			if (!controlsOnly) performanceProfiler.recordPhase('personUpdate', performance.now() - personPhaseStart)
		// }

		if (controlsOnly) return

		// No predictions to drive the engine...
		if (!noFacesFound && !hasPredictions)
		{
			// no face found! :(
			personManager.people.forEach( person => main.classList.toggle( `${person.name}-active`, false) )
			main.classList.toggle( `no-faces`, true)
			noFacesFound = true
			// stopAudio()
			// TODO : Switch to hand / body detection whilst faces not found?
			// TODO: Implement part switching behaviour
		}

				
		// }else{
		// 	// tickerTape += `No prediction`
		// 	// FIXME: no prediction so kill all players?
		

		// this simply forces refresh of the stave notes
		// stave.update( counter )

		// Update TEXT on screen...
		if (isRecording())
		{
			const recordedDuration = getRecordedDuration() * 0.001
			// format the time?
			const minutes = recordedDuration / 60
			const seconds = recordedDuration % 60
			const milliseconds = (seconds % 1) * 1000
			//const recordString = (minutes>>0) + ':' + (seconds>>0)
			// Format at whole-second resolution so aria-live="#feedback" is not spammed at 60Hz
			const totalSeconds = Math.floor(recordedDuration)
			const recordString = `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, '0')}`
			setFeedback(recordString, false, 'none', false)

		}else if ( !setFeedback() ){

			// FEEDBACK TEXT --------------------------------------------
			// we only want to change the instruciton set if the feedback is allowed
			let textInstruction
			let textInstructionStyle = "none"

			// No faces were detected
			if (!predictions?.length && movement?.enabled)
			{
				textInstruction = quantityOfActivePlayers ? 'Movement detected' : 'Move into view to play'
			}
			else if (quantityOfActivePlayers === 0 || !predictions)
			{
				if (!haveFacesBeenDetected)
				{
					// before very first time the user engages					
					// Need to show instructions to the user...
					// as no face can be detected
					textInstruction = getHelp( textHelpIndex )
					textHelpIndex = (textHelpIndex + 1) % quantityHelp
				

				}else{
				
					// Between every time users leave the play area
					// Need to show instructions to the user...
					// as no face can be detected
					textInstruction = getHelp( textHelpIndex )
					textHelpIndex = (textHelpIndex + 1) % quantityHelp
					
				}
	
				// textInstruction = getHelp( Math.floor( textHelpIndex * 0.01 ) )
				// }else if (tickerTape.length){
				// 	setFeedback(tickerTape)
				// 	// setFeedback(`PITCH:${Math.ceil(360*prediction.pitch)} ROLL:${Math.ceil(360*prediction.roll)} YAW:${Math.ceil(360 * prediction.yaw)} MOUTH:${Math.ceil(100*lipPercentage)}% - ${person.instrumentName}`)
			}else if (hasUserStayedAfterTimeout){
				// User has stayed after timeout
				textInstruction = "Masterpiece complete! \nA lovely composition, very creative \nI hope you had fun =P"
			}else{
				// Faces found so show the next set of instructions
				if (!directionsSession) {
					textInstruction = getInstruction(textInstructionIndex)
					textInstructionIndex = (textInstructionIndex + 1) % quantityInstructions
				}

				
				// textInstruction = getInstruction( Math.floor( textInstructionIndex * 0.01 ) ) 
				// console.info("instructions", Math.floor( counter * 0.01 ), getInstruction( Math.floor( counter * 0.01 ) ))
				// setFeedback(`Look at me and open your mouth`)
			}
			// console.error(textInstructionIndex, "HELP UPDATED TO", textInstruction)

			setFeedback( textInstruction, 2, textInstructionStyle )
		}else{
			// something!
			// console.error("HELP IGNORED!")
		}
		

		const overlayPhaseStart = performance.now()
		// update the keyboard if it is available
		if (musicalKeyboard)
		{
			musicalKeyboard.redraw()
			// this is updated previously by the playPersonAudio
			// method that set's the general state of the keyboard
			const keyboardDisplay = showOverlayCanvas ? (overlayDisplay ?? display) : null
			keyboardDisplay?.drawElement( musicalKeyboard.canvas, 40, 40, false )
		}

		const beatVizMode = stateMachine.get('beatViz') ?? 'summary'
		if (showOverlayCanvas && stateMachine.get('backingTrack') && !stateMachine.get('muted') && beatVizMode !== 'disabled')
		{
			const baseBeatCount = Math.max(16, drumArranger?.getStepsPerBar?.() ?? 16)
			const verticalBars = (overlayDisplay?.height ?? 0) >= baseBeatCount * 3 * 5 + 40 ? 3 : 2
			const beatCount = beatVizMode === 'vertical' ? baseBeatCount * verticalBars : baseBeatCount
			const arrangerStep = Math.max(0, drumArranger?.getStep?.() ?? 0)
			const stepProgress = drumArranger?.getStepProgress(audioContext.currentTime, lastBackingStepAt) ?? 0
			const beatProgress = ((arrangerStep % beatCount) + stepProgress) / beatCount
			overlayDisplay?.drawBeatProgress(beatProgress, drumArranger?.getBeatSequence?.(beatCount) ?? beatCount, {
				mode:beatVizMode,
				lanes:drumArranger?.getActiveLanes?.()
			})
		}

		if (showOverlayCanvas)
		{
			overlayDisplay?.flushFrame(getParticleTarget)
		}
		performanceProfiler.recordPhase('overlay', performance.now() - overlayPhaseStart)

		// Present after the particles have joined the faces and audio visualiser
		// on the main canvas, ready for the next MTV feedback frame.
		const displayPhaseStart = performance.now()
		display?.render()
		performanceProfiler.recordPhase('displayRender', performance.now() - displayPhaseStart)

		// finallyu reset this flag
		if (hasBeatJustPlayed)
		{
			hasBeatJustPlayed = false
		}

		//console.log(counter, "update", {predictions, tickerTape, userLocated, isCameraLoading} )
	}

	/**
	 * Application ANIMATION LOOP! 
	 * @returns 
	 */
	const USER_HOGGING_SYSTEM_LIMIT = stateMachine.get("restartAfter") ?? 10_000
	// Hoisted so the inference hand-off allocates no closures each frame
	const onPredictionResolved = updatedPrediction => {
		const isNewPrediction = updatedPrediction !== peoplePredictions
		peoplePredictions = updatedPrediction
		isPredictionEngineBusy = false
		if (updatedPrediction?.length) lastFaceSeenAt = performance.now()
		// GPU work finishes between frames. Keep its latency separate from
		// synchronous frame work so the profiler does not count it twice.
		const metrics = fetchPredictionFromEngine?.lastMetrics
		if (metrics?.didRun) {
			performanceProfiler.updateMetadata({
				inferenceWidth: metrics.inferenceWidth, inferenceHeight: metrics.inferenceHeight,
				trackingLatencyMs: metrics.inferenceMs + metrics.faceCalcMs,
				trackingRoundTripMs: metrics.roundTripMs ?? null,
				trackingWorker: Boolean(metrics.worker), trackingStream: Boolean(metrics.streaming), preprocessing: metrics.preprocessing ?? 'canvas',
			})
			cameraRate.update({
				track: inputElement.srcObject?.getVideoTracks?.()[0],
				worker: metrics.worker, accelerator: metrics.accelerator, brightness: metrics.brightness, qualityLevel,
			})
		}
		if (isNewPrediction) playNewPrediction()
	}
	// a failing engine rejects every frame, so report it at most every few seconds
	let lastPredictionErrorAt = -Infinity
	let predictionErrorsSinceReport = 0
	const onPredictionRejected = error => {
		isPredictionEngineBusy = false
		predictionErrorsSinceReport++
		const now = performance.now()
		if (now - lastPredictionErrorAt < 5000) return
		console.error(predictionErrorsSinceReport > 1 ? `Face prediction failed (${predictionErrorsSinceReport} times)` : 'Face prediction failed', error)
		lastPredictionErrorAt = now
		predictionErrorsSinceReport = 0
	}
	const runPredictionFrame = controlsOnly =>{
		if (!controlsOnly) {
			frameStallMonitor.beginFrame(inputElement.currentTime)
			performanceProfiler.beginFrame(inputElement.currentTime)
		}

		const quantityOfActivePlayersPreviously = quantityOfActivePlayers

		if (!isPredictionEngineBusy && shouldLoopBeAllowed(controlsOnly))
		{
			isPredictionEngineBusy = true
			const inferenceStartedAt = performance.now()
			try {
				Promise.resolve(fetchPredictionFromEngine( clock.now )).then(receiveFaces, rejectFaces)
			} catch (error) {
				onPredictionRejected(error)
			}
			const totalInferenceElapsed = performance.now() - inferenceStartedAt
			if (!controlsOnly) frameStallMonitor.phase('inference', totalInferenceElapsed)
			if (!controlsOnly && typeof performanceProfiler !== 'undefined') {
				const lastMetrics = fetchPredictionFromEngine?.lastMetrics
				if (lastMetrics?.didRun) {
					performanceProfiler.recordPhase('inference', lastMetrics.inferenceMs)
					performanceProfiler.recordPhase('faceCalc', lastMetrics.faceCalcMs)
				} else if (totalInferenceElapsed > 0.05) {
					performanceProfiler.recordPhase('inference', totalInferenceElapsed)
				}
			}
		}else{
			// Re-use the prediction from last time as the prediction engine
			// is lagging behind the animation loop
		}
		
		if (controlsOnly) {
			// Keep musical input responsive without feeding a stalled compositor.
			if (peoplePredictions) usePredictions(peoplePredictions, true)
			return peoplePredictions
		}
		if (peoplePredictions)
		{
			const renderStartedAt = performance.now()
			usePredictions(peoplePredictions)
			frameStallMonitor.phase('render', performance.now() - renderStartedAt)
		
			// first check to see if we have new people or people have left...
			quantityOfActivePlayers = movement?.count(peoplePredictions.length) ?? peoplePredictions.length
		}else{
			quantityOfActivePlayers = 0
		}

		if ((counter & 31) === 0) {
			performanceProfiler.updateMetadata({
				displayType: display?.type ?? 'none',
				canvasWidth: display?.width ?? 0,
				canvasHeight: display?.height ?? 0,
				overlayWidth: overlayDisplay?.width ?? 0,
				overlayHeight: overlayDisplay?.height ?? 0,
				videoWidth: inputElement?.videoWidth || inputElement?.naturalWidth || 0,
				videoHeight: inputElement?.videoHeight || inputElement?.naturalHeight || 0,
				activePlayers: quantityOfActivePlayers, qualityLevel,
				audioState: audioContext?.state ?? 'unknown',
				audioSampleRate: audioContext?.sampleRate ?? 0,
				audioBaseLatencyMs: (audioContext?.baseLatency ?? 0) * 1000,
			})
		}
		performanceProfiler.endFrame()

		if (quantityOfActivePlayers === 0)
		{
			// reset instructions
			counter = 0
			textInstructionIndex = 0
			textHelpIndex = 0
		}
		

		if (countdown)
		{	
			const variance = quantityOfActivePlayersPreviously - quantityOfActivePlayers
			// console.info("variance", variance, quantityOfActivePlayersPreviously, quantityOfActivePlayers)
			// check to see if the timer has completed...
			const hasCounterCompleted = countdown.update()
			// if there are no people we should also reset the counter
			if (hasUserStayedAfterTimeout){
				// update UI to show TIME HAS CONCLUDED - Move on
				
				if ( quantityOfActivePlayers === 0 || countdown.overshoot > USER_HOGGING_SYSTEM_LIMIT)
				{
					// all people have left so reset the state if 
					// there are no people in the view otherwise they
					// will 
					hasUserStayedAfterTimeout = false
					// on the next frame this will reset
					// console.log( "Completed - now restarting...", peoplePredictions )
				}else{
					// console.log( "Completed and waiting for users to leave?",timeUsersHaveHoggedSystem, countdown.overshoot )					
				}
	
			} else if ( quantityOfActivePlayers === 0 || countdown.overshoot > USER_HOGGING_SYSTEM_LIMIT ){

				// users have LEFT the frame
				hasUserStayedAfterTimeout = false
				// console.log( "no people - reset countdown" , peoplePredictions )
				countdown.reset()
				body.classList.toggle("times-up", false)

				// update UI to show TIMER HAS EXTENDED / No people to play
				// ATTRACTOR MODE
				setToast("Song Complete! Top ten!")
				setFeedback("Let's Go make some music! SMILE! =D", 0, 'start-over')
				

			} else if ( hasCounterCompleted ){
				
				// NB. this occurs ONLY ONCE per flip
				// console.log( "countdown has completed do we kick people off?", peoplePredictions )
				//countdown.reset()
				setToast("Song Complete! Top ten!")
				setFeedback("Lovely song! \nWell done =D",0, 'game-over')
				body.classList.toggle("times-up", true)

				hasUserStayedAfterTimeout = quantityOfActivePlayers > 0
			
			} else{
				hasUserStayedAfterTimeout = false
				
				//console.log("countdown", countdown.remaining, peoplePredictions.length, {data:peoplePredictions} )
			}
		}

		return peoplePredictions
	}

	// Synchronous on purpose: an async loop allocated a promise every frame and
	// turned any error into a silent unhandled rejection. A failing frame is
	// logged (rate limited) and skipped so the animation loop keeps running.
	let lastFrameErrorMessage = null
	let repeatedFrameErrors = 0
	const reportFrameError = error => {
		const message = error?.message ?? String(error)
		if (message !== lastFrameErrorMessage || ++repeatedFrameErrors % 300 === 0)
		{
			if (message !== lastFrameErrorMessage) repeatedFrameErrors = 0
			lastFrameErrorMessage = message
			console.error('Frame update failed', error)
		}
	}
	const predictionLoop = timestampOrRecovery =>{
		try {
			// Three.js passes a timestamp for real animation frames.
			return runPredictionFrame(timestampOrRecovery === true)
		} catch (error) {
			reportFrameError(error)
			return peoplePredictions
		}
	}

	// Sound a new face position straight away rather than on the next display
	// refresh, which can be 16ms later. That refresh still draws it.
	const playNewPrediction = () => {
		if (document.hidden || isLoading || !display?.animationLoopRunning) return
		try {
			usePredictions(peoplePredictions, true)
		} catch (error) {
			reportFrameError(error)
		}
	}

	/**
	 * Loop 2. On metronome timing events
	 * Use metronome timing events
	 * @param {Object} values 
	 * @returns 
	 */		
	const useTiming = values => {

		const { 
			divisionsElapsed,
			bar, bars, 
			barsElapsed, timePassed, 
			elapsed, expected, drift, level, intervals, lag,
			scheduledContextTimeSeconds,
		} = values

		percussionQuantiser.update({
			tickAudioTime: scheduledContextTimeSeconds,
			divisionsElapsed,
			tickDuration: clock.timeBetween / 1000,
		})
		percussionHoldRepeater.advance()
		movement?.tick()

		// const tempo = tapTempo(true, 1000, 3)
		// console.log( tempo, "start", clock.isAtStart, 'qn', clock.isQuarterNote, clock.now, clock.bpm, "PhotoSYNTH Clock", clock.divisionsElapsed, clock.totalDivisions, { clock }, values)
				
		// immediately dispatch the signal to any peers
		if (broadCast && stateMachine.get("broadcast") && !isBroadcastSlave)  
		{
			broadCast.postMessage(values)
		}

		const isQuarterNote = clock.isQuarterNote
		if (isQuarterNote) display?.setBeatTiming?.({
			bpm: clock.BPM,
			at: performance.now() + (Number.isFinite(scheduledContextTimeSeconds)
				? (scheduledContextTimeSeconds - audioContext.currentTime) * 1000 : 0)
		})
		if(isQuarterNote)sessionUI?.pulse()
		const isHalfNote = clock.isHalfNote
		const isBar = clock.isAtStart
		const isMuted = stateMachine.get("muted")
		const isNetworked = Boolean(networkTiming?.room.active)
		const isMIDISynced = !isNetworked && isFollowingMIDIClock()
		const midiSync = getMIDISyncSettings()
		const isSendingMIDIClock = isMIDIEnabled() && !clock.isUsingExternalTrigger && midiSync.clockSend
		const isMIDILeading = !isNetworked && isMIDIEnabled() && (isSendingMIDIClock || midiSync.transportSend)
		const clockPulse = getClockPulse()
		// Count MIDI pulses rather than trusting an estimated tempo to stay in step.
		// Devices we send to count them too, whatever happens to the tempo.
		const grid = isMIDISynced || isMIDILeading ? {
			pulse:clockPulse,
			pulseDuration:clock.timeBetween / 1000,
			pulsesPerBeat:clock.totalDivisions
		} : null
		// Only look ahead once the tempo is known, and not so far that Stop or a
		// tempo change arrives after the notes it affects were scheduled
		const beatLookahead = isNetworked ? 0.03 : isMIDISynced ?
			Math.max(0, audioContext.currentTime - scheduledContextTimeSeconds) + (isMIDIClockTempoKnown() ? MIDI_SYNC_LOOKAHEAD : 0.02) :
			Math.min(grid ? 60 / clock.BPM : Infinity, Math.max(0, getBeatTriggerTime(audioContext, clock, scheduledContextTimeSeconds) - scheduledContextTimeSeconds))
		// Keep both Factory clocks together, close enough to follow short gestures.
		const factoryLookahead = Math.min(0.06, beatLookahead)
		musicFactory?.tick({at:scheduledContextTimeSeconds, bpm:clock.BPM, audioNow:audioContext.currentTime, lookahead:factoryLookahead, grid})
		backingMelody?.tick({isBar,at:scheduledContextTimeSeconds,bpm:clock.BPM})

		// const isBarStart = divisionsElapsed===0
		// TODO: The timer is a good place to determine if the computer
		// 		 is struggling to keep up with the program so we can reduce
		// 		 the visual complexity of the ui and remove some predictions too
		// 		 in order to try and maintain decent performance
		
		if (recordRequested)
		{
			recordRequested = false
			startRecordingAudio()
		}
			
		if (recordCancelRequested)
		{
			recordCancelRequested = false
			stopRecordingAudio()
		}

		// If there is a attract mode supervisor
		// we update it every tick so that it can 
		// control this class automatically
		if (useAutomator && automator)
		{
			automator.tick(elapsed, clock )
		}
		
		// lag
		statistics.lag = lag
		statistics.drift = drift
		performanceProfiler.recordAudioTiming({ lag, drift })
		if (audioGlitches?.supported) {
			audioGlitches.update()
			performanceProfiler.updateMetadata({ audioUnderruns:audioGlitches.underruns, audioStrained:audioGlitches.strained })
		}

		// The app has been running for over x amount of time
		// if (elapsed > TIME_BEFORE_REFRESH)
		// {
		// 	// so we may want to refresh if the time is appropriate?

		// }

		// We may have a countdown timer onscreen		
		if (countdown)
		{
			// update the onscreen timecodes... formatTimeStampFromSeconds( countdown.remaining )
			// Only touch the DOM when the visible text changes (ticks run ~48x a second)
			const elapsedText = countdown.hasCompleted ? "--:--" : formatTimeStampFromSeconds( countdown.elapsed * 0.001, false )
			if (elapsedText !== lastTimeElapsedText)
			{
				lastTimeElapsedText = elapsedText
				timeElapsedElement.textContent = elapsedText
			}
			// isQuarterNote // isAtStart
			if (isHalfNote)
			{
				// move the ball and the progress bar scrubber position
				countdownProgressElement.setAttribute("style", `--p:${countdown.percentElapsed}` )
				countdownProgressElement.setAttribute("value", countdown.percentElapsed )
			}	
		}

		hasBeatJustPlayed = true

		// Play metronome!
		if ( !isMuted && stateMachine.get("metronome") && isBar )
		{
			const isAccent = bars % 4 === 0
			kit.clack({
				...PRESET_METRONOME_CLACK,
				velocity:isAccent ? 1 : 0.72,
				octave:isAccent ? 1.2 : 1,
				triggerAt:scheduledContextTimeSeconds,
			})
		}

		// console.log(barsElapsed, "timer", timer)

		// const notesPlayed = []
				
		// Temporal timing
		if (isMuted)
		{
			stopAllPersonAudio()
		}
		else if( stateMachine.get("quantise") )
		{
			let shouldChangeToNextFilter = false
			const amountOfPeople = personManager.quantityOfPlayers
			for ( let i=0; i<amountOfPeople; ++i )
			{
				const person = personManager.getPerson(i)

				// fourth person has a special mode
				// slow mode
					
				// sing note and draw to canvas
				// chcek if quarternote
				const performanceMode = person.activeInstrument?.performanceMode ??
					(person.activeInstrument?.arpeggiate ? "arpeggio" : "chord")
				const arp = isArpeggioPlayMode(performanceMode)
				const arpeggioRateOptions = getArpeggioTimingOptionsForRate(getGlobalArpeggioRate(), performanceMode)
				const arpeggioTiming = arp ? (person.activeInstrument.getArpeggioTiming?.(clock.BPM, {
					divisionsElapsed,
					totalDivisions:clock.totalDivisions,
					tickDurationMs:clock.timeBetween,
					isBar,
					isHalfNote,
					isQuarterNote,
					forceBar:i === 4,
					...arpeggioRateOptions
				}) ?? getArpeggioTiming(clock.BPM, { isBar, isHalfNote, isQuarterNote, forceBar:i === 4, ...arpeggioRateOptions })) : null
				if (arpeggioTiming)
				{
					person.activeInstrument.setArpeggioGate?.(arpeggioTiming.gateMs)
				}

				const repeatPulse = clock.totalBarsElapsed * clock.totalDivisions + divisionsElapsed
				const mouthRepeatDue = !arp && isPersonNoteRepeatDue(person, repeatPulse, clock.totalDivisions, clock.timeBetween)
				const arpeggioStepDue = arp && Boolean(arpeggioTiming?.shouldTrigger)
				let measure = person.isStrumInputMode ?
					(Boolean(person.options?.strumQuantise) && Boolean(person.inputModeState?.pendingPlucks?.length)) :
					(arp ? arpeggioStepDue : isQuarterNote || mouthRepeatDue)

				// console.info("quantise:person", person, "measure", measure, "arp", arp )

				if (measure === true && !movement?.ownsGate(person))
				{
					// this is a promise but we dont care how it resolves
					if (person.alive)
					{

						playPersonAudio( person, repeatPulse, networkTiming?.room.active ? scheduledContextTimeSeconds : undefined, arpeggioStepDue )
					}else{
						stopPersonAudio( person )
					}
				}
				
				// console.info("clock: person "+person.name+" alive", person.alive, person)

				// update game pads - events are caught elsewhere
				// if (stateMachine.get("gamePad") && person.gamePad && person.gamePad.connected) 
				// {
				// 	person.gamePad.update()
				// }
		

				// Change filter depending on the user's emoticon!
				if ( isBar && stateMachine.get("disco") && person.isKissing )
				{
					shouldChangeToNextFilter = true
				}					
												
				// use person 1's eyes to control other stuff too?
				// in this case the direction of the pan in disco mode
				if (i===0 && person)
				{
					// stuff.eyeDirection
					cameraPan.x = person.eyeDirection ?? 0
				}

				// use last persons
				if (i===amountOfPeople-1)
				{
					cameraPan.y = person.pitch ?? 1
				}

				// save data to an array to record
				// personParameters.push(stuff)
			}

			shouldChangeToNextFilter && display && display.nextFilter()
		}
	
		// to add swing to the beats
		// easeOutQuart(divisionsElapsed%16 / 16)

		// play some accompanyment music on every note
		// (as we use 16 divisions for quarter notes)
		// FIXME: Just expand the patterns with longer gaps
		// a swing of one will offset every second beat
		//const swing = 1
		// isQuarterNote
		if ( !isMuted && (musicFactory?.enabled ? musicFactory.percussion : stateMachine.get("backingTrack")))
		{
			const activeDrumArranger = musicFactory?.enabled ? musicFactory.drumArranger : drumArranger
			// console.log("clock", {divisionsElapsed,
			// 	bar, bars, 
			// 	barsElapsed,})
			if (backingClockStart !== clock.startTime) {
				drumStepScheduler.reset()
				backingClockStart = clock.startTime
			}
			const lookahead = musicFactory?.enabled ? factoryLookahead : beatLookahead
			const drumTimes = drumStepScheduler.advance({arranger:activeDrumArranger, tickAt:scheduledContextTimeSeconds,
				bpm:clock.BPM, now:audioContext.currentTime, lookahead, grid})
			for (const triggerAt of drumTimes)
			{
				//console.log(slower,barsElapsed, clock.BPM * 0.001,  divisionsElapsed % slower )
				// Anchor scheduling on the metronome tick's true audio-clock
				// time (so beats stay locked to the clock grid) and add a
				// small safety lookahead to keep us out of the past.
				lastBackingStepAt = triggerAt
				const eyeControlledTimbres = createEyeControlledDrumTimbres()
				if (!musicFactory?.enabled) syncDrumMutedParts(eyeControlledTimbres)
				const drumPerformer = personManager.getPerson(0)
				activeDrumArranger?.updatePerson(musicFactory?.enabled ? musicFactory.ensemble : {
					noteVelocity:drumPerformer?.noteVelocity,
					pitchBend:Number.isFinite(drumPerformer?.pitchBendValue) ? drumPerformer.pitchBendValue - 1 : 0
				}, triggerAt)
				const parts = activeDrumArranger?.next({ triggerAt, bpm: clock.BPM, swing:clock.swing }) ?? {}
				const partTime = part => getDrumPartTime(parts, part, triggerAt)
				const panningPositions = getCurrentPercussionPanPositions()
				if (parts.kick > 0) {
					const velocity = parts.kick / 255
					notifyBackingDrumPart('kick', velocity, partTime('kick'))
					triggerDrumVoice(kit.kick, eyeControlledTimbres.kick, velocity, partTime('kick'))
				}
				if (parts.snare > 0) {
					const velocity = parts.snare / 255
					setPercussionPartPan('snare', panningPositions, partTime('snare'))
					notifyBackingDrumPart('snare', velocity, partTime('snare'))
					triggerDrumVoice(kit.snare, eyeControlledTimbres.snare, velocity, partTime('snare'))
				}
				if (parts.hat > 0) {
					const hat = parts.hatOpen ? openHatTimbreOptions : closedHatTimbreOptions
					const velocity = parts.hat / 255
					setPercussionPartPan('hat', panningPositions, partTime('hat'))
					notifyBackingDrumPart('hat', velocity, partTime('hat'), 'backingTrack', Boolean(parts.hatOpen))
					triggerDrumVoice(kit.hat, hat, velocity, partTime('hat'))
				}
				if (parts.clap > 0) {
					const velocity = parts.clap / 255
					notifyBackingDrumPart('clap', velocity, partTime('clap'))
					triggerDrumVoice(kit.clap, extendedPercussionTimbreOptions.clap, velocity, partTime('clap'))
				}
				if (parts.cowbell > 0 && cowbellTimbreOptions) {
					const velocity = parts.cowbell / 255
					notifyBackingDrumPart('cowbell', velocity, partTime('cowbell'))
					triggerDrumVoice(kit.cowbell, cowbellTimbreOptions, velocity, partTime('cowbell'))
				}
				for (const part in parts) {
					if (primaryBackingDrumParts.has(part)) continue
					const partVelocity = parts[part]
					if (!(partVelocity > 0) || !kit[part]) continue
					const laneAt = partTime(part)
					if (part === 'triangleMute') kit.triangleOpen.choke(0.006, laneAt)
					if (part === 'cuicaMute') kit.cuicaOpen.choke(0.006, laneAt)
					if (part === 'surdoMute') kit.surdoOpen.choke(0.006, laneAt)
					const velocity = partVelocity / 255
					setPercussionPartPan(part, panningPositions, laneAt)
					notifyBackingDrumPart(part, velocity, laneAt)
					triggerDrumVoice(kit[part], getAuxiliaryPercussionTimbre(part), velocity, laneAt)
				}
				for (const event of parts.events ?? []) {
					const eventAt = partTime(event.lane) + event.offset
					const velocity = event.velocity / 255
					if (event.lane === 'snare') {
						const timbre = applyDrumSubHitEnvelope(eyeControlledTimbres.snare, event, backingSnareSubHitTimbre)
						setPercussionPartPan('snare', panningPositions, eventAt)
						notifyBackingDrumPart('snare', velocity, eventAt, 'backingTrackFill')
						triggerDrumVoice(kit.snare, timbre, velocity, eventAt)
					}
					if (event.lane === 'hat') {
						const timbre = applyDrumSubHitEnvelope(closedHatTimbreOptions, event, backingHatSubHitTimbre)
						setPercussionPartPan('hat', panningPositions, eventAt)
						notifyBackingDrumPart('hat', velocity, eventAt, 'backingTrackFill', false)
						triggerDrumVoice(kit.hat, timbre, velocity, eventAt)
					}
				}
			}
			//console.error("backing|", {kick, snare, hat })
			// todo: also MIDI beats on channel 16?
		}else{
			drumStepScheduler.reset()
		}

		// if (playing)
		// {
		// timePassed
		// }

		// Send MIDI clock when running on the internal clock, timed so that each
		// pulse leaves as the sound it belongs to is heard
		if (isSendingMIDIClock || midiSync.transportSend)
		{
			sendMIDIPulsesToOutputs(getMIDIOutputs(), {
				pulse:clockPulse,
				pulseMs:clock.timeBetween,
				at:clock.audioToPerformanceTimeMs(scheduledContextTimeSeconds),
				sendClock:isSendingMIDIClock
			})
		}

		// we can actually play a midi file here as an accompanying voice!
		if (midiPerformance)
		{
			/*
			const commands = midiPerformance.getNextCommands() || []
			commands.forEach( command => {
				
				console.log("MIDI Command",command.toString() )
			
				switch(command.type)
				{
					case COMMAND_NOTE_ON:
						// playTrack( audioContext, note, 0 )
						//samplePlayer.noteOn()
						break

					case COMMAND_NOTE_OFF:
						// playTrack( audioContext, note, 0, )
						//samplePlayer.noteOff()
						break
				}
			})
			*/
		}


		// 
		if (callbackUpdate)
		{
			callbackUpdate( isBar )
		}
	}

	/**
	 * Watches for user activity and toggles the user-active class
	 */
	const watchForUserActivity = (timeout=4000) => {
		const buttonVideo = document.getElementById("button-video")
		
		function onActive(){
			if ( stateMachine.get("autoHide"))
			{
				body.classList.toggle("user-active", true)
				body.classList.toggle("user-inactive", false)
			}
			isUserActive = true
			personManager.people.forEach( player => player.isUserActive = true)
			// console.info("user active autohide", stateMachine.get("autoHide"))
		}

		function onInactive(){
			if ( stateMachine.get("autoHide"))
			{
				body.classList.toggle("user-active", false)
				body.classList.toggle("user-inactive", true)
			}
			isUserActive = false
			personManager.people.forEach( player => player.isUserActive = false)
			// setFeedback("Goodbye!", 0, 'person' )
			// console.info("user inactive autohide", stateMachine.get("autoHide"))
		}

		observeInactivity( 
			buttonVideo,
			onActive,
			onInactive,
			timeout,
			true
		)
	}

	/**
	 * Wires up all of the individual parts of the app and returns a method
	 * to begin the actual application
	 * @param {Function} fetchPredictions Method to call when face moves
	 * @param {Object} settings App Settings Object
	 * @param {Function} progressCallback Method to progressivley call during setup procedure
	 * @returns {Function} start() method
	*/
	const setup = async (fetchPredictions, settings, progressCallback) => {

		const loadTotal = 8
		let loadIndex = 0
		const advanceProgress = message => {
			loadIndex = Math.min(loadTotal, loadIndex + 1)
			progressCallback(loadIndex / loadTotal, message)
		}

		// set up forked web audio context, for multiple browsers
		// window. is needed otherwise Safari explodes
		// 'playback' (the default) asks for a buffer that favours smooth playback
		const latencyHint = resolveAudioLatencyHint(stateMachine.get('audioLatency'))
		audioContext = new (window.AudioContext || window.webkitAudioContext)({ latencyHint })
		audioGlitches = createAudioGlitchMonitor(audioContext)

		// check to see if we have an offline context...
		offlineAudioContext = OfflineAudioContext ?? new OfflineAudioContext(2, 44100 * 40, 44100)

		// MOTION TRACKING --------------------------------------------------------------------------------
		installFaceEngine(fetchPredictions)
		cameraReady = watchCamera(inputElement)
		body.classList.toggle("initialising", true)

		// TIMING ----------------------------------------------------------------------
		try{
			const initialBPM = stateMachine.get('bpm') ?? 90
			const initialSwing = stateMachine.get('swing') ?? 0
			clock = new AudioTimer( audioContext )
			clock.BPM = initialBPM
			clock.swing = initialSwing

			const saveTimingState = () => {
				// Moving a tempo control has no lasting effect while MIDI sets the tempo
				if (isFollowingMIDIClock())
				{
					stateMachine.set( 'swing', clock.swing )
					explainMIDITempo()
					return
				}
				sessionController.setTempo(clock.BPM)
				stateMachine.set( 'bpm', clock.BPM )
				stateMachine.set( 'swing', clock.swing )
				refreshMIDIClockStatus()
				setFeedback( `Tempo set to ${Math.ceil(clock.BPM)} BPM, swing ${Math.round(clock.swing * 100)}%`, 0, 'tempo' )
			}

			networkTiming = setupNetworkTiming(clock, stateMachine, transport => {
				sessionController.setTempo(transport.bpm)
				stateMachine.set('bpm', transport.bpm)
				refreshMIDIClockStatus()
				stateMachine.set('swing', transport.swing)
				syncTempoControls()
				if (!transport.playing) {
					backingMelody?.stop()
					musicFactory?.pause(true)
					movement?.reset()
					personManager.people.forEach(person => stopPersonAudio(person))
				} else musicFactory?.pause(false)
			}, inputStatusOverlay)
			tempoUI = setupTempoInterface(networkTiming?.tempoClock ?? clock, null, null, timerChanged =>{
				saveTimingState()
			}, visible => {
				console.info("toggling tempo ui ", visible, document.activeElement )
				if (!visible){
					saveTimingState()
					stateMachine.removeHash()
				}
				setFeedback( `Tempo set to ${Math.ceil(clock.BPM)} BPM, swing ${Math.round(clock.swing * 100)}%`, 0, 'tempo' )
			})
		}catch(error){
			console.error('Error initialising audio clock', error)
		}

		// Run independent Part 2 subsystems concurrently:
		// 1. Display probe & renderer init
		// 2. Camera hardware spin-up
		// 3. Audio chain, drumkit, voice engine, instrument list & global chord player
		// 4. MIDI access discovery
		progressCallback( 0, "Setting up display, camera & audio..." )

		// 1. DISPLAY -----------------------------------------------------
		const displayTask = (async () => {
			displayManager = new DisplayManager( 
				doc.getElementById('photosynth-canvas'), 
				stateMachine.get('display') ?? DISPLAY_TYPES.DISPLAY_CANVAS_2D
			)
			const requestedDisplay = displayManager.type
			try{
				const portrait = await lookingGlassStartup.ready
				const {suggested, available} = await getDisplaysInformation(displayManager.type, undefined, {
					holographicDisplayQuantity: portrait.rendererReady ? portrait.count : 0
				})
				
				advanceProgress("Display Initialising")
				
				const t = createDisplayOptions(available, suggested, stateMachine.get('compositeDisplays'), stateMachine.get('compositeLayout') ?? 'layers')
				
				if (suggested === DISPLAY_TYPES.DISPLAY_LOOKING_GLASS_3D)
				{
					console.info("Found display: Holographic displays", t, {available} )
				}else{
					console.info("Found display: Adding",suggested, t, {available} )
				}
				
				display = await switchDisplay( suggested, predictionLoop, false )
				if (requestedDisplay && !available.includes(normalizeDisplayType(requestedDisplay))) {
					notifyDisplayFallback(requestedDisplay, display.type)
				}
				if (!syncDisplayToMedia(inputElement))
				{
					overlayDisplay?.setSize(display.width, display.height)
				}
				stateMachine.set("display", display.type )
				console.info("Display set to ", suggested, {display} )
			}catch(error){
				console.error("FAIL: PhotoSYNTH Screens available", error, { settings} ) 
				try
				{
					display = await switchDisplay(DISPLAY_TYPES.DISPLAY_CANVAS_2D, predictionLoop, false)
					stateMachine.set("display", display.type ?? DISPLAY_TYPES.DISPLAY_CANVAS_2D)
					notifyDisplayFallback(requestedDisplay, display.type)
				}
				catch(fallbackError)
				{
					console.error("FAIL: PhotoSYNTH fallback display unavailable", fallbackError)
					throw fallbackError
				}
			}
			advanceProgress("Loaded display: " + (DISPLAY_LABELS[display?.type ?? displayManager.type] ?? 'Display'))
		})()

		// 2. CAMERA ------------------------------------------------------
		const cameraTask = (async () => {
			try{
				setFeedback("Setting things up...<br>This can take a while!")
				if (video)
				{
					setFeedback( "Attempting to locate a camera...<br>Please click accept if you are prompted", 0, 'camera')
					const cameraResult = await setupCamera( video, status =>{
						progressCallback(loadIndex / loadTotal, status )
					})

					if (cameraResult.success === false){
						setFeedback( "", 0)
						const cameraErrorCode = getCameraErrorCode(cameraResult.error)
						showErrorCode(cameraErrorCode, {
							fatal: cameraErrorCode !== 'camera-not-found',
							details:String(cameraResult.error?.message ?? cameraResult.error ?? '')
						})
						return { failed: true, error: cameraResult.error }
					}

					setFeedback( cameraResult.message, 0, 'camera' )
					advanceProgress("Camera connected")
				}
				return { failed: false }
			}catch(error){
				let errorReason
				let errorMessage

				switch(error)
				{
					case ERROR_NO_CAMERAS:
						errorReason = String(error).replace("NotAllowedError: ",'')
						errorMessage = `Could not find any video cameras on this device<br>
										<strong>${errorReason}</strong>`
						setFeedback(errorMessage, 0, 'camera')
						break

					default:
						errorReason = String(error).replace("NotAllowedError: ",'')
						errorMessage = `Camera could not be accessed<br>
										<strong>${errorReason}</strong>`
						setFeedback(errorMessage, 0, 'camera')
				}
							
				setToast( errorReason )
				advanceProgress(errorReason)
				isLoading = false
				ultimateFailure = true
				trackError && trackError('Camera Rejected or Not allowed')
				return { failed: true, error: errorReason }
			}
		})()

		// 3. AUDIO + INSTRUMENTS + CHORD PLAYER --------------------------
		const audioTask = (async () => {
			try{
				const AUDIO_OPTIONS = {
					smoothingTimeConstant:0.45,
					drumCompressor:true,
					drumVolume:0.2
				}
				
				analyser = setupAnalyser(audioContext, AUDIO_OPTIONS)
				audioChain = await setupAudio( audioContext, offlineAudioContext, analyser, AUDIO_OPTIONS )
				
				const percussionAmp = getPercussionNode()
				kit = createDrumkit( audioContext, percussionAmp, {
					midiPercussion:stateMachine.get('midi') && stateMachine.get('midiPercussion'),
					stereo:stateMachine.get('stereo') !== false,
				} )
				kit.setTonic(
					stateMachine.get("harmonyMode") === "global-key"
						? getPitchClassForKey(stateMachine.get("key"))
						: undefined
				)
				const snareReverbInput = document.getElementById("snare-reverb-range")
				const snareReverbOutput = document.getElementById("snare-reverb-value")
				if (snareReverbInput)
				{
					const setSnareReverbAmount = value => {
						const amount = kit.setSnareReverb(value)
						snareReverbInput.value = amount
						if (snareReverbOutput) snareReverbOutput.value = `${Math.round(amount * 100)}%`
						return amount
					}
					setSnareReverbAmount(stateMachine.get("snareReverb") ?? snareReverbInput.value)
					snareReverbInput.oninput = event => {
						const amount = setSnareReverbAmount(event.currentTarget.value)
						stateMachine.set("snareReverb", amount)
					}
					snareReverbInput.onchange = () => {
						setFeedback(`Snare reverb ${snareReverbOutput?.value ?? ""}`, 0, "reverb")
					}
				}
				patterns = getKitSequence()
				drumArranger = createDrumArranger({
					seed: "backing-track",
					bpm: stateMachine.get('bpm') ?? 0,
					rapidPercussion: stateMachine.get('rapidPercussion') === true,
					performanceControl: stateMachine.get('performanceDrums') !== false
				})
				
				advanceProgress("Audio available...<br>Instrument Sounds ready")
			}catch(error){
				ultimateFailure = true
				setFeedback("Something went wrong connecting to the Audio<br>"+error, 0, 'audio')
				return { failed: true }
			}

			// setup the volume and turn up the amp
			const storedAudio = store.getItem('audio') ?? {}
			const volume = parseFloat(storedAudio.volume) || 1
			const storedTrim = parseFloat(storedAudio.trim)
			const storedSampleVolume = parseFloat(storedAudio.sampleVolume)
			const configuredSampleVolume = Number(stateMachine.get('sampleVolume'))
			const sampleVolume = Number.isFinite(storedSampleVolume)
				? storedSampleVolume
				: Number.isFinite(configuredSampleVolume)
					? configuredSampleVolume
					: 0.2
			sampleOutput = audioContext.createGain()
			sampleOutput.gain.value = Math.min(1, Math.max(0, sampleVolume))
			sampleOutput.connect(getMasterMixdown())
			backingMelody = setupBackingMelody({context:audioContext,destination:getMasterMixdown(),stateMachine,personManager})
			initialiseMusicFactory = () => {
				musicFactory = setupMusicFactory({context:audioContext, destination:getMasterMixdown(), stateMachine, personManager,
					onPersonNote:(person, noteEvent) => {
						if (!person) return
						if (noteEvent.type === 'noteOn') {
							person.noteNumber = noteEvent.pitch
							person.noteVelocity = noteEvent.velocity
							person.activeNotes?.clear?.()
							person.activeNotes?.set?.(noteEvent.pitch, [noteEvent.pitch])
							if (!stateMachine.get('muted') && !isPhotosensitiveSafe()) {
								display?.emitNoteParticles?.(person, {
									at:performance.now() + Math.max(0, (noteEvent.at - audioContext.currentTime) * 1000),
									velocity:noteEvent.velocity
								})
							}
						} else if (noteEvent.type === 'noteOff') {
							person.activeNotes?.delete?.(noteEvent.pitch)
						}
					},
					onMode:enabled => {
						stopAllPersonAudio()
						kit?.cancel()
						drumStepScheduler.reset()
						if (enabled) {
							instrumentTiming = {bpm:clock.BPM, swing:clock.swing, restoreSound:capturePercussionSound()}
						} else if (instrumentTiming) {
							setBPM(instrumentTiming.bpm)
							if (!networkTiming?.room.active) clock.swing = instrumentTiming.swing
							else if (networkTiming.room.canEdit) networkTiming.room.setTransport({swing:instrumentTiming.swing})
							stateMachine.set('swing', clock.swing)
							instrumentTiming.restoreSound()
							syncTempoControls()
							instrumentTiming = null
						}
					},
					onProfile:profile => {
						kit?.cancel()
						drumStepScheduler.reset()
						applyPercussionSoundPreset(profile.sound)
						setBPM(profile.bpm)
						if (!networkTiming?.room.active) clock.swing = 0
						syncTempoControls()
					}
				})
			}
			const personTrim = personManager.setTrim(Number.isFinite(storedTrim) ? storedTrim : (4 * 2 / 3))
			setVolume( volume )

			const {	
				setVisualVolumeLevel, 
				toggleMute 
			} = setupVolumeInterface( volume, stateMachine.get( 'muted') ?? false, {
				currentPercussionVolume:getPercussionNode().gain.value,
				currentTrimVolume:personTrim / MAX_PERSON_TRIM,
				currentSampleVolume:sampleOutput.gain.value,
				trimVolumeScale:MAX_PERSON_TRIM,
				onVolumeChanged: vol => {
					setMasterVolume( vol )
				},
				onPercussionVolumeChanged: vol => {
					getPercussionNode().gain.value = Number(vol)
					stateMachine.set('percussionVolume', Number(vol))
					setFeedback(`Percussion ${Math.ceil(vol * 100)}%`, 0, 'beats')
				},
				onTrimVolumeChanged: vol => {
					const trim = personManager.setTrim(Number(vol) * MAX_PERSON_TRIM)
					stateMachine.set('trimVolume', trim / MAX_PERSON_TRIM)
					store.setItem('audio', { ...(store.getItem('audio') ?? {}), trim })
					setFeedback(`Trim ${Math.ceil(trim * 100)}%`, 0, 'volume')
				},
				onSampleVolumeChanged: vol => {
					const sampleVolume = Math.min(1, Math.max(0, Number(vol)))
					sampleOutput.gain.value = sampleVolume
					stateMachine.set('sampleVolume', sampleVolume)
					store.setItem('audio', { ...(store.getItem('audio') ?? {}), sampleVolume })
					setFeedback(`Samples ${Math.ceil(sampleVolume * 100)}%`, 0, 'volume')
				},
				onMuteChanged: status => {
					stateMachine.set( 'muted', status )
					if (status)
					{
						stopAllPersonAudio()
					}
					setFeedback( status ? 'Volume Muted' : 'Unmuted', 0,  status ? 'muted' : 'unmuted' )
				}
			} )

			// MUSICAL INSTRUMENTS & GLOBAL CHORD PLAYER (concurrent) ---------
			instrumentFactory = new InstrumentFactory(audioContext, {voiceEngine:stateMachine.get('voiceEngine'), voiceEngineSettings:stateMachine.get('voiceEngineSettings'), destination:audioChain})
			instrumentManager = new InstrumentManager(audioContext, instrumentFactory)

			const voiceEngineTask = (async () => {
				try { await instrumentFactory.voiceEngineHost.ensure() } catch(error) {
					const savedEngine = instrumentFactory.voiceEngineHost.engine
					const host = instrumentFactory.voiceEngineHost
					console.warn('Saved voice engine could not start; restoring Native.', error)
					await host.select('native')
					if (error.code === VOICE_ENGINE_AUDIO_LOCKED)
					{
						const restoreSavedEngine = () => {
							document.removeEventListener('pointerdown', restoreSavedEngine, true)
							document.removeEventListener('keydown', restoreSavedEngine, true)
							host.select(savedEngine).then(() => {
								if (selects.voiceEngine) selects.voiceEngine.value = host.engine
								enginePanel?.refresh()
							}).catch(restoreError => console.warn('Saved voice engine could not start.', restoreError))
						}
						document.addEventListener('pointerdown', restoreSavedEngine, true)
						document.addEventListener('keydown', restoreSavedEngine, true)
					}else{
						stateMachine.set('voiceEngine', 'native')
						setFeedback(`The saved voice engine could not start: ${error.message}. Native restored.`, 0)
					}
				}
				if (selects.voiceEngine) {
					selects.voiceEngine.value = instrumentFactory.voiceEngineHost.engine
					selects.voiceEngine.disabled = false
				}
				enginePanel?.refresh()
			})()

			const instrumentListTask = (async () => {
				try{
					const resolvedList = preloadedInstrumentListPromise
						? await preloadedInstrumentListPromise
						: instrumentListURIorObject
					await instrumentFactory.loadList(resolvedList)
					instrumentList = instrumentFactory.list
					console.info("PhotoSYNTH Instruments Available", {instrumentManager, instrumentList, instrumentFactory, instrumentListURIorObject} )
					advanceProgress("Loaded Instrument List")
				}catch(error){
					advanceProgress("Instrument List Not Found!")
					console.error("PhotoSYNTH Instruments Unavailable", error, {instrumentManager, instrumentFactory, instrumentListURIorObject})
				}
			})()

			const chordPlayerTask = (async () => {
				const instrumentOptions = { type:INSTRUMENT_TYPE_CHORD }
				const instrumentInstance = await createInstrumentFromData( audioContext, instrumentOptions )
				await instrumentInstance.loaded
				globalChordPlayer = instrumentInstance
				globalChordPlayer.setInstrument( SampleInstrument, {}, 3 )
				globalChordPlayer.output.connect(getMasterMixdown())
			})()

			await Promise.all([voiceEngineTask, instrumentListTask, chordPlayerTask])
			return { failed: false }
		})()

		// 4. MIDI ACCESS DISCOVERY (in parallel with display/camera/audio)
		let isMIDIRefused = false
		const activeMIDIConnectionClasses = MIDIConnectionClasses?.length ? MIDIConnectionClasses : [WebMIDIClass]
		const hasNativeElectronMIDI = Boolean(globalThis.electron?.midi?.available)

		const midiDiscoverTask = (async () => {
			if (stateMachine.get("loadMIDIPerformance"))
			{
				try{
					midiPerformance = await loadMIDIFile( "./assets/audio/midi_nyan-cat.mid" )
					onMIDIPerformanceAvailable( midiPerformance )
				}catch(error){
					setFeedback(error, 0, 'midi')
				}
			}

			if ((hasNativeElectronMIDI || capabilities.webMIDIAvailable) && stateMachine.get("midi"))
			{
				if (hasNativeElectronMIDI)
				{
					isMIDIAvailable = true
				}else{
					try{
						isMIDIAvailable = await establishMIDI()
						if (!isMIDIAvailable)
						{
							setFeedback("MIDI connection timed out<br>Please check your MIDI device and try reconnecting", 0, 'midi')
						}
					}catch(error){
						isMIDIAvailable = false
						isMIDIRefused = true
						console.warn("MIDI could not be enabled, continuing without MIDI", error)
						const message = error?.name === "NotAllowedError" || error?.name === "SecurityError" ?
							"MIDI access was refused<br>PhotoSYNTH will continue without MIDI" :
							"MIDI could not be started<br>PhotoSYNTH will continue without MIDI"
						main.classList.add('no-midi', 'midi-unavailable')
						setToast(message, 0)
						setFeedback(message, 0, 'midi')
					}
				}
			}
		})()

		// Create players and start loading their instruments as soon as audio is
		// ready, rather than waiting for the display, camera and MIDI discovery
		// (instrument classes & initial presets were preloaded in Part 1).
		const peopleTask = audioTask.then(outcome => {
			if (outcome?.failed) return []
			stateMachine.preventAutoScrolling()
			const quantityOfPlayers = stateMachine.get("players")
			const peopleLoading = []
			for (let i = 0; i < quantityOfPlayers; ++i)
			{
				const existingPerson = personManager.people[i]
				const person = existingPerson?.ready ? existingPerson : createPerson(i, EYE_COLOURS[i % EYE_COLOURS.length])
				peopleLoading.push(person.ready)
				// failures are reported by createPerson; startup may also stop before awaiting
				person.ready?.catch?.(() => {})
			}
			return peopleLoading
		})

		const [, cameraOutcome, audioOutcome] = await Promise.all([
			displayTask,
			cameraTask,
			audioTask,
			midiDiscoverTask,
		])

		if (cameraOutcome?.failed)
		{
			return reject(cameraOutcome.error)
		}
		if (audioOutcome?.failed)
		{
			return
		}

		// Finish loading the players' initial instruments while the main loader is still visible
		progressCallback(loadIndex / loadTotal, "Loading instruments...")
		await Promise.allSettled(await peopleTask)
		advanceProgress("Instruments ready")

		// Both display and video dimensions are now accurate
		syncDisplayToMedia( video )

		// Wire MIDI inputs & controls now that audio, clock and globalChordPlayer are ready
		if (stateMachine.get("midiClock"))
		{
			// The link asks for it this time, which is no reason to do it every time
			setMIDISyncSettings({ clockSend: true }, { save: false })
		}
		onMIDISyncSettingsChanged(({ clockSend }) => {
			if (!clockSend && stateMachine.get("midiClock")) stateMachine.set("midiClock", false)
		})
		if ((hasNativeElectronMIDI || capabilities.webMIDIAvailable) && stateMachine.get("midi") && !isMIDIRefused && stateMachine.get("midiInput"))
		{
			const midiInputOptions = {
				stateMachine,
				personManager,
				globalChordPlayer,
				clock,
				startBackgroundPercussion,
				stopBackgroundPercussion,
				toggleBackgroundPercussion,
				onBPMChanged: bpm => {
					sessionController.setTempo(bpm)
					syncTempoControls()
				},
				onTransportRewind: () => {
					// Drop anything the internal clock had already scheduled
					kit?.cancel()
					drumArranger?.restart()
					drumStepScheduler.reset()
					// Pausing takes the Factory back to its first bar
					musicFactory?.pause?.(true)
					musicFactory?.pause?.(false)
				},
				onTransportStart: () => {
					musicFactory?.pause?.(false)
				},
				onTransportContinue: () => {
					musicFactory?.pause?.(false)
				},
				onTransportStop: () => {
					kit?.cancel()
					backingMelody?.stop?.()
					musicFactory?.pause?.(true)
				},
				playMIDIDrum,
				scheduleMIDIInput,
				statusAPI: inputStatusOverlay
			}
			observeMIDIInputs(midiInputOptions)
			midiManager.observe(() => observeMIDIInputs(midiInputOptions))
		}

		// This first tests for functions to exist
		if (!isMIDIRefused && stateMachine.get("midi") && midiManager.available)
		{
			// Settings that change every device, for the MIDI panel to show
			const midiOverrides = {
				isOn: key => Boolean(stateMachine.get(key)),
				turnOff: key => key === 'midiSympathiser' ? toggles.midiSympathiser?.click() : stateMachine.set(key, false)
			}
			try{
				let hasMIDI = await setMIDIControls( midiManager, activeMIDIConnectionClasses, personManager.people, { autoConnect:isMIDIAvailable, clock, overrides:midiOverrides }, setFeedback, inputStatusOverlay )
				if (!hasMIDI && hasNativeElectronMIDI && capabilities.webMIDIAvailable)
				{
					hasMIDI = await setMIDIControls( midiManager, [WebMIDIClass], personManager.people, { autoConnect:true, clock, overrides:midiOverrides }, setFeedback, inputStatusOverlay )
				}
				
				console.info("MIDIManager", {hasMIDI,midiManager})
			
				if (hasMIDI)
				{
					main.classList.add('midi')
				}else{
					main.classList.add('midi','no-instrument')
					setToast("MIDI available<br>Connect a MIDI instrument <strong>and click the button</strong>", 0)
				}
				
			}catch(error){
				console.log("no MIDI!", error)
				main.classList.add('no-midi')
				main.classList.add('midi-unavailable')
				setToast("MIDI unavailable, or no instrument connected<br>"+error, 0)
			}
			advanceProgress("MIDI Located")

		}else if (isMIDIRefused || !stateMachine.get("midi")){

			advanceProgress()
			isMIDIAvailable = false
			main.classList.add('midi-unavailable')

		}else{

			advanceProgress()
			isMIDIAvailable = false
			main.classList.add('midi-unavailable')
			setToast("MIDI is not available in this browser,<br>It'll work better in Brave, Edge or Chrome", 0)
		}
	

		// PAW Integration
		handlePWADataTypes()

		// DOM UI ------------------------------------------------
		if (stateMachine.get("showPiano"))
		{
			// this draws a 2d keyboard on screen at the specified position and dimensions
			musicalKeyboard = new MusicalKeyboard( 500, 120, 8 )
		}
		
		// Add some scales on the side
		// FIXME: Do this per PERSON
		// FIRMEL canvasContext does not align
		const quantiserCanvas = document.createElement("canvas")
		const quantiserCanvasContext = quantiserCanvas.getContext("2d")
		quantiserCanvas.id="quantiser-canvas"
		quantiserCanvas.className = "quantiser-canvas"
		quanitiser = new Quanitiser( quantiserCanvasContext )

		// Add tooltips to buttons if set in options
		if (stateMachine.get("tooltips"))
		{
			// this just adds some visual onscreen tooltips to the buttons specified
			// addToolTips( controlPanel)
			// instead we can disable / enable
			toggleTooltips( stateMachine.get("tooltips") )
		}
		
		// remove loading flag as we now have all of our assets!
		// TODO: create and position the stave?
		// const stave = new Stave( canvasElement, 0, 0, true )
		// adds "video" or "image" to main
		main.classList.add( inputElement.nodeName.toLowerCase() )
		body.classList.toggle( EVENT_STATE_INITIALISING, false)
		

		// Print to console some useful debug data if in debug mode
		if (stateMachine.get("debug"))
		{
			console.info("PhotoSynth 3D - DEBUG")
			console.info(
				"%c ",
				`line-height:44px;padding-block:22px;padding-left:44px;background-repeat:no-repeat;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' fill-rule='evenodd' width='44' height='44' clip-rule='evenodd' viewBox='0 0 3018 2502'%3E%3Cdefs%3E%3C/defs%3E%3Cpath fill='%23000' d='M0 636.628h3017.661v1865.214H.001z'%3E%3C/path%3E%3Cpath fill='%23000' fill-rule='nonzero' d='M3017.65 0H1975.12v636.629h288.113V348.516h754.417V0z'%3E%3C/path%3E%3Cpath fill='%23fff' fill-rule='nonzero' d='M1508.82 2035.531c-257.53 0-466.296-208.78-466.296-466.292 0-257.55 208.767-466.317 466.296-466.317 257.538 0 466.3 208.767 466.3 466.317 0 257.513-208.762 466.292-466.3 466.292m466.3-1398.905V976.15c-128.341-101.05-290.279-161.342-466.3-161.342-416.642 0-754.421 337.767-754.421 754.43 0 416.642 337.779 754.417 754.421 754.417 416.65 0 754.417-337.775 754.417-754.417V636.626H1975.12z'%3E%3C/path%3E%3C/svg%3E")`,
				"PhotoSynth 3D - DEBUG > Dependencies Loaded", loadIndex, loadTotal
			)
			// console.info(
			// 	"%c ",
			// 	`line-height:44px;padding-block:22px;padding-left:44px;background-repeat:no-repeat;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='44' height='44' viewBox='0 0 1024 1024'%3E%3Cpath d='M891.27 380.782H645.133v94.678c0 52.272-42.389 94.678-94.676 94.7-52.29 0-94.662-42.405-94.662-94.678 0-52.288 42.372-94.678 94.662-94.678h94.676V95.127l-.818-.268c-41.648-13.194-84.385-19.784-130.398-19.784C272.604 75.1 77 270.7 77 512s195.6 436.9 436.9 436.9c221.605 0 404.672-164.968 433.094-378.787H701.93l189.34-189.331z' stroke='hsl(30, 6%25, 14%25)' stroke-width='19' fill='hsl(22, 28%25, 87%25)'%3E%3C/path%3E%3C/svg%3E")`,
			// 	"State created", {stateMachine}, "Interface:half loaded... waiting for user response"
			// )
		}

		/**
		 * BEGIN ---------------------------------------------------------
		 */
		const start = async() => {
			
			display.start()

			progressCallback(loadIndex/loadTotal, "Starting playback")

			// Fetch the predictions in a predictable loop as fast as we need
			// NB. the display itself should return duplicate frame if a new frame
			// hasn't occurred yet
			// await fetchPrediction( automaticRepeat,usePredictions )
			clock.setCallback( useTiming )
			await clock.startTimer()
			void networkTiming?.autoJoin?.()?.catch?.(error => console.warn('Network timing auto-join failed', error))

			if (stateMachine.get("debug"))
			{
				console.info(
					"%c ",
					`line-height:44px;padding-block:22px;padding-left:44px;background-repeat:no-repeat;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' fill-rule='evenodd' width='44' height='44' clip-rule='evenodd' viewBox='0 0 3018 2502'%3E%3Cdefs%3E%3C/defs%3E%3Cpath fill='%23000' d='M0 636.628h3017.661v1865.214H.001z'%3E%3C/path%3E%3Cpath fill='%23000' fill-rule='nonzero' d='M3017.65 0H1975.12v636.629h288.113V348.516h754.417V0z'%3E%3C/path%3E%3Cpath fill='%23fff' fill-rule='nonzero' d='M1508.82 2035.531c-257.53 0-466.296-208.78-466.296-466.292 0-257.55 208.767-466.317 466.296-466.317 257.538 0 466.3 208.767 466.3 466.317 0 257.513-208.762 466.292-466.3 466.292m466.3-1398.905V976.15c-128.341-101.05-290.279-161.342-466.3-161.342-416.642 0-754.421 337.767-754.421 754.43 0 416.642 337.779 754.417 754.421 754.417 416.65 0 754.417-337.775 754.417-754.417V636.626H1975.12z'%3E%3C/path%3E%3C/svg%3E")`,
					"PhotoSynth > Ready"
				)
				//console.log("PhotoSYNTH3D STARTING", {options: modelOptions, clock })
				// console.info("App running", {display, predictionLoop, clock})
			}
			
			// there is a background loop waiting for this to be set
			// so that we can show the next app parts  
			isLoading = false

			movement = createMovementSession({
				video:inputElement, state:stateMachine, people:()=>personManager.people, face:switchFaceTracking,
				playing:()=>!document.hidden && !isLoading && !isCameraLoading && display?.animationLoopRunning,
				quality:()=>qualityLevel,
				metrics:(type,ms)=>performanceProfiler.updateMetadata({[type+'RoundTripMs']:ms}),
				muted:()=>stateMachine.get('muted') || musicFactory?.enabled,
				midi:()=>isMIDIEnabled() && stateMachine.get('midiControl'),
				audio:()=>!stateMachine.get('midiOnly'),
				feedback:(note,velocity)=>{
					if (!stateMachine.get('showPiano')) return
					if (velocity) musicalKeyboard?.noteOn(note,velocity)
					else musicalKeyboard?.noteOff(note,0)
				}
			})
			return true
		}
	
		if (!start)
		{
			throw Error("Total failure - Cannot load required files")
		}
		
		return start
	} 

	/**
	 * Bind all gadgets and selectors to actions
	 * @param {Object} settings 
	 * @param {Function} progressCallback 
	 */
	const setupInterfaceUI = (settings, progressCallback) => {
		// icons and details in the markup's options are built here
		enhanceSelects()

		const syncAdvancedModeClass = advancedMode => {
			document.documentElement.classList.toggle("beginner", !advancedMode)
		}

		// you can toggle any checkbox like...
		// toggles.quantise.setAttribute('checked', value)

		// Connect up some latchedtoggles
		toggles.quantise = setToggle( "button-quantise", status =>{
			stateMachine.set( 'quantise', status )
			setFeedback("Quantise " + (stateMachine.get( 'quantise') ? 'Enabled' : 'Disabled'), 0, stateMachine.get( 'quantise') ? 'quantised' : 'unquantised'  )
		}, stateMachine.get( 'quantise') )

		toggles.mouthRepeatRate = setToggle( "button-mouth-repeat-rate", status => {
			stateMachine.set( 'mouthRepeatRate', status )
			personManager.people.forEach(person => person.setOptions({ mouthRepeatRate:status }))
			setFeedback(status ? "Mouth sets repeat speed and volume" : "Mouth sets repeat volume only", 0)
		}, stateMachine.get( 'mouthRepeatRate') === true )

		selects.arpRate = connectSelect('select-arp-rate', option => {
			const rate = normaliseArpeggioRate(option.value)
			stateMachine.set('arpRate', rate, selects.arpRate)
			setFeedback(getArpeggioRateFeedbackMessage(rate), 0, 'arpeggio')
		})
		if (selects.arpRate)
		{
			selects.arpRate.value = getGlobalArpeggioRate()
		}

		toggles.points = setToggle("button-points", status => {
			stateMachine.set('showPoints', status)
			personManager.setPlayerOption('showPoints', status)
			setFeedback(`Points ${status ? 'enabled' : 'disabled'}`, 0, 'points')
		}, stateMachine.get('showPoints'))

		cameraPanel = setupCameraLighting(inputElement, () => peoplePredictions.length, {
			getDevices: () => cameraRuntime.devices.length ? cameraRuntime.devices : fetchVideoCameras(),
			refreshDevices: () => cameraRuntime.refreshDevices ? cameraRuntime.refreshDevices() : fetchVideoCameras(),
			selectCamera: (deviceId, label) => cameraRuntime.selectCamera?.(deviceId, label),
			useMediaFile: file => cameraRuntime.useMediaFile
				? cameraRuntime.useMediaFile(file)
				: setupVideoStream(inputElement, file),
			useMediaUrl: url => cameraRuntime.useMediaUrl
				? cameraRuntime.useMediaUrl(url)
				: setupMediaUrlStream(inputElement, url),
			useDisplayMedia: () => cameraRuntime.useDisplayMedia
				? cameraRuntime.useDisplayMedia()
				: setupDisplayStream(inputElement),
			useLiveCamera: () => cameraRuntime.useLiveCamera?.(),
			getActiveMedia: () => {
				const track = inputElement?.srcObject?.getVideoTracks?.()?.[0] ?? null
				return {
					isUploaded: cameraRuntime.usingUploadedMedia && !cameraRuntime.usingDisplayCapture && !cameraRuntime.usingMediaUrl,
					isDisplayCapture: cameraRuntime.usingDisplayCapture,
					isMediaUrl: cameraRuntime.usingMediaUrl,
					uploadedName: cameraRuntime.uploadedMediaName,
					deviceId: track?.getSettings?.()?.deviceId ?? '',
					label: track?.label ?? '',
					track
				}
			},
			applyTrackConstraints: async constraints => {
				const track = inputElement?.srcObject?.getVideoTracks?.()?.[0]
				if (!track) return null
				await track.applyConstraints(cameraRate.withRate(constraints, track))
				syncDisplayToMedia(inputElement)
				return track.getSettings?.() ?? null
			},
			getFaceModel: () => stateMachine.get('faceModel') || 'auto',
			setFaceModel: mode => stateMachine.set('faceModel', mode),
			onFeedback: message => setFeedback(message, 0, 'camera')
		})
		if (cameraRuntime.devices.length > 0) {
			cameraPanel?.syncDevices?.(cameraRuntime.devices)
		}
		setupMouthDynamicsInterface({
			get:key => stateMachine.get(key),
			set:(key, value) => stateMachine.set(key, value),
			apply:(key, value) => personManager.setPlayerOption(key, value),
			getOpening:() => personManager.people.find(person => person.singing)?.mouthCurvePosition ?? null
		})

		setupHeadMovementInterface({
			get:key => stateMachine.get(key),
			set:(key, value) => stateMachine.set(key, value),
			apply:(key, value) => personManager.setPlayerOption(key, value),
			onFeedback:message => setFeedback(message, 0)
		})
		
		// #button-settings
		toggles.settings = setToggle( "button-settings", status =>{ 
			stateMachine.set( 'showSettings', status )
			setFeedback("Options " + (status ? 'shown' : 'hidden'), 0, 'settings' )
		}, stateMachine.get( 'showSettings') )
		
		/*
		toggles.midiMenu = setToggle( "button-midi-menu", status =>{ 
			// stateMachine.set( 'showSettings', status )
			setToast("MIDI Menu " + (status ? 'enabled' : 'disabled')  )
		}, stateMachine.get( 'showSettings') )
		*/

		// Connect up sone buttons?
		toggles.metronome = setToggle( "button-metronome", status =>{
			stateMachine.set( 'metronome', status )
			setFeedback("Metronome " + (status ? 'enabled' : 'disabled'), 0, status ? 'metronome' : 'silence'  )
			if (status)
			{
				const confirmEnabled = () => kit?.clack({
					...PRESET_METRONOME_CLACK,
					velocity:1,
					octave:1.2,
				})
				if (audioContext?.state === "suspended")
				{
					audioContext.resume().then(confirmEnabled).catch(() => {})
				}else{
					confirmEnabled()
				}
			}
		}, stateMachine.get( 'metronome') )

		toggles.backingTrack = setToggle( "button-percussion", status =>{
			if (status && stateMachine.get('showSettings'))
			{
				toggles.settings?.click()
			}
			const drumkitPreset = stateMachine.get("drumkit")
			const percussionSound = stateMachine.get("percussionSound") ?? (drumkitPreset || "random")
			const percussionPattern = readPercussionPatternSelection(stateMachine.get("percussionPattern") ?? (drumkitPreset || "random"))[0]
			if (percussionSound === "random")
			{
				setRandomDrumTimbres(false)
			}else{
				applyPercussionSoundPreset(percussionSound)
			}
			if (percussionPattern === "random")
			{
				setRandomDrumPattern(false)
			}else{
				applyPercussionPatternPreset(percussionPattern)
			}
			toggleBackgroundPercussion(false)
			// cancel any playing drum sounds immediately
			if (!status) kit?.cancel()
		}, stateMachine.get( 'backingTrack') )

		toggles.midiSympathiser = setToggle( "midi-sympathiser", status => {
			stateMachine.set( 'midiSympathiser', status )
			setMIDINotesSetKeyByDefault(status)
			if (!status)
			{
				personManager.people.forEach(person => {
					stopMIDIInputForPerson(person)
					person.clearMIDIRootNoteOverride?.()
				})
			}
			setFeedback(`MIDI Sympathiser ${status ? 'enabled' : 'disabled'}`, 0, 'midi')
		}, stateMachine.get( 'midiSympathiser') )

		toggles.midiPercussion = setToggle( "button-midi-percussion", status => {
			stateMachine.set( 'midiPercussion', status )
			const enabled = stateMachine.get('midi') && status
			kit?.setMIDIPercussion?.(enabled)

			const updateInstrument = instrument => {
				if (!instrument)
				{
					return
				}
				if (instrument.options)
				{
					instrument.options.midiPercussion = enabled
				}
				instrument.instruments?.forEach(updateInstrument)
			}
			personManager.people.forEach(person => {
				person.setOptions({ midiPercussion:enabled })
				person.instruments?.forEach(updateInstrument)
			})

			setFeedback(`Percussion MIDI ${enabled ? 'enabled' : 'disabled'}`, 0, 'beats')
		}, stateMachine.get( 'midiPercussion') )

		toggles.rapidPercussion = setToggle( "button-rapid-percussion", status => {
			stateMachine.set('rapidPercussion', status)
			drumArranger?.setRapidPercussion?.(status)
			setFeedback(`Rapid percussion ${status ? 'enabled' : 'disabled'}`, 0, 'beats')
		}, stateMachine.get('rapidPercussion') )

		const beatVizModes = new Set(['summary', 'grid', 'vertical', 'clock', 'ripples', 'disabled'])
		const selectedBeatViz = beatVizModes.has(stateMachine.get('beatViz')) ? stateMachine.get('beatViz') : 'summary'
		selects.beatViz = connectSelect('select-beat-viz', option => {
			const mode = beatVizModes.has(option.value) ? option.value : 'summary'
			stateMachine.set('beatViz', mode, selects.beatViz)
			setFeedback(`Percussion display changed to ${optionLabel(option)}`, 0, 'beats')
		})
		if (selects.beatViz) selects.beatViz.value = selectedBeatViz

		const percussionPanningPresetIds = new Set(PERCUSSION_PANNING_PRESETS.map(preset => preset.id))
		const storedPercussionPanning = stateMachine.get('percussionPanning')
		const selectedPercussionPanning = percussionPanningPresetIds.has(storedPercussionPanning)
			? storedPercussionPanning
			: DEFAULT_PERCUSSION_PANNING_PRESET
		selects.percussionPanning = connectSelect('select-percussion-panning', option => {
			const presetId = percussionPanningPresetIds.has(option.value)
				? option.value
				: DEFAULT_PERCUSSION_PANNING_PRESET
			stateMachine.set('percussionPanning', presetId, selects.percussionPanning)
			applyPercussionPanning()
			setFeedback(`Percussion panning changed to ${optionLabel(option)}`, 0, 'beats')
		})
		if (selects.percussionPanning)
		{
			selects.percussionPanning.value = selectedPercussionPanning
			stateMachine.set('percussionPanning', selectedPercussionPanning, selects.percussionPanning)
			applyPercussionPanning()
		}

		toggles.performanceDrums = setToggle( "button-performance-drums", status => {
			stateMachine.set('performanceDrums', status)
			drumArranger?.setPerformanceControl?.(status)
			applyPercussionPanning()

			const updateInstrument = instrument => {
				instrument?.setPerformanceControl?.(status)
				instrument?.instruments?.forEach(updateInstrument)
			}
			personManager.people.forEach(person => {
				person.setOptions({ performanceDrums:status })
				person.instruments?.forEach(updateInstrument)
			})

			setFeedback(`Performance-controlled percussion ${status ? 'enabled' : 'disabled'}`, 0, 'beats')
		}, stateMachine.get('performanceDrums') )

		toggles.spectrogram = setToggle( "button-spectrogram", status =>{
			stateMachine.set( 'spectrogram', status )
			setFeedback("Spectrogram " + (status ? 'enabled' : 'disabled'), 0  )
		}, stateMachine.get( 'spectrogram') )

		setupVisualEffectsMenus({
			state:stateMachine,
			setDiscoMode,
			stopButterchurn:() => butterchurnVisualiser.stop(),
			spectrogramToggle:toggles.spectrogram
		})

		toggles.speak = setToggle( "button-speak", status =>{
			kit.cowbell()
			stateMachine.set( 'speak', status )
			setFeedback("Speaking " + (status ? 'enabled' : 'disabled'), 0  )
		}, stateMachine.get( 'speak') )

		// Synch button
		// draw video onto canvas every frame (transparent doesn't have to be true then)
		toggles.synch = setToggle( "button-sync-video", status =>{
			// I inverted the state for UX
			stateMachine.set( 'synch', !status )
			setFeedback( status ? `Video Frame Synching enabled` : 'disabled Frame Synch', 0 ) 
		}, stateMachine.get( 'synch') )

		toggles.flood = setToggle( "button-flood", status =>{
			stateMachine.set( 'flood', status )
			syncDisplayToMedia( inputElement )
			setFeedback( status ? 'Flood fill enabled' : 'Stage fit enabled', 0 )
		}, stateMachine.get( 'flood') )

		// Clear canvas between frames
		// NB. 	there are 2 modes - video frame copy 
		// 		transparent canvas with video beneath
		toggles.clear = setToggle( "button-clear", status =>{ 
			const flag = stateMachine.toggle( 'clear' )
			setFeedback( flag ? "Hiding video enabled" : 'Hiding video disabled', 0 ) 
		}, stateMachine.get( 'clear') )

		// toggle mute is owned by the volume interface

		// Preserve the keyboard, MIDI and Stream Deck toggle alongside the MTV menu.
		toggles.disco = setToggle("button-disco", status => setDiscoMode(status, false), stateMachine.get('disco'))

		// Overlays ----
		
			// toggleVideoVisiblity( !isVideoVisible() )

		// All person  overlays... should be dropdown?
		// Show / hide the face and stuff
		toggles.overlay = setToggle( "button-overlay", status => { 
			stateMachine.toggle( 'overlays' )
		}, stateMachine.get( 'overlays') )

		// Face meshes
		toggles.masks = setToggle( "button-meshes", status =>{ 
			const flag = stateMachine.toggle( 'masks' )
			personManager.setPlayerOption("drawMask", flag )
		}, stateMachine.get( 'masks') )

		toggles.eyebrows = setToggle( "button-eyebrows", status => {
			const flag = stateMachine.toggle( 'eyebrows' )
			personManager.setPlayerOption("drawEyebrows", flag )
		}, stateMachine.get( 'eyebrows') )

		// show / hide the text
		toggles.text = setToggle( "button-subtitles", status => {
			stateMachine.toggle( 'text' )
		}, stateMachine.get( 'text') )

		toggles.hud = setToggle( "button-hud", status => {
			const hudEnabled = stateMachine.toggle('hud')
			inputStatusOverlay.setEnabled(hudEnabled)
		}, stateMachine.get('hud') )

		if (doc.getElementById("button-stats"))
		{
			toggles.stats = setToggle( "button-stats", status => {
				setStatsEnabled(status)
			}, stateMachine.get('stats') )
		}

		const showOverlayToggle = document.getElementById("button-toggle-overlay")
		if (showOverlayToggle)
		{
			toggles.showOverlay = setToggle( "button-toggle-overlay", status => {
				stateMachine.toggle( 'showOverlay' )
			}, stateMachine.get( 'showOverlay') )
		}

		toggles.automator = setToggle( "button-automate", status =>{
			stateMachine.toggle( 'automationMode' ) 
			setFeedback( status ? 'Demo mode with automation' : 'Freestyle mode', 0 )
		})
	
		toggles.advancedMode = setToggle( "button-toggle-advanced", status =>{
			const advancedMode = stateMachine.toggle( 'advancedMode' ) 
			syncAdvancedModeClass( advancedMode )
			setFeedback( status ? 'Expert mode enabled' : 'Expert mode disabled', 0 )
			loadInstructionSet().catch( error => console.error("Failed to switch instruction mode", error) )
			loadDirectionSet().catch( error => console.error("Failed to switch direction mode", error) )
		})

		syncAdvancedModeClass( stateMachine.get('advancedMode') )
	
		// TODO : Set some up with double functions if held
		// Recording bars by holding...
		// toggles.recordAudio = setToggle( "button-record-audio", 
		toggles.recordAudio = setPressureToggle( 
			"button-record-audio",
			tap =>{ 
				drawMousePressure( 1, stateMachine.get('mouseHoldDuration') )
				toggleRecording( false )
			},
			hold =>{ 
				drawMousePressure( 1, stateMachine.get('mouseHoldDuration') )
				toggleRecording( true )
			},
			holding => drawMousePressure( holding, stateMachine.get('mouseHoldDuration') ),
			false 
		)

		//console.error("toggles", toggles)
		buttons.takePhotograph = setButton( "button-photograph", event => {	
			// TODO: also copy to clipboard?
			// copyCanvasToClipboard()
			appendPhotographElement( display.canvas )
			setFeedback('Photograph taken!', 0 )
			kit.cowbell()
		} )


		// reset to factory defaults
		buttons.resetSettings = setButton( "button-reset", status =>{ 
			stateMachine.reset()
		})

		// Button video loads random instruments for all players at the same time
		buttons.video = setButton( "button-video", status => loadRandomInstrument() )
	
		// buttons.advancedMode = setButton( "button-advanced", status => stateMachine.toggle( 'advancedMode' ) )
		
		
		// change behviours for certain buttons to allow for holding
		// NB. this is *not* good for accessibility as it cannot be 
		// easily duplicated by the keyboard - hence why
		// there are special keyboard modifiers for performing
		// these actions solely with the keyboard. How to instruct the 
		// user about these additional actions is a challenge
		buttons.about = setPressureButton( "link-about", 
			tap => {
				if (kit){
					kit.cowbell()
				}
			},
			hold => {
				// Easter egg
			},
			percentHeld => {}
		)

		// Upload MIDI File! Secret functions
		//const uploadMIDIForm = document.getElementById("midi-file") 
		const uploadFileInput = document.getElementById("midi-upload-input") 

		buttons.uploadMIDI = setButton("button-midi-upload", click => {
			const file = uploadFileInput.files[0]
			userUploadMediaFile( file )
		}, 'click', true)
		
		uploadFileInput.addEventListener( "change", async (e) => {
			const file = uploadFileInput.files[0] 
			userUploadMediaFile( file ).then( d => {

			})
		})

		// allow files to be dragged over the screen
		connectDropZone( userUploadMediaFile )

		// set the master tempo
		// selects.tempo = connectSelect( 'select-tempo', option => {
		// 	const tempo = parseInt( option.innerHTML )
		// 	updateTempo(tempo)
		// 	setBPM(tempo)
		// } )

		// Swap the tracked eyes for one of the playful canvas presets.
		const applyEyePreset = (option, announce=false) => {
			const items = option.value.split(",")
			const eye = convertOptionToObject(items)
			const drawEyes = eye.s > 0

			if (stateMachine.get('eyes') !== drawEyes)
			{
				stateMachine.set('eyes', drawEyes)
			}
			personManager.setPlayerOptions({ 
				drawEyes,
				eyeDesign:option.dataset.eyeDesign || 'round',
				eyeDesign:option.dataset.eyeDesign || 'round',
				scleraRadius:eye.s,
				irisRadius:eye.i,
				pupilRadius:eye.p,
				eyeRatio:eye.a || 1
			})

			if (announce)
			{
				setFeedback(drawEyes ? `${optionLabel(option)} selected` : 'Eye overlays disabled', 0)
			}
		}

		const applyLipPreset = (option, announce=false) => {
			const lipStyle = option.value
			const drawMouth = lipStyle !== 'disabled'
			stateMachine.set('lipStyle', lipStyle)
			stateMachine.set('lips', drawMouth)
			personManager.setPlayerOptions({ lipStyle, drawMouth })
			if (announce) setFeedback(drawMouth ? `${optionLabel(option)} lips selected` : 'Lip overlays disabled', 0)
		}
		selects.lips = connectSelect('select-lips', option => applyLipPreset(option, true))
		if (selects.lips) {
			const savedLipStyle = stateMachine.get('lipStyle')
			const initialLipStyle = savedLipStyle && savedLipStyle !== 'disabled' ? savedLipStyle : stateMachine.get('lips') ? 'music' : 'disabled'
			selects.lips.value = initialLipStyle
			applyLipPreset(selects.lips.selectedOptions[0] ?? selects.lips.options[0])
		}

		selects.eyes = connectSelect('select-eyes', option => applyEyePreset(option, true))
		if (selects.eyes)
		{
			const initialEyeOption = stateMachine.get('eyes')
				? selects.eyes.querySelector('[data-default-eye-preset]')
				: selects.eyes.options[0]
			initialEyeOption.selected = true
			applyEyePreset(initialEyeOption)
		}

		selects.voiceEngine = connectSelect('select-voice-engine', async option => {
			const select = selects.voiceEngine
			if (select.disabled || !instrumentFactory || instrumentFactory.voiceEngineHost.switching) return
			const requestedEngine = option.value
			const status = document.getElementById('voice-engine-status')
			select.disabled = true
			enginePanel?.setSwitching(true)
			status.textContent = 'Loading voice engine for all players…'
			try {
				await Promise.allSettled(personManager.people.map(person => person.ready))
				await instrumentFactory.voiceEngineHost.select(requestedEngine)
				stateMachine.set('voiceEngine', instrumentFactory.voiceEngineHost.engine, select)
				await Promise.all(personManager.people.map(person => person.setupInstrumnentForm({presetName:person.presetName, presetTitle:person.presetTitle})))
				status.textContent = `${optionLabel(option)} applies to all players. Percussion is unchanged.`
			}catch(error){
				select.value = instrumentFactory.voiceEngineHost.engine
				status.textContent = `Could not change engine: ${error.message}`
				setFeedback(status.textContent, 0)
			}finally{ select.disabled = false; enginePanel?.setSwitching(false) }
		})
		if (selects.voiceEngine) {
			selects.voiceEngine.value = instrumentFactory?.voiceEngineHost.engine ?? stateMachine.get('voiceEngine') ?? 'native'
			selects.voiceEngine.disabled = !instrumentFactory
		}
		enginePanel = setupEngineInterface({
			getHost:() => instrumentFactory?.voiceEngineHost,
			getEngine:() => stateMachine.get('voiceEngine'),
			onChanged:settings => stateMachine.set('voiceEngineSettings',JSON.stringify(settings))
		})

		// set the master sound font
		selects.samples = connectSelect( 'select-samples', async (option) => {
			const instrumentPack = option.value
			personManager.setPlayerOptions({ instrumentPack })
			const instrument = await reloadInstrument()
			stateMachine.set( 'instrumentPack', instrumentPack, selects.samples )
			//console.log("Loaded sounds",{instrumentPack, instrument}, personManager.getPerson(0).options.instrumentPack )
		} )

		const getSelectedKeyScaleLabel = () => optionLabel(selects.keyScale?.options[selects.keyScale.selectedIndex]) || stateMachine.get('keyScale')
		const getSelectedKeyLabel = () => optionLabel(selects.key?.options[selects.key.selectedIndex]) || normaliseKeyName(stateMachine.get('key'))

		selects.key = connectSelect( 'select-key', option => {
			if (option.value === "free-range")
			{
				stateMachine.set( 'harmonyMode', "free-range" )
				setFeedback( 'Free Range selected. Notes and chords are no longer restricted to one shared key: each played note can become its own chord root, so every player can move independently through the full chromatic range.', 0 )
				return
			}

			stateMachine.set( 'harmonyMode', "global-key" )
			stateMachine.set( 'key', option.value, selects.key )
			setFeedback( `Key selected: ${optionLabel(option)} ${getSelectedKeyScaleLabel()}. All players will use this shared key.`, 0 )
		} )
		selects.key.value = stateMachine.get('harmonyMode') === "free-range" ?
			"free-range" :
			normaliseKeyName(getPitchClassForKey(stateMachine.get('key')))

		selects.keyScale = connectSelect( 'select-key-scale', option => {
			stateMachine.set( 'keyScale', option.value, selects.keyScale )
			if (stateMachine.get('harmonyMode') === "free-range")
			{
				setFeedback( `Mode set to ${optionLabel(option)}`, 0 )
				return
			}
			stateMachine.set( 'harmonyMode', "global-key" )
			setFeedback( `Key selected: ${getSelectedKeyLabel()} ${optionLabel(option)}. All players will use this shared key.`, 0 )
		} )
		selects.keyScale.value = stateMachine.get('keyScale')
		updateKeyScaleControlVisibility()

		selects.palette = connectSelect( 'select-palette', option => {
			const items = option.value.split(",")
			const palette = convertOptionToObject(items)
			
			personManager.setPlayerOptions({
				saturation:palette.s,
				luminosity:palette.l,
			})
		})

		// connect the reverb selector to the reverb chooser
		// a new space starts from its natural decay length
		selects.reverbs = connectReverbControls(option => enginePanel.change({reverbSpace:option.value, reverbLength:getReverbSpace(option.value).length}), {
			onPopulated:() => enginePanel.refresh()
		})
		
		
		selects.subdivisions = connectSelect('select-subdivisions', option => {
			const subdivisions = Number(option.value)
			display?.setGeometrySubdivisions(subdivisions)
			stateMachine.set('divisions', subdivisions)
			setFeedback(`Subdivisions: ${optionLabel(option)}`, 0)
		})
		if (selects.subdivisions)
		{
			const savedSubdivisions = Number(stateMachine.get('divisions') ?? 0)
			const subdivisions = Number.isFinite(savedSubdivisions) ? Math.max(0, Math.floor(savedSubdivisions)) : 0
			// Preserve existing URL settings beyond the standard density choices.
			if (!Array.from(selects.subdivisions.options).some(option => Number(option.value) === subdivisions))
			{
				selects.subdivisions.add(new Option(`${subdivisions} subdivisions`, String(subdivisions)))
			}
			selects.subdivisions.value = String(subdivisions)
		}

		// allow display type to be changed on the hoof via toggle
		selects.displays = connectSelect( 'select-display', async(option) => {
			if (option && option.value)
			{
				try{
					const displayType = option.value
					const newDisplay = await switchDisplay( displayType, predictionLoop )
					console.error("Switching display", newDisplay, option.value, {option} )
					display = newDisplay
				}catch(error){
					console.error("Display Issue! Could not initiate display", error)
					display = await switchDisplay(DISPLAY_TYPES.DISPLAY_CANVAS_2D, predictionLoop)
					notifyDisplayFallback(option.value, display.type)
				}
				
			}else{
				console.error("Display request ignored", option, option.previousSibling )
			}
		})
		const compositeSelect = document.getElementById('select-composite-displays')
		lookingGlassPanel = setupLookingGlassPanel({ getDisplay: () => display })
		connectSelect('select-composite-layout', option => {
			stateMachine.set('compositeLayout', option.value)
			if (displayManager.type === DISPLAY_TYPES.DISPLAY_COMPOSITE) display?.setLayout(option.value)
		})
		compositeSelect?.addEventListener('change', async () => {
			const types = Array.from(compositeSelect.selectedOptions, option => option.value)
			stateMachine.set('compositeDisplays', types)
			if (displayManager.type !== DISPLAY_TYPES.DISPLAY_COMPOSITE) return
			try {
				display = await switchDisplay(DISPLAY_TYPES.DISPLAY_COMPOSITE, predictionLoop)
			} catch (error) {
				console.error('Composite could not start', error)
				display = await switchDisplay(DISPLAY_TYPES.DISPLAY_CANVAS_2D, predictionLoop)
				notifyDisplayFallback(DISPLAY_TYPES.DISPLAY_COMPOSITE, display.type)
			}
		})

		// Track mouse coords on canvas for use with mouse cursor thingy
		watchMouseCoords( document.getElementById('control-panel'), coords =>{
			//console.log("Canvas Mouse",coords)
		} )
	}

	let preloadedInstrumentListPromise = null
	const preselectedPresets = new Map()

	const isValidPresetValue = value => (Number.isInteger(value) && value >= 0 && value < 128) || (typeof value === 'string' && value.trim() !== '')

	const resolveInitialPresetForPlayer = (index) => {
		const storageKey = `p-${index + 1}`
		const queryPersonOptions = Person.getQueryOptions(
			stateMachine.asObject,
			Person.getQueryPrefixes(index)
		)
		const savedOptions = store.has(storageKey) ? store.getItem(storageKey) : {}
		const personMeta = stateMachine.get(storageKey)
		const parsedMeta = personMeta ? Person.parseDataExport(personMeta) : null
		const metaPreset = parsedMeta && Number.isInteger(parsedMeta.preset) && parsedMeta.preset >= 0 && parsedMeta.preset < 128
			? parsedMeta.preset
			: undefined
		const specifiedPreset = [queryPersonOptions.defaultPreset, metaPreset, savedOptions?.defaultPreset]
			.find(isValidPresetValue)
		if (specifiedPreset !== undefined)
		{
			return specifiedPreset
		}
		if (!preselectedPresets.has(index))
		{
			preselectedPresets.set(index, getRandomPresetForPerson(index))
		}
		return preselectedPresets.get(index)
	}

	const preloadInstrumentList = listURIorJSON => {
		if (typeof listURIorJSON === "string")
		{
			if (listURIorJSON.charAt(0) === "[")
			{
				return Promise.resolve(JSON.parse(listURIorJSON))
			}
			return fetchJSON(listURIorJSON)
		}
		if (Array.isArray(listURIorJSON))
		{
			return Promise.resolve(listURIorJSON)
		}
		return Promise.resolve(listURIorJSON)
	}

	/**
	 * load : load the files required for this app (Part 1: pre-click preload)
	 * @param {Object} settings Configuration object
	 * @param {Function} progressCallback optional method to call on load progress
	 * @returns {Promise<Function>} ML predictor function
	 */
	const loadApplication = async (settings, progressCallback) => {

		const trackFace = Boolean(stateMachine.get("trackFace"))

		// Part 1 parallel tasks: WebGPU probe + ML model (+ WASM/GPU init), instructions, directions,
		// instrument list prefetch, instrument classes/wavetables, display module/WebGPU pre-warm, and UI assembly.
		let completedSteps = 0
		const totalSteps = 6 + (trackFace ? 1 : 0)
		const advanceProgress = message => {
			completedSteps = Math.min(totalSteps, completedSteps + 1)
			progressCallback(completedSteps / totalSteps, message)
		}

		progressCallback(0, "Loading Brains")

		// Kick off all pre-click async work concurrently on frame 0 so the WebGPU probe,
		// WASM/model loading, JSON fetches, and display pre-warming overlap with DOM setup.
		const elementToAnalyse = inputElement
		const faceModelPromise = (async () => {
			const modelTypes = []
			// Movement workers start separately once player slots are ready.
			if (trackFace)
			{
				// ?faceModel=gpu runs LiteRT on WebGPU, ?faceModel=mediapipe runs MediaPipe,
				// and the default (auto) uses LiteRT when this machine has a hardware GPU
				const faceModel = stateMachine.get("faceModel")
				const faceModelType = await resolveFaceModelType(faceModel)
				console.info(`Face tracking engine: ${faceModelType === "face-gpu" ? "LiteRT on WebGPU" : "MediaPipe"} (faceModel=${faceModel || "auto"})`)
				modelTypes.push(faceModelType)
			}
			const predictors = await loadMLModels( modelTypes, ( progress, modelType ) => {
				advanceProgress("Loaded Tracking Model " + modelType)
			})
			const loadFaceModel = predictors.face
			if (!loadFaceModel) return null
			const faceModel = await loadFaceModel( elementToAnalyse, settings, (modelProgress, modelMessage) => {
				progressCallback(Math.min(0.95, Math.max(completedSteps / totalSteps, modelProgress)), modelMessage)
			})
			advanceProgress("Loaded Brains")
			return faceModel
		})().catch(error=>{
			if (!stateMachine.get('trackHands') && !stateMachine.get('trackBody')) throw error
			console.warn('Face tracker unavailable, continuing with movement controls',error)
			stateMachine.set('trackFace',false)
			setToast('Face tracking unavailable. Other movement controls are still enabled.')
			return null
		})

		const instructionsPromise = loadInstructionSet( language ).then(result => {
			advanceProgress("Instructions Available")
			return result
		})
		const directionsPromise = loadDirectionSet( language ).then(result => {
			advanceProgress("Directions Available")
			return result
		})

		preloadedInstrumentListPromise = preloadInstrumentList(instrumentListURIorObject)
			.catch(() => instrumentListURIorObject)
			.then(list => {
				advanceProgress("Instruments Preloaded")
				return list
			})

		const requestedDisplayType = stateMachine.get('display') ?? DISPLAY_TYPES.DISPLAY_CANVAS_2D
		const displayPreloadPromise = loadDisplayClass(requestedDisplayType).catch(() => null)

		const voiceEngine = stateMachine.get('voiceEngine')
		const instrumentClassesPreloadPromise = preloadInstrumentClasses(voiceEngine)
			.catch(error => {
				console.warn("Instrument class preload failed", error)
				return null
			})
			.then(result => {
				advanceProgress("Instruments Available")
				return result
			})

		// Background-load the initial player's SoundFont preset during Part 1 and
		// while the user picks players, without delaying the player picker.
		if ((!voiceEngine || voiceEngine === 'native') && !stateMachine.get("loadMIDIPerformance"))
		{
			const instrumentPack = stateMachine.get('instrumentPack')
			if (instrumentPack)
			{
				const initialPlayers = Math.max(1, Number.parseInt(stateMachine.get('players'), 10) || 1)
				const selectedEnsemblePresetId = stateMachine.get("ensemblePreset") ?? "default"
				const preloadPlayers = ensembleInstruments => {
					for (let i = 0; i < initialPlayers; ++i)
					{
						if (ensembleInstruments?.length && !preselectedPresets.has(i))
						{
							preselectedPresets.set(i, ensembleInstruments[i % ensembleInstruments.length])
						}
						const preset = resolveInitialPresetForPlayer(i)
						preloadSoundFontPreset(preset, instrumentPack).catch(error => {
							console.warn("Background instrument preload failed", error)
						})
					}
				}
				if (selectedEnsemblePresetId && selectedEnsemblePresetId !== "default")
				{
					loadEnsembleInstrumentPresets()
						.then(presets => {
							const preset = presets.find(item => item.id === selectedEnsemblePresetId)
							preloadPlayers(preset ? getEnsemblePresetInstruments(preset, initialPlayers) : null)
						})
						.catch(() => preloadPlayers(null))
				}
				else
				{
					preloadPlayers(null)
				}
			}
		}

		// Synchronous UI & state assembly runs while async fetches/WASM compile in parallel.
		setupInterface( stateMachine )
		setupRecordings()
		setupInterfaceUI( settings, progressCallback )
		setupMIDICC({ stateMachine })
		setupCommandPalette()
		setupSettingsScreen()
		setupControlsList()
		setupControlGrid()
		sessionUI = setupSessionRecordingUI(sessionController, reportSessionRecordingError, doc, inputStatusOverlay)

		// UI:THEME -------------------------------------------------------
		const theme = stateMachine.get("theme") ?? getThemeFromReferer(referer)
		setTheme(theme)
		// seasonal edition such as Christmas: body class and falling snow
		setupCelebration(stateMachine.get("celebration"))
		// Let It Snow also drops flakes over the picture
		setupMTVSnow(stateMachine)
		appearanceControls?.refresh()

		colourBrand = fetchBrandColour()
		createQRCodeFromURL(getShareableStateURL()).then( qr => {
			// console.info("URL for QRCode", {qr, href:getShareableStateURL()})
		})

		// The overlay canvas is reserved for text, emoji, and note labels with dirty-rect clearing.
		visualiserManager = null

		// Restore any saved settings from URL/storage onto the UI controls
		stateMachine.refresh()
		advanceProgress("Assembled!")

		const [faceModel] = await Promise.all([
			faceModelPromise,
			instructionsPromise,
			directionsPromise,
			preloadedInstrumentListPromise,
			instrumentClassesPreloadPromise,
			displayPreloadPromise,
		])

		return faceModel
	}

	// We avoid setting feedback until part 2 of loading...
	//setFeedback("Initialising...<br> Please wait")
	loadProgressMediator(0, "Loading... Please wait")

	const loadSharing = async () => {
		try{
			// load the share menu :)
			const sharer = await import('share-menu')
			body.classList.add("sharing-enabled")
			// const dialogShare = document.getElementById("dialog-share")
			// dialogShare.showModal()
			// dialog.hidden = false
			return true

		}catch(error){
			// disable the share menu...
			body.classList.add("sharing-disabled")
			return false
		}
	}
	
	/**
	 * loadExtras : load uneccessary files used later in this app
	 */
	let extrasLoaded = false
	const loadExtras = async ()=> {
		if (!extrasLoaded)
		{
			await loadSharing()
			extrasLoaded = true
		}
	}


	// Loops until loaded...
	const loadingLoop = async () => {
		// console.log("loading", {isLoading, userLocated: isPersonLocatable, isCameraLoading})
		if ( isLoading )
		{ 
			requestAnimationFrame( loadingLoop ) 
		}else{

			if (ultimateFailure)
			{
				hideLoading()
				body.classList.add("failure")
				// LOAD CANCELLED FATAL ERROR
			}else{
				onLoaded()
			}
		}
	}

	/**
	 * looking for a face to figure out...
	 * wait for the user - show some visual cues via classes
	 * change this depending on whether a face is detected
	 * just wait until a user is found - this is subroutine that causes
	 * no music or SPECIAL effects but can be used to guide the users
	 */
	const lookForUser = () => {
		const SEARCHING_FOR_USERS_CLASS = "searching-for-user"
		const waitForUser = () => {
			if (!stateMachine.get('trackFace') && !movement?.enabled)
			{
				body.classList.remove(SEARCHING_FOR_USERS_CLASS)
				return
			}
			if (!isPersonLocatable && !quantityOfActivePlayers)
			{
				requestAnimationFrame( waitForUser ) 

			}else{

				// change this depending on whether a face is detected
				speak(movement?.enabled ? 'Movement detected. Ready to play!' : "Hello! Open your mouth to begin!")
				body.classList.toggle(SEARCHING_FOR_USERS_CLASS, false)
				return personManager.getActivePerson()
			}	
		}
		
		body.classList.toggle(SEARCHING_FOR_USERS_CLASS, true)
		waitForUser()
	}
		
	// EVENTS =================================================================

	/**
	 * Loading COMPLETED
	 */
	const onLoaded = async () => {
		const quantityOfPlayers = stateMachine.get("players")

		// prevent state changes from scrolling the page
		stateMachine.preventAutoScrolling()

		// Ensure every player and their instrument is ready before revealing the app.
		// One Person's failure is already reported and must not stop the others.
		const peopleLoading = []
		for (let i=0; i<quantityOfPlayers; ++i)
		{
			const existingPerson = personManager?.people?.[i]
			const person = existingPerson?.ready ? existingPerson : createPerson(i, EYE_COLOURS[i % EYE_COLOURS.length])
			peopleLoading.push(person.ready)
			// console.assert( !debug, i, "Person created", person)
		}
		await Promise.allSettled(peopleLoading)

		// Ensembles name the shared room every player sends to; false leaves it dry
		const applyEnsembleRoom = async ({ reverb }={}) => {
			if (reverb === undefined) return
			await enginePanel?.change(reverb ? { roomSpace:reverb.space, roomMix:reverb.mix } : { roomMix:0 })
		}
		// Restoring at startup keeps manual changes made since the ensemble was
		// picked: tempo, key, percussion choices and the room are saved settings
		// (the saved pattern and sound are reloaded below), so only the unsaved
		// drum kit comes from the preset
		const restorableEnsembleOptions = ({ id, percussion }) => ({ id, percussion:percussion?.kit && { kit:percussion.kit } })
		// A page that starts on an ensemble, such as a celebration, has no saved room
		// yet: until the engine settings have been changed the ensemble's room is used,
		// so the church choir is not heard dry on the first visit
		const hasSavedRoom = () => stateMachine.get("voiceEngineSettings") !== defaultOptions.voiceEngineSettings
		try {
			const ensemblePresetAPI = await setupEnsemblePresetPanel(personManager.people, {
				celebration:stateMachine.get("celebration"),
				applyOptions:async (preset, { restore }={}) => {
					if (restore)
					{
						applyEnsemblePresetOptions(restorableEnsembleOptions(preset))
						return hasSavedRoom() ? undefined : applyEnsembleRoom(preset)
					}
					applyEnsemblePresetOptions(preset)
					await applyEnsembleRoom(preset)
					musicFactory?.selectPreset(preset)
				},
				onSelected:preset => {
					stateMachine.set("ensemblePreset", preset.id)
				},
				onApplied:preset => setFeedback(`${preset.title} loaded`, 0, "instrument")
			})

			if (ensemblePresetAPI)
			{
				const selectedPresetId = stateMachine.get("ensemblePreset") ?? "default"
				if (selectedPresetId !== "default")
				{
					await ensemblePresetAPI.applyPresetById(selectedPresetId, { restore:true })
				}
			}
		} catch (error) {
			console.error("Failed to initialise ensemble presets", error)
		}

		body.classList.toggle("loading", false)
		body.classList.toggle("loaded", true)
		main.setAttribute("aria-busy", false)
		loadProgressMediator(1, "Ready!", true)

		// Live camera capture lets audio start without a click. Failing that,
		// the first gesture does it: face-only players may never press anything.
		resumeAudio()
		if (audioContext?.state !== 'running')
		{
			const unlockAudio = () => {
				document.removeEventListener('pointerdown', unlockAudio, true)
				document.removeEventListener('keydown', unlockAudio, true)
				resumeAudio()
			}
			document.addEventListener('pointerdown', unlockAudio, true)
			document.addEventListener('keydown', unlockAudio, true)
		}

		const selectedDrumkitPreset = stateMachine.get("drumkit") ?? ""
		const selectedPercussionPattern = readPercussionPatternSelection(stateMachine.get("percussionPattern") ?? (selectedDrumkitPreset || "random"))[0]
		const selectedPercussionSound = stateMachine.get("percussionSound") ?? (selectedDrumkitPreset || "random")
		const createPercussionGroups = (selectedValue, randomValue="") => {
			const groups = [{ group:"Random", items:[{ value:randomValue, label:"Random", selected:selectedValue === randomValue }] }]
			const groupsByName = new Map()
			for (const preset of PERCUSSION_PRESETS)
			{
				const groupName = preset.group ?? "Other"
				let group = groupsByName.get(groupName)
				if (!group)
				{
					group = { group:groupName, items:[] }
					groupsByName.set(groupName, group)
					groups.push(group)
				}
				group.items.push({ value:preset.id, label:preset.title, selected:selectedValue === preset.id })
			}
			return groups
		}

		populateSelect("select-percussion-preset", createPercussionGroups(selectedDrumkitPreset))
		populateSelect("select-percussion-pattern", createPercussionGroups(selectedPercussionPattern, "random"))
		populateSelect("select-percussion-sound", [
			{ group:"Random", items:[{ value:"random", label:"Random", selected:selectedPercussionSound === "random" }] },
			...PERCUSSION_SOUND_PRESET_GROUPS
				.filter(group => group.presets.length > 0)
				.map(group => ({
					group:group.group,
					items:group.presets.map(preset => ({
						value:preset.id,
						label:preset.title,
						selected:selectedPercussionSound === preset.id
					}))
				}))
		])

		const selectPercussionPattern = (presetName, notify=true) => {
			if (presetName === "random")
			{
				setRandomDrumPattern(false)
				if (notify) setFeedback("Random percussion pattern loaded", 0, "beats")
				return null
			}
			const preset = applyPercussionPatternPreset(presetName)
			if (preset && notify) setFeedback(`${preset.title} percussion pattern loaded`, 0, "beats")
			return preset
		}

		const selectPercussionSound = (presetName, notify=true) => {
			if (presetName === "random")
			{
				setRandomDrumTimbres(false)
				if (notify) setFeedback("Random percussion sound loaded", 0, "beats")
				return null
			}
			const preset = applyPercussionSoundPreset(presetName)
			if (preset && notify) setFeedback(`${preset.title} percussion sound loaded`, 0, "beats")
			return preset
		}

		selects.percussionPattern = connectSelect("select-percussion-pattern", option => {
			const presetName = option.value
			stateMachine.set("percussionPattern", presetName, selects.percussionPattern)
			selectPercussionPattern(presetName)
		})
		selects.percussionSound = connectSelect("select-percussion-sound", option => {
			const presetName = option.value
			stateMachine.set("percussionSound", presetName, selects.percussionSound)
			selectPercussionSound(presetName)
		})
		if (selects.percussionPattern) selects.percussionPattern.value = selectedPercussionPattern
		if (selects.percussionSound) selects.percussionSound.value = selectedPercussionSound

		buttons.randomisePercussion = setButton("button-randomise-percussion", () => {
			stateMachine.set("drumkit", "", selects.drumkit)
			stateMachine.set("percussionPattern", "random", selects.percussionPattern)
			stateMachine.set("percussionSound", "random", selects.percussionSound)
			if (selects.drumkit) selects.drumkit.value = ""
			if (selects.percussionPattern) selects.percussionPattern.value = "random"
			if (selects.percussionSound) selects.percussionSound.value = "random"
			setRandomDrumPattern(false)
			setRandomDrumTimbres(false)
			setFeedback("All percussion sounds and patterns randomised", 0, "beats")
		}, "click")

		selects.drumkit = connectSelect("select-percussion-preset", option => {
			const presetName = option.value
			stateMachine.set("drumkit", presetName, selects.drumkit)
			const dependentPresetName = presetName || "random"
			stateMachine.set("percussionPattern", dependentPresetName, selects.percussionPattern)
			stateMachine.set("percussionSound", dependentPresetName, selects.percussionSound)
			if (selects.percussionPattern) selects.percussionPattern.value = dependentPresetName
			if (selects.percussionSound) selects.percussionSound.value = dependentPresetName
			if (!presetName)
			{
				selectPercussionPattern("random", false)
				selectPercussionSound("random", false)
				setFeedback("Random percussion preset loaded; pattern and sound updated", 0, "beats")
				return
			}

			const preset = applyPercussionPreset(presetName)
			if (preset)
			{
				setFeedback(`${preset.title} percussion preset loaded; pattern and sound updated`, 0, "beats")
			}
		})
		if (selects.drumkit)
		{
			selects.drumkit.value = selectedDrumkitPreset
		}
		if (selectedDrumkitPreset)
		{
			const preset = getPercussionPreset(selectedDrumkitPreset)
			if (!preset)
			{
				console.warn(`Unknown percussion preset: ${selectedDrumkitPreset}`)
				stateMachine.set("drumkit", "", selects.drumkit)
				if (selects.drumkit)
				{
					selects.drumkit.value = ""
				}
			}
		}

		if (selectedPercussionPattern === "random")
		{
			selectPercussionPattern("random", false)
		}else if (!selectPercussionPattern(selectedPercussionPattern, false)){
			console.warn(`Unknown percussion pattern: ${selectedPercussionPattern}`)
			stateMachine.set("percussionPattern", "random", selects.percussionPattern)
			if (selects.percussionPattern) selects.percussionPattern.value = "random"
			selectPercussionPattern("random", false)
		}

		if (selectedPercussionSound === "random")
		{
			selectPercussionSound("random", false)
		}else if (!selectPercussionSound(selectedPercussionSound, false)){
			console.warn(`Unknown percussion sound: ${selectedPercussionSound}`)
			stateMachine.set("percussionSound", "random", selects.percussionSound)
			if (selects.percussionSound) selects.percussionSound.value = "random"
			selectPercussionSound("random", false)
		}
		
		initialiseMusicFactory()

		// as we are now "full screen" the positions of the tooltips needs
		// to be recaulated so we do them all here
		updateTooltipPositions()
		observeWeblink()
		notifyObserversThatWeblinkIsAvailable()
		
		if (stateMachine.get('trackFace') || movement?.enabled) speak("Welcome, Now looking for a human friend")

		// wait here until a user shows their face...
		const user = await lookForUser()

		const singleton = constructPublicClass( { 
			user,
			quantityOfActivePeople,
			
			configurePerson:personManager.configurePerson,

			language, 
			stateMachine,
			getState:(key)=>stateMachine.get(key),
			setState:(key,data)=>stateMachine.set(key,data),

			setUpdateCallback:(callback) => callbackUpdate = callback,
			setFeedback,
			setInputStatus: inputStatusOverlay.setDeviceStatus,
			clearInputStatus: inputStatusOverlay.clearDeviceStatus,
			pulseInputStatus: inputStatusOverlay.pulseDeviceStatus,
			kit,

			addEventListener:addListener,
			
			changeDrumPattern, setRandomDrumPattern, setRandomDrumTimbres,
			playPercussionPart, setPercussionInput, releasePercussionInputs,
			addDrumPartListener, notifyDrumPart, toggleBackgroundPercussion,
		
			midiPerformance,

			cameraPan,

			personManager,
			isUserActive:()=>isUserActive,
			isLoading:()=>isLoading,
			isSlave:()=>isBroadcastSlave,
			setAsSlave:(value=true)=>isBroadcastSlave = value,
			setBroadCaster,

			options:stateMachine.asObject, 
			...applicationMetrics,
			setAutomator,
			setDiscoMode,toggleDiscoMode,
		
			clock,
			setBPM,

			resumeAudio,
			getVolume, setVolume:setMasterVolume, 
			getMasterMixdown,
			getSampleOutput: () => sampleOutput,
			getAudioContext: () => audioContext,
			loadAudioSample: loadAudio,
			playAudioSample: playTrack,
			keyboardSampleAssignments: getCelebrationKeyboardSamples(stateMachine.get("celebration"), KEYBOARD_SAMPLE_ASSIGNMENTS),
			startSessionRecording,
			stopSessionRecording,
			startMediaRecording:sessionController.startMedia,
			stopMediaRecording:sessionController.stopMedia,
			exportSessionMIDI,
			loadInstruments: loadInstrumentPreset,
			loadRandomInstrument, previousInstrument, nextInstrument,
			toggleRecording,
			toggleFullScreen 
		} )
		// Picade Max is a self-contained two-player instrument. It must still be
		// discoverable when the optional generic gamepad feature is disabled.
		console.info('[Picade Max] starting Picade interface from main interface singleton', {
			expectedPlayers: PICADE_MAX_PLAYER_COUNT,
			genericGamepadEnabled: stateMachine.get("gamePad") !== false,
		})
		addPicadeMaxEvents(singleton)
		
		// finish promising with some public method to access
		resolve( singleton )
		
		// dispatchEvent(LOADING, {complete:true}, false)
		dispatchEvent(EVENT_STATE_LOADED, {available:true} )
	}

	/**
	 * 
	 * @param {MIDITrack} midiTrack 
	 */
	 const onMIDIPerformanceAvailable = (midiTrack) => {
		const matchingCommands = midiTrack.getMatchingCommands(["noteOn","noteOff","programChange"]) 
		if (matchingCommands && matchingCommands.length)
		{
			savedPerformance = matchingCommands
			// console.log("onMIDIPerformanceAvailable", midiTrack, matchingCommands )
			// console.log("onMIDIPeconstrformanceAvailable", midiTrack.toString(), midiTrack.toString() )
		}

		const midiFile = createMIDIFileFromTrack( midiTrack, clock.BPM )
		saveMIDIFile( midiFile, "./local.mid")
	}


	// ---------------------------------------------------------

	/**
	 * get player quantity and mouse event in one click
	 * @param {Number} showHelpTextAfter 
	 * @returns 
	 */
	const showPlayerSelectionScreen = async ( showHelpTextAfter=60000 ) => {
		let timeOut 
		let picadeSerialPairing = null
		const requestPicadeSerialFromQuantityOfPeople = () => {
			console.groupCollapsed?.('[Picade Max] quantityOfPeople click serial pairing')
			const visiblePicade = hasVisiblePicadeMaxGamepad()
			console.info('[Picade Max] serial pairing gate', { visiblePicade, alreadyRequesting: Boolean(picadeSerialPairing) })
			if (picadeSerialPairing || !visiblePicade) {
				console.warn('[Picade Max] serial pairing skipped from quantityOfPeople click', { visiblePicade, alreadyRequesting: Boolean(picadeSerialPairing) })
				console.groupEnd?.()
				return
			}
			picadeSerialPairing = requestPicadeSerialPortFromUserGesture()
				.then(result => {
					console.info('[Picade Max] serial pairing result', result)
					if (result.status === 'unavailable') return
					const detail = result.status === 'paired'
						? 'Picade Plasma lights already paired'
						: 'Picade Plasma lights paired'
					inputStatusOverlay.setDeviceStatus('picade-max', {
						type: 'picade',
						label: 'Picade Max PCB',
						detail,
						connected: true,
						active: true,
						ttl: 1200,
					})
				})
				.catch(error => {
					if (error?.name === 'NotFoundError') return
					console.warn('Unable to pair Picade Plasma lights from player selector', error)
				})
				.finally(() => {
					picadeSerialPairing = null
					console.groupEnd?.()
				})
		}
		/*
		// preload completed and now we show the ui
		// for selecting regular or multi-face mode!
		let timeOut = setTimeout(()=>{
			setFeedback( "Please select how many players you want to play" )
			timeOut = setTimeout(()=>setFeedback( "by clicking either button" ), 15000 )
		}, showHelpTextAfter )

		// clear any ongoing help fields
		setFeedback("",0,'hide')
		setToast("")
		*/

		hideLoading()

		const results = await showPlayerSelector(modelOptions, stateMachine, {
			onQuantityOfPeople: requestPicadeSerialFromQuantityOfPeople,
		})
	
		clearInterval( timeOut )
		setToast( "" )

		requestAnimationFrame( showLoading )
		
		return results
	}

	/**
	 * Quit the app and save any settings locally
	 */
	const quit = () => {
		const playDuration = Date.now() - timeInitialised
		// try and locally store any changes to the interface and settings
		const saveSession = Object.assign({}, applicationMetrics, {
			lastTime:timeInitialised,
			count:(applicationMetrics.count??0)+1,
			duration:(applicationMetrics.duration??0)+playDuration
		})
		store.setItem('meta', saveSession)
		
		killMIDI()

		trackExit && trackExit()
		setToast("Goodbye!")
		setFeedback("<strong>I hope you had fun! Come back soon!</strong>", 0)
	}

	// ---------------------------------------------------------
	// BEGIN APP HERE!
	// ---------------------------------------------------------
	
	// console.log("PhotoSYNTH3D Waiting to select player...", {options} )

	// NB. To allow this to happen at the same time...
	// we show selection screen while stuff loads in background
	let havePlayersBeenSelected = false
	showPlayerSelectionScreen().then( results =>{ 
		havePlayersBeenSelected = true 
		const { advancedMode, automationMode, players } = results
		const quantityOfPlayers = parseInt(players) 
		//console.warn("Selection completed",{ players, advancedMode, automationMode } )
		
		useAutomator = results.automationMode ?? false

		stateMachine.set("players", quantityOfPlayers )
		stateMachine.set("advancedMode", results.advancedMode  ?? false )
		stateMachine.set("musicFactory", results.musicFactory ?? false )
		stateMachine.set("automationMode", automationMode )
		loadInstructionSet().catch( error => console.error("Failed to refresh instructions after mode selection", error) )
		loadDirectionSet().catch( error => console.error("Failed to refresh directions after mode selection", error) )
	})

	//console.warn("Loading machine learning models with options", modelOptions)
	
	// now load dependencies and show progress at the SAME time
	const predictor = loadApplication(modelOptions, (progress, message) => {

		//console.log("Interface:load -> onLoadProgress", {progress, message })

		loadProgressMediator(progress / 2, message)

	}).then( async fetchPrediction =>{ 
	
		loadProgressMediator(0.45, "Models available", true)

		// we can sneakily back ground load in some data
		// whilst the user hits the button!
		requestAnimationFrame( loadExtras )
		// body.classList.toggle("loading", false)

		// console.info("State created", {stateMachine, ui}, "Interface:half loaded... waiting for user response" )

		loadProgressMediator(0.5, "Time to pick players!", false)

		// attempt to get player quantity and mouse event in one
		// wait here until havePlayersBeenSelected = true
		await ( new Promise( resolve =>{
			const wait = a => {
				//console.log("waiting for havePlayersBeenSelected", havePlayersBeenSelected)
				if (havePlayersBeenSelected)
				{
					// console.log( "Interface:Players selected"  )
					loadProgressMediator( 0.5, "Players Selected", false)
					resolve(true)
				} else{
					// TODO: Throw in some zzz animations
					requestAnimationFrame( wait )	
				} 
			}
			wait()
		}) ) 
		
		// now we can update some of the options in the ML model
		// as the models have loaded already at this point...
		const selectedPlayers = stateMachine.get('players')
		const needsModelReconfigure = selectedPlayers !== modelOptions.numFaces
		modelOptions.maxFaces = modelOptions.numFaces = selectedPlayers
		if (needsModelReconfigure)
		{
			// MediaPipe and GPU face tracking each provide their own setter
			await fetchPrediction?.setOptions?.(modelOptions)
		}
		// console.info("Players", stateMachine.get('players'), modelOptions )
		
		// Continue Part 2 progress smoothly from 50% -> 100%
		loadProgressMediator( 0.5, selectedPlayers + " players selected!", false)

		// we are loading asynchronously due to the requestFrames above
		// load settings from store here too?
		// set up some extra options from query strings
		// any custom overrides (shouldn't be needed : use query strings)
		const startApp = await setup( fetchPrediction, modelOptions, (progress,message) => {
			
			//console.log("Loading B Side", progress )
			// Reserve completion for the point where the app becomes visible.
			loadProgressMediator(Math.min(0.99, 0.5 + progress/2), message, false)
		})
		
		// console.info("Loaded ML model now updating with options", {startApp, modelOptions, stateMachine} )
		
		return startApp

	}).then( startPhotoSYNTH => {

		if (!startPhotoSYNTH)
		{
			throw new Error("Failed to load PhotoSynth Models")
		}

		//loadProgressMediator(1, "", true)

		// let's launch it after it has resolved...
		startPhotoSYNTH()

		// setup done!
		focusApp()

		// wait for stuff to load / be available
		loadingLoop()

		// watch for users getting uninterested or leave the browser
		// NB. this ONLY affects machines that have hover events
		// so not mobiles!
		if (capabilities.mouse)
		{
			watchForUserActivity( stateMachine.get("inactiveAfter") )
		}

		const stopMIDIForWindowUnload = () => killMIDI('interface-window-unload')

		// Exit & save all cookies!
		window.addEventListener("beforeunload", stopMIDIForWindowUnload)
		window.addEventListener("pagehide", stopMIDIForWindowUnload)
		window.addEventListener('pagehide', event => {
			if (event.persisted) backingMelody?.stop()
			else backingMelody?.destroy()
		})
		window.onbeforeunload = quit

		// document.addEventListener( "contextmenu", (e) => {
		//     console.log(e)
		// })

		// TODO: if this is a desktop?
		window.oncontextmenu = () => {
			// reset instructions
			counter = 0
			// restart counter?
			//return false     // cancel default menu
		}

		// window.addEventListener('deviceorientation' , event => {
		// 	console.log("device orientation", event)
		// })

		// OFFLINE / ONLINE 
		const onInternetConnectionChanged = (event) => {
			isOnline = navigator.onLine
			body.classList.toggle("offline", !isOnline)
				
			if (isOnline)
			{
				setFeedback("You are online", 0, 'online')
			}
		}

		window.addEventListener("online", onInternetConnectionChanged)
		window.addEventListener("offline", onInternetConnectionChanged)
		onInternetConnectionChanged()

		// Tab hide / reveal
		// window.addEventListener("pageshow", (event) => {
		// 	// tab revealed
		// 	console.log("pageshow", event)
		// })

		// window.addEventListener("pagehide", (event) => {
		// 	// tab hidden
		// 	console.log("pagehide", event)
		// })
	})
	.catch( error => {

		// show an on screen error message with the code
		reject(error)
		trackError && trackError('Esoteric interaction', error)
	})
		
	/**
	 * Factory method for creating PhotoSYNTH instances as Singletons
	 * @param {Object} data - whatever
	 * @returns {PhotoSYNTH} class populated with public methods and events
	 */
	const constructPublicClass = (data) => {
		const app = new PhotoSYNTH(data)
		instance = app
		return instance
	}
})
