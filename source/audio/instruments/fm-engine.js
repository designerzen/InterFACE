// DX7 algorithm topology, operator numbers 1..6. Each row lists the inputs
// to operators 1..6; a backward edge is the algorithm's delayed feedback path.
export const FM_ALGORITHMS = [
	['2','','4','5','6','6'], ['2','2','4','5','6',''],
	['2','3','','5','6','6'], ['2','3','','5','6','4'],
	['2','','4','','6','6'], ['2','','4','','6','5'],
	['2','','45','','6','6'], ['2','','45','4','6',''],
	['2','2','45','','6',''], ['2','3','3','56','',''],
	['2','3','','56','','6'], ['2','2','456','','',''],
	['2','','456','','','6'], ['2','','4','56','','6'],
	['2','2','4','56','',''], ['235','','4','','6','6'],
	['235','2','4','','6',''], ['234','','3','5','6',''],
	['2','3','','6','6','6'], ['3','3','3','56','',''],
	['3','3','3','6','6',''], ['2','','6','6','6','6'],
	['','3','','6','6','6'], ['','','6','6','6','6'],
	['','','','6','6','6'], ['','3','','56','','6'],
	['','3','3','56','',''], ['2','','4','5','5',''],
	['','','4','','6','6'], ['','','4','5','5',''],
	['','','','','6','6'], ['','','','','','6']
].map(inputs => {
	const matrix = inputs.map(row => [...row].map(value => Number(value)-1))
	const modulators = new Set(matrix.flatMap((row, target) => row.filter(source => source > target)))
	return { matrix, carriers:[0,1,2,3,4,5].filter(op => !modulators.has(op)) }
})

const TAU = Math.PI*2

// Interpolated sine table, as the DX7 itself used: six operators per voice
// call this every sample, and Math.sin dominated the audio thread. With 4096
// points the interpolation error stays below 3e-7, under 16-bit resolution.
const SINE_SIZE = 4096
const SINE_MASK = SINE_SIZE-1
const SINE_TABLE = Float64Array.from({length:SINE_SIZE+1}, (_, index) => Math.sin(TAU*index/SINE_SIZE))
/** sin(TAU*cycles) for any finite number of cycles */
export const sineCycles = cycles => {
	const position = cycles*SINE_SIZE
	const whole = Math.floor(position)
	const index = whole & SINE_MASK
	const low = SINE_TABLE[index]
	return low+(SINE_TABLE[index+1]-low)*(position-whole)
}
const amplitude = level => level <= 0 ? 0 : 2**((level-99)/8)
// Continuous approximations of DX7 envelope timing and level curves. This is
// a compatible FM voice renderer, not a bit-exact emulation of the DX7 DAC.
class Envelope {
	constructor(rates, levels, sampleRate, scaling=0, pitch=false){
		this.rates = rates
		this.levels = levels.map(level => pitch ? (level-50)*0.96 : amplitude(level))
		this.sampleRate = sampleRate
		this.scaling = scaling
		this.value = this.levels[3]
		this.stage = -1
		this.advance()
	}
	advance(){
		this.stage++
		if (this.stage > 3) return
		this.target = this.levels[this.stage]
		this.remaining = Math.max(1, Math.round(this.sampleRate * 0.004 * 2**((99-this.rates[this.stage]-this.scaling)/8)))
		this.step = (this.target-this.value)/this.remaining
	}
	release(){ if (this.stage < 3) { this.stage = 2; this.advance() } }
	next(){
		if (this.remaining > 0) {
			this.value += this.step
			if (--this.remaining === 0) {
				this.value = this.target
				if (this.stage < 2) this.advance()
			}
		}
		return this.value
	}
}

// Time-based envelopes are used only by the original GM bank. Imported DX7
// operators continue through the rate/level envelope above.
class GMEnvelope {
	constructor(settings, sampleRate){
		this.settings = settings
		this.sampleRate = sampleRate
		this.value = 0
		this.stage = 0
		this.start(settings.attack, 1)
	}
	start(seconds, target){
		this.target = target
		this.remaining = Math.max(1, Math.round(seconds*this.sampleRate))
		this.step = (target-this.value)/this.remaining
		this.multiplier = Math.exp(Math.log(Math.max(0.00001,target)/Math.max(0.00001,this.value))/this.remaining)
	}
	release(){
		if (this.stage === 3) return
		this.stage = 3
		this.start(this.settings.release, 0)
	}
	next(){
		if (this.remaining > 0) {
			this.value = this.stage === 0 ? this.value+this.step : this.value*this.multiplier
			if (--this.remaining === 0) {
				this.value = this.target
				if (this.stage === 0) { this.stage = 1; this.start(this.settings.decay,this.settings.sustain) }
			}
		}
		return this.value
	}
}

export class FMVoice {
	constructor(patch, note, velocity, sampleRate, time=0){
		this.patch = patch
		this.note = note
		this.velocity = velocity
		this.sampleRate = sampleRate
		this.age = 0
		this.released = false
		this.algorithm = FM_ALGORITHMS[patch.algorithm]
		this.lfoStep = this.lfoFrequency/sampleRate
		// Per-sample constants, hoisted out of next()
		this.lfoDelay = patch.lfoDelay/99*3
		this.pitchModDepth = patch.pitchDepth/99*patch.pitchSensitivity/7*12
		this.outputScale = 0.25*(patch.gain ?? 1)*(patch.levelTrim ?? 1)
		this.pitchArgument = 0
		this.pitch = 1
		this.driveGain = 1+patch.drive
		this.driveScale = Math.tanh(this.driveGain)
		this.feedback = patch.feedback ? 2**(patch.feedback-7)*TAU : 0
		this.pitchEnvelope = new Envelope(patch.pitchRates, patch.pitchLevels, sampleRate, 0, true)
		const fundamental = 440 * 2**((note+patch.transpose-69)/12)
		if (patch.noise) {
			this.noiseEnvelope = new GMEnvelope(patch.noise.envelope,sampleRate)
			this.noiseLow = 0
			this.noiseHigh = 0
			this.noiseLowAlpha = 1-Math.exp(-TAU*Math.min(sampleRate*0.45,patch.noise.low)/sampleRate)
			this.noiseHighAlpha = 1-Math.exp(-TAU*Math.min(sampleRate*0.45,patch.noise.high)/sampleRate)
			this.noiseSeed = 1234567+note*7919
		}
		this.lfoPhase = patch.lfoSync ? 0 : time * this.lfoFrequency % 1
		this.randomLFO = 0
		this.ops = patch.operators.map(op => {
			const distance = note-(op.breakpoint+21)
			const curve = distance < 0 ? op.leftCurve : op.rightCurve
			const depth = distance < 0 ? op.leftDepth : op.rightDepth
			const spread = Math.abs(distance)/36
			const scaling = depth * ((curve === 1 || curve === 2) ? spread*spread : spread) * (curve < 2 ? -1 : 1)
			const ratio = op.formant ? Math.max(1,Math.round(op.formant/fundamental)) : op.ratio ?? (op.coarse || 0.5)*(1+op.fine/100)
			const frequency = (op.fixedHz ?? (op.fixed ? 10**((op.coarse%4)+op.fine/100) : fundamental*ratio)) * 2**(op.detune*3/1200)
			return {
				frequency, increment:frequency/sampleRate, phase:patch.sync ? 0 : time*frequency%1, value:0, previous:0,
				ampScale:0.5*patch.ampDepth/99*op.ampSensitivity/3,
				level:op.output === 0 ? 0 : (op.gain ?? 1)*amplitude(Math.min(99, op.output+scaling)) * (1+(velocity-1)*op.velocitySensitivity/7),
				envelope:op.envelope ? new GMEnvelope(op.envelope,sampleRate) : new Envelope(op.rates, op.levels, sampleRate, Math.max(0, note-21)*op.rateScaling/24)
			}
		})
	}
	get lfoFrequency(){ return 0.0625 * 2**(this.patch.lfoSpeed/10) }
	release(){
		this.released = true
		this.releaseAge = this.age
		this.pitchEnvelope.release()
		this.ops.forEach(op => op.envelope.release())
		this.noiseEnvelope?.release()
	}
	// Checked every sample after release, so no closures or iterators here
	get finished(){
		if (!this.released || (this.noiseEnvelope && this.noiseEnvelope.remaining !== 0)) return false
		const carriers = this.algorithm.carriers
		for (let c=0; c<carriers.length; c++) if (this.ops[carriers[c]].envelope.remaining !== 0) return false
		return true
	}
	next(bend=0){
		const p = this.patch
		const phase = this.lfoPhase
		let lfo
		switch(p.lfoWave) {
			case 0: lfo = 1-4*Math.abs(phase-0.5); break
			case 1: lfo = 1-2*phase; break
			case 2: lfo = 2*phase-1; break
			case 3: lfo = phase < 0.5 ? 1 : -1; break
			case 5: lfo = this.randomLFO; break
			default: lfo = Math.sin(TAU*phase)
		}
		this.lfoPhase += this.lfoStep
		if (this.lfoPhase >= 1) { this.lfoPhase %= 1; this.randomLFO = Math.random()*2-1 }
		const lfoGain = Math.max(0, Math.min(1, (this.age/this.sampleRate-this.lfoDelay)*2))
		const sweep = p.pitchSweep ? p.pitchSweep.end+(p.pitchSweep.start-p.pitchSweep.end)*Math.exp(-6*this.age/(this.sampleRate*p.pitchSweep.seconds)) : 0
		// Most patches hold a steady pitch, so only recompute the power on change
		const pitchArgument = bend + sweep + this.pitchEnvelope.next() + lfo*lfoGain*this.pitchModDepth
		if (pitchArgument !== this.pitchArgument) { this.pitchArgument = pitchArgument; this.pitch = 2**(pitchArgument/12) }
		const pitch = this.pitch
		const lfoAmount = (lfo+1)*lfoGain
		const ops = this.ops, matrix = this.algorithm.matrix, feedback = this.feedback
		for (let i=5; i>=0; i--) {
			const op = ops[i]
			let modulation = 0
			const sources = matrix[i]
			for (let s=0; s<sources.length; s++) {
				const source = sources[s], input = ops[source]
				modulation += source <= i ? (input.value+input.previous)*0.5*feedback : input.value*12
			}
			op.previous = op.value
			op.value = sineCycles(op.phase+modulation/TAU)*op.envelope.next()*op.level*(1-lfoAmount*op.ampScale)
			op.phase += op.increment*pitch
			if (op.phase >= 1) op.phase -= Math.floor(op.phase)
		}
		this.age++
		const carriers = this.algorithm.carriers
		let sample = 0
		for (let c=0; c<carriers.length; c++) sample += this.ops[carriers[c]].value
		sample /= carriers.length
		if (this.noiseEnvelope) {
			this.noiseSeed = (Math.imul(this.noiseSeed,1664525)+1013904223)|0
			const white = this.noiseSeed/2147483648
			this.noiseLow += this.noiseLowAlpha*(white-this.noiseLow)
			this.noiseHigh += this.noiseHighAlpha*(white-this.noiseLow-this.noiseHigh)
			sample += this.noiseHigh*p.noise.gain*this.velocity*this.noiseEnvelope.next()
		}
		if (p.tremolo) {
			const phase = this.age/this.sampleRate*p.tremolo.rate
			const wave = p.tremolo.square ? (phase%1 < 0.5 ? 0 : 1) : (1-Math.cos(TAU*phase))*0.5
			sample *= 1-wave*p.tremolo.depth
		}
		if (p.drive) sample = Math.tanh(sample*this.driveGain)/this.driveScale
		// Fade even patches with a non-zero final envelope level to silence on release.
		let remaining = 0
		if (this.released) for (let c=0; c<carriers.length; c++) remaining = Math.max(remaining, this.ops[carriers[c]].envelope.remaining)
		if (this.released && this.noiseEnvelope) remaining = Math.max(remaining,this.noiseEnvelope.remaining)
		const releaseGain = this.released ? Math.min(1, remaining/128) : 1
		return sample * this.outputScale * releaseGain
	}
}
