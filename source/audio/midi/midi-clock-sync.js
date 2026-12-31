import {
	clearMIDIClockLeaderCache,
	configureMIDIClockSync,
} from "audiobus/midi/midi-clock-sync.ts"
import { getMIDIOutputs } from "./midi-ports.js"
import { onMIDIDeviceCatalogueLoaded } from "./midi-device-profiles.js"
import { isSameMIDIHardware, sendGuardedMIDIOutput } from "./midi-echo-guard.js"

configureMIDIClockSync({
	storageKey: "photosynth-midi-sync-settings",
	outputOverridesKey: "photosynth-midi-output-overrides",
	getOutputs: getMIDIOutputs,
	isSameHardware: isSameMIDIHardware,
	sendRealTime: (output, method, options, source) =>
		sendGuardedMIDIOutput(output, method, undefined, options, source),
})

onMIDIDeviceCatalogueLoaded(clearMIDIClockLeaderCache)

export {
	CLOCK_RECEIVE_AUTO,
	CLOCK_RECEIVE_OFF,
	midiSyncPortKey,
	getMIDISyncSettings,
	setMIDISyncSettings,
	onMIDISyncSettingsChanged,
	getMIDIOutputSettings,
	setMIDIOutputSettings,
	getMIDIClockStatus,
	isFollowingMIDIClock,
	isMIDIClockTempoKnown,
	refreshMIDIClockStatus,
	onMIDIClockStatusChanged,
	resetMIDIClockSync,
	releaseExternalMIDIClock,
	handleIncomingMIDIClock,
	checkExternalMIDIClockTimeout,
	handleMIDIPortDisconnected,
	handleIncomingMIDITransport,
	isHandlingExternalMIDITransport,
	sendMIDIClockToOutputs,
	sendMIDITransportToOutputs,
	queueMIDIStart,
	sendMIDIPulsesToOutputs,
} from "audiobus/midi/midi-clock-sync.ts"
