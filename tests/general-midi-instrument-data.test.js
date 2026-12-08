import {
	GENERAL_MIDI_INSTRUMENT_DATA,
	PLAY_MODES,
	getGeneralMIDIInstrumentData,
	getGeneralMIDIPlayMode,
	getGeneralMIDIRepetitionRate,
	getGeneralMIDIMaxRepetitionRate
} from "../source/audio/general-midi-instruments.data.js"

describe("General MIDI SoundFont data", () => {
	test("provides a complete behavioural record for all 128 programs", () => {
		expect(GENERAL_MIDI_INSTRUMENT_DATA).toHaveLength(128)
		GENERAL_MIDI_INSTRUMENT_DATA.forEach((instrument, program) => {
			expect(instrument).toEqual(expect.objectContaining({
				program,
				name:expect.any(String),
				location:expect.any(String),
				title:expect.any(String),
				group:expect.any(String),
				family:expect.any(String),
				playMode:expect.stringMatching(/^(chord|strum|arpeggio|harp|single-note)$/),
				repetitionRate:expect.any(Number),
				maxRepetitionRate:expect.any(Number),
				synthRepetitionRate:expect.any(Number),
				synthMaxRepetitionRate:expect.any(Number),
				playbackMode:expect.stringMatching(/^(one-shot|continuous)$/),
				oneShot:expect.any(Boolean),
				continuous:expect.any(Boolean)
			}))
			expect(instrument.oneShot).toBe(!instrument.continuous)
			for (const effect of ["reverb", "lpf", "compressor"])
			{
				expect(instrument[effect] === false || typeof instrument[effect] === "object").toBe(true)
			}
		})
	})

	test("uses canonical eight-program GM families", () => {
		expect(GENERAL_MIDI_INSTRUMENT_DATA[7].family).toBe("Piano")
		expect(GENERAL_MIDI_INSTRUMENT_DATA[8].family).toBe("Percussion")
		expect(GENERAL_MIDI_INSTRUMENT_DATA[40].family).toBe("Strings")
		expect(GENERAL_MIDI_INSTRUMENT_DATA[127].family).toBe("Sound Effects")
	})

	test("resolves program, title, name, and sample location to the same record", () => {
		const piano = getGeneralMIDIInstrumentData(0)
		expect(getGeneralMIDIInstrumentData(piano.name)).toBe(piano)
		expect(getGeneralMIDIInstrumentData(piano.title)).toBe(piano)
		expect(getGeneralMIDIInstrumentData(piano.location)).toBe(piano)
		expect(getGeneralMIDIInstrumentData("acoustic_grand_piano")).toBe(piano)
	})

	test("contains the SoundFont behaviour for a sustained string preset", () => {
		expect(GENERAL_MIDI_INSTRUMENT_DATA[40]).toEqual(expect.objectContaining({
			location:"violin-mp3",
			family:"Strings",
			repetitionRate:2,
			synthRepetitionRate:0,
			playbackMode:"continuous"
		}))
	})

	test("uses sample retriggers and sustained synth templates independently", () => {
		expect(getGeneralMIDIRepetitionRate("violin-mp3")).toBe(2)
		expect(getGeneralMIDIRepetitionRate(40, false)).toBe(0)
		expect(getGeneralMIDIRepetitionRate(0, false)).toBe(1)
		for (const instrument of GENERAL_MIDI_INSTRUMENT_DATA)
		{
			expect(instrument.repetitionRate).toBeGreaterThanOrEqual(0)
			if (instrument.continuous) expect(instrument.synthRepetitionRate).toBe(0)
		}
	})

	test("rates count retriggers per beat and stay musical for each family", () => {
		for (const instrument of GENERAL_MIDI_INSTRUMENT_DATA)
		{
			// No default faster than eighth notes, except the tremolo preset
			if (instrument.program !== 44) expect(instrument.repetitionRate).toBeLessThanOrEqual(2)
			expect(instrument.maxRepetitionRate).toBeGreaterThanOrEqual(instrument.repetitionRate)
			expect(instrument.synthMaxRepetitionRate).toBeGreaterThanOrEqual(instrument.synthRepetitionRate)
			expect(instrument.maxRepetitionRate).toBeLessThanOrEqual(8)
		}
		// Sustaining pads and organs hold their note until the mouth asks for more
		expect(getGeneralMIDIRepetitionRate(16)).toBe(0)
		expect(getGeneralMIDIRepetitionRate(88)).toBe(0)
		// Bowed strings keep their overlap and open up to tremolo
		expect(getGeneralMIDIMaxRepetitionRate(40)).toBe(8)
		expect(getGeneralMIDIRepetitionRate(44)).toBe(8)
		// Timpani can roll; pizzicato is plucked
		expect(getGeneralMIDIMaxRepetitionRate(47)).toBe(8)
		expect(getGeneralMIDIRepetitionRate(45)).toBe(2)
	})

	test("assigns musical default play modes across instrument families", () => {
		for (const instrument of GENERAL_MIDI_INSTRUMENT_DATA)
		{
			expect(PLAY_MODES).toContain(instrument.playMode)
		}
		expect(getGeneralMIDIPlayMode("orchestral_harp-mp3")).toBe("harp")
		expect(getGeneralMIDIPlayMode(46)).toBe("harp")
		expect(getGeneralMIDIPlayMode(103)).toBe("harp")
		expect(getGeneralMIDIPlayMode(104)).toBe("harp")
		expect(getGeneralMIDIPlayMode(107)).toBe("harp")
		for (let program = 24; program <= 31; program++)
		{
			expect(getGeneralMIDIPlayMode(program)).toBe("strum")
		}
		for (let program = 32; program <= 39; program++)
		{
			expect(getGeneralMIDIPlayMode(program)).toBe("arpeggio")
		}
		expect(getGeneralMIDIPlayMode(43)).toBe("arpeggio")
		expect(getGeneralMIDIPlayMode(58)).toBe("arpeggio")
		expect(getGeneralMIDIPlayMode(45)).toBe("arpeggio")
		expect(getGeneralMIDIPlayMode(0)).toBe("chord")
		expect(getGeneralMIDIPlayMode(16)).toBe("chord")
		expect(getGeneralMIDIPlayMode(86)).toBe("chord")
		expect(getGeneralMIDIPlayMode(88)).toBe("chord")
		expect(getGeneralMIDIPlayMode(109)).toBe("chord")
		expect(getGeneralMIDIPlayMode(47)).toBe("single-note")
		expect(getGeneralMIDIPlayMode(55)).toBe("single-note")
		for (let program = 120; program <= 127; program++)
		{
			expect(getGeneralMIDIPlayMode(program)).toBe("single-note")
		}
		expect(getGeneralMIDIPlayMode("unknown-preset")).toBe("chord")
	})
})
