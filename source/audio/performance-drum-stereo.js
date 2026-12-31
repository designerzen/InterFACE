import {
	PERCUSSION_PANNING_PRESETS as AUDIOBUS_PERCUSSION_PANNING_PRESETS,
	getPercussionPanningPreset as getAudiobusPercussionPanningPreset,
	getPerformanceDrumStereoPan,
	getPercussionStereoPositions as getAudiobusPercussionStereoPositions,
	createPercussionPanBus,
} from 'audiobus-output-percussion/stereo'

export const DEFAULT_PERCUSSION_PANNING_PRESET = 'vintage-jazz'

const PHOTOSYNTH_ORDER = ['vintage-jazz', 'drummer', 'audience', 'seventies-wide', 'modern', 'mono']

export const PERCUSSION_PANNING_PRESETS = Object.freeze(
	PHOTOSYNTH_ORDER.map(id => AUDIOBUS_PERCUSSION_PANNING_PRESETS.find(preset => preset.id === id)).filter(Boolean)
)

export const getPercussionPanningPreset = id =>
	PERCUSSION_PANNING_PRESETS.find(preset => preset.id === id)
	?? getAudiobusPercussionPanningPreset(DEFAULT_PERCUSSION_PANNING_PRESET)

export const getPercussionStereoPositions = (
	presetId = DEFAULT_PERCUSSION_PANNING_PRESET,
	performancePan = { snare: 0, tom: 0 },
	enabled = true
) => getAudiobusPercussionStereoPositions(presetId ?? DEFAULT_PERCUSSION_PANNING_PRESET, performancePan, enabled)

export { getPerformanceDrumStereoPan, createPercussionPanBus }
