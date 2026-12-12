import Instrument from './instrument.js'
import {noteNumberToFrequency} from '../tuning/frequencies.js'
import { pitchBendToRatio } from '../tuning/pitch-bend.js'

export const OSCILLATOR_TYPES = [
	"sine",
	"square",
	"triangle",
	"sawtooth"
]

const OPTIONS = {
	
	// The shape of the wave produced by the node. Valid values are 'sine', 'square', 'sawtooth', 'triangle' and 'custom'. The default is 'sine'.
	shape:OSCILLATOR_TYPES[0],
	
	// A detuning value (in cents) which will offset the frequency by the given amount. Its default is 0.
	detune:0,

	// The frequency (in hertz) of the periodic waveform. Its default is 440.
	frequency:440,

	// volume of actual note
	amplitude:0.7,

	// An arbitrary period waveform described by a PeriodicWave object.
	// periodicWave:,

	// Represents an integer used to determine how many channels are used when up-mixing and down-mixing connections to any inputs to the node. (See AudioNode.channelCount for more information.) Its usage and precise definition depend on the value of channelCountMode.
	// channelCount

	// Represents an enumerated value describing the way channels must be matched between the node's inputs and outputs. (See AudioNode.channelCountMode for more information including default values.)
	// channelCountMode

	// Represents an enumerated value describing the meaning of the channels. This interpretation will define how audio up-mixing and down-mixing will happen. The possible values are "speakers" or "discrete". (See AudioNode.channelCountMode for more information including default values.)
	// channelInterpretation

	slideDuration:0.3,
	fadeDuration:18,
}

export const shapeName = string => string[0].toUpperCase() + string.slice(1)

export const INSTRUMENT_TYPE_OSCILLATOR = "OscillatorInstrument"

export default class OscillatorInstrument extends Instrument{

	static get name(){
		return INSTRUMENT_TYPE_OSCILLATOR
	}

	static get presetNames(){
		return OscillatorInstrument.presetsMap.keys()
	}

	static presets = []
	static presetsMap = new Map()

	/**
	 * If you pass in either a manifest JSON 
	 * or a manifest URI, it will load the waveforms
	 * or if you provide a zip, even better.
	 * This will create all the extra presets and allows
	 * the instrument to play entirely new sounds
	 * @param {String|URI|Object|Array|Map} waveforms 
	 */
	static setPresets(waveforms){
		// Add to static so can be loaded by any oscillator	
		waveforms.forEach( wave => {
			OscillatorInstrument.presetsMap.set( wave.name, wave ) 
			OscillatorInstrument.presets.push( wave ) 
		})
		return OscillatorInstrument.presets
	}

	name = INSTRUMENT_TYPE_OSCILLATOR

	type = "oscillator"
	#title = "Oscillator Instrument"

	timbre = OSCILLATOR_TYPES[0]
	customWave = null

	// when overriding this, uncommenting this
	// will overide any instance with undefined!
	// envelope
	// oscillator 

	currentVolume = 0.5

	// unbent frequency of the latest note, and the current bend as a multiplier
	baseFrequency = null
	pitchBendRatio = 1

	attack = 0.001
	decay = 0.1
	sustain = 0.8
	release = 0.1

	get volume() {
		return this.gainNode.gain.value
	}

	set volume(value) {
		if (this.gainNode)
		{
			const now = this.currentTime
		
			this.gainNode.gain.cancelScheduledValues( now )
			this.gainNode.gain.setValueAtTime( value, now )
			// this.gainNode.gain.value = value
		}
		super.volume = value
	}
	
	get audioNode(){
		return this.gainNode
	}

	set shape(value){
        // there are 3 different sources of shapes :
        switch (typeof value ){

            case 'string':
				const isNumber = !isNaN(value)
				if (isNumber)
				{
					this.setWaveTable( OscillatorInstrument.presets[programNumber] )
				
				}else if (OSCILLATOR_TYPES.includes(value)){

                    // 1. the oscillator type
                    // console.info("SynthOscillator::STANDARD"+ this.options, value)
                    if ( this.oscillator )
                    {
                        this.oscillator.type = value
						this.name = value
                    }
                    this.customWave = null

                }else {

                    // 2. attempt to load in customWave JSON data from a URI
					const waves = OscillatorInstrument.presetsMap.get( value )
                    this.setWaveTable( waves )
					this.name = value
                } 
                break
        
            case 'object':
                // 3. customWave data with real and imag arrays
                this.setWaveTable( value )
				this.name = "Custom WaveShape"
                // console.info("SynthOscillator::CUSTOM DATA"+this.options, value )
                break

            default: 
			 	if (Array.isArray(programNumber)){

				}
                console.warn("SynthOscillator::UNKNOWN Shape TYPE", value)
        }
    
        this.options.shape = value
	}

	get shape(){
		return this.options.shape
	}

	get activePreset(){
		return this.shape
	}

	set detune(value){
		const now = this.currentTime
		
        this.oscillator.detune.cancelScheduledValues( now )
        this.oscillator.detune.setValueAtTime( value, now )
        // this.oscillator.detune.value = value
    }

    get detune(){
        return this.oscillator.detune.value
    }
	
	get activePresetIndex(){
		const index = [...OSCILLATOR_TYPES, ...OscillatorInstrument.presetNames].indexOf(this.shape)
		return index < 0 ? 0 : index
	}

	async create(){
		
		await super.create()

		const now = this.currentTime
		
		this.gainNode = this.context.createGain()
		// this.gainNode.gain.value = this.currentVolume
		this.gainNode.gain.setValueAtTime( this.currentVolume, now )

		this.envelope = this.context.createGain()
		this.envelope.gain.setValueAtTime(0, now)
		// this.envelope.gain.value = 0
		
		this.oscillator = new OscillatorNode( this.context, { ...this.options, type:this.options.shape }) 
		this.oscillator
			.connect(this.envelope)
			.connect(this.gainNode)

		this.timbre = this.options.shape
		
		// immediately start as always playing in silent
		this.oscillator.start()
		
		//console.info("OscillatorInstrument.create() called", this )
		return true
	}

	async destroy(){
		this.oscillator?.stop()
		// subclasses may already have released some of these
		this.oscillator?.disconnect()
		this.envelope?.disconnect()
		this.gainNode?.disconnect()
		return await super.destroy()
	}

	constructor( audioContext, options={} ){
		super(audioContext, { ...OPTIONS, ...options })
		this.title = `${options.name ?? shapeName(this.options.shape)} Wave Oscillator`
	}

	/**
	 * Start the sound
	 * @param {Number} noteNumber 
	 * @param {Number} velocity 
	 * @returns 
	 */
	async noteOn( noteNumber, velocity=1 ){
		const now = this.currentTime
		const noteStarted = await super.noteOn(noteNumber, velocity)
		const frequency = noteNumberToFrequency(noteNumber)
		// AudioParams throw on NaN
		if (!Number.isFinite(frequency) || frequency <= 0)
		{
			return noteStarted
		}
		this.baseFrequency = frequency
		const bentFrequency = frequency * this.pitchBendRatio
		// console.error("oscillator",this,  this.options, this.oscillator.frequency.value, {noteNumber, velocity})
	
		// this.envelope.gain.setValueAtTime(1, 0)
		// this.oscillator.frequency.linearRampToValueAtTime(0.1, 4)
		
		// instantly or with slide?
		this.oscillator.frequency.cancelScheduledValues(now)
		if (!noteStarted)
		{
			this.oscillator.frequency.exponentialRampToValueAtTime( bentFrequency, now + this.options.slideDuration )
		}else{
				// shape envelope
			this.envelope.gain.cancelScheduledValues(now)
			if (Number.isFinite(this.scheduledTime)) this.envelope.gain.setValueAtTime(0, now)
			this.envelope.gain.linearRampToValueAtTime( this.options.amplitude, now+this.attack )
			this.envelope.gain.linearRampToValueAtTime( this.sustain, now+this.attack+this.decay )
			
			this.oscillator.frequency.setValueAtTime( bentFrequency, now )
		}
		this.oscillator.detune.value = this.options.detune ?? 0
	
		return noteStarted
	}
	
	/**
	 * Note OFF
	 * @param {Number} noteNumber s
	 * @param {Number} velocity 
	 * @returns 
	 */
	async noteOff(noteNumber, velocity=0){
		const now = this.currentTime
		// this.envelope.gain.setValueAtTime( 0, this.context.currentTime+(velocity ?? this.decay ) )
		this.envelope.gain.cancelScheduledValues(now)
		// this.envelope.gain.linearRampToValueAtTime( 0, now+(velocity ?? this.decay ) )

		// only setting this up as a var to multiply it later - you can hardcode.
		// initial value is 1 millisecond - experiment with this value if it's not fading
		// quickly enough.
		const timeConstant = 0.001
		this.envelope.gain.setTargetAtTime(0, now, timeConstant)

		// by my quick math, 8x TC should take you to around 2.5% of the original level 
		// - more than enough to smooth the envelope off.
		// myBufferSourceNode.stop( ctx.currentTime + (8 * timeConstant) )

		return super.noteOff(noteNumber)
	}

	/**
	 * Polyphonic Key Pressure
	 * This message is most often sent by pressing down on the key 
	 * after it "bottoms out". noteNumber is the key (note) number. 
	 * pressure is the pressure value.
	 * @param {Number} noteNumber - is the key (note) number
	 * @param {Number} pressure 
	 */
	aftertouch( noteNumber, pressure ){
		// restart ADSR?
		return super.aftertouch( noteNumber, pressure )
	}
	
	/**
	 * Pitch Bend Change. 
	 * Bends the current and following notes by up to two semitones.
	 * @param {number} amount -1 to 1, where 0 is no bend
	 */
	pitchBend(amount){
		// AudioParams throw on NaN
		if (!Number.isFinite(amount)) return
		const ratio = pitchBendToRatio(amount)
		// this arrives every frame, so only automate when the bend moves
		if (ratio !== this.pitchBendRatio)
		{
			this.pitchBendRatio = ratio
			if (this.baseFrequency) this.applyPitchBend()
		}
		return super.pitchBend(amount)
	}

	applyPitchBend(){
		this.glideFrequency( this.oscillator.frequency, this.baseFrequency * this.pitchBendRatio )
	}

	glideFrequency( param, frequency ){
		const now = this.currentTime
		param.cancelScheduledValues( now )
		param.setValueAtTime( param.value, now )
		param.linearRampToValueAtTime( frequency, now + this.options.slideDuration )
	}
	
	// to load a new sample we can use the traditional midi methods...
	async programChange( programNumberOrName ){
		this.shape = programNumberOrName
		return super.programChange( programNumberOrName )
	}
	
	/**
	 * 
	 * @returns {Array<String>} of Instrument Names
	 */
	async getPresets(){
		return [ ...OSCILLATOR_TYPES, ...OscillatorInstrument.presetNames ]
	}

	clone(){
		return new OscillatorInstrument(this.audioContext, this.options)
	}

	// CUSTOM Methods
	setCustomWaveform( customWaveFunction=this.createPeriodicWave ){

		// eg.
		// sineTerms = new Float32Array([0, 0, 1, 0, 1])
		// cosineTerms = new Float32Array(sineTerms.length)
		// customWaveform = this.context.createPeriodicWave(cosineTerms, sineTerms)

		this.oscillator.setCustomWaveform( customWaveFunction() )
	}

	/**
	 * Here, we create a PeriodicWave with two values. 
	 * 
	 * The first value is the DC offset, which is the value at which the oscillator starts. 
	 * 0 is good here, because we want to start the curve at the middle of the [-1.0; 1.0] range.
	 * 
	 * The second and subsequent values are sine and cosine components. 
	 * You can think of it as the result of a Fourier transform, where you get frequency 
	 * domain values from time domain value. Here, with createPeriodicWave(), you specify the 
	 * frequencies, and the browser performs an inverse Fourier transform to get a time domain 
	 * buffer for the frequency of the oscillator. 
	 * 
	 * Here, we only set one component at full volume (1.0) on the fundamental tone, so we get a sine wave.
	 */
	createPeriodicWave(){
		const real = new Float32Array(2)
		const imag = new Float32Array(2)
		
		real[0] = 0
		imag[0] = 0
		real[1] = 1
		imag[1] = 0

		const periodicWave = this.context.createPeriodicWave(real, imag)
		return periodicWave
	}

	setPeriodicWave(){
		this.oscillator.setPeriodicWave( this.createPeriodicWave() )
	}

	setWaveTable(waveTable){
        const {real, imag} = waveTable
        const waveData = this.audioContext.createPeriodicWave(real, imag, { disableNormalization: true })
        // reshape any playing oscillators
        if ( this.oscillator)
        {
            this.oscillator.setPeriodicWave(waveData)
        }
        this.customWave = waveData
        return waveData
    }

	toString(){
		return `SynthOscillator ${this.oscillator.type} ${this.name}`
	}
}
