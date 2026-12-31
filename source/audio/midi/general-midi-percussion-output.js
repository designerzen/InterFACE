import { WebMidi } from "webmidi"
import {
	GENERAL_MIDI_PERCUSSION_CHANNEL,
	GENERAL_MIDI_PERCUSSION_NOTES,
	getGeneralMIDIPercussionHit,
	sendGeneralMIDIPercussion as sendAudiobusGeneralMIDIPercussion,
} from "audiobus/midi/general-midi-percussion-output.ts"
import { sendGuardedMIDIOutput } from "./midi-echo-guard.js"
import { getMIDIOutputs } from "./midi-ports.js"

export {
	GENERAL_MIDI_PERCUSSION_CHANNEL,
	GENERAL_MIDI_PERCUSSION_NOTES,
	getGeneralMIDIPercussionHit,
}

/**
 * Send a percussion hit using the General MIDI drum convention: channel 10,
 * with each drum voice assigned to its standard note number.
 */
export const sendGeneralMIDIPercussion = (part, options = {}, audioContext) =>
	sendAudiobusGeneralMIDIPercussion(part, options, audioContext, getMIDIOutputs(), {
		now: () => (Number.isFinite(WebMidi.time) ? WebMidi.time : performance.now()),
		sendOutput: (output, method, noteNumber, noteOptions, source) =>
			sendGuardedMIDIOutput(output, method, noteNumber, noteOptions, source),
	})
