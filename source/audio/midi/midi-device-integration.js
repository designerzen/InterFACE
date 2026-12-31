import {
	INTEGRATION_HARMONISE,
	INTEGRATION_MONITOR,
	INTEGRATION_NOTES,
	INTEGRATION_ROOT,
	configureMIDIDeviceIntegration,
} from 'audiobus/midi/midi-device-integration.ts'

// The key PhotoSYNTH has always used, so people keep the devices they set up
configureMIDIDeviceIntegration({ storageKey: 'photosynth-midi-device-integrations' })

export const INTEGRATION_MODES = [
	[INTEGRATION_NOTES, 'Play its notes', "The device chooses the notes; people's instruments give them a voice."],
	[INTEGRATION_ROOT, 'Set the key', 'Held notes become the root note; the face plays around it.'],
	[INTEGRATION_HARMONISE, 'Harmonise with emotion', "Each note becomes a chord shaped by the person's expression."],
	[INTEGRATION_MONITOR, 'Monitor only', 'Show its activity without playing anything.'],
]

export {
	INTEGRATION_MONITOR,
	INTEGRATION_NOTES,
	INTEGRATION_ROOT,
	INTEGRATION_HARMONISE,
	isSameMIDIDevice,
	getDefaultMIDIDeviceMode,
	setMIDINotesSetKeyByDefault,
	isMIDIDeviceConfigured,
	getMIDIDeviceIntegration,
	setMIDIDeviceIntegration,
	onMIDIDeviceIntegrationChanged,
	getMIDIDeviceIntegrationPeople,
	describeMIDIDeviceIntegration,
} from 'audiobus/midi/midi-device-integration.ts'
