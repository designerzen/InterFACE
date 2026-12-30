import { OneEuroFilter } from './head-pose-filter.js'
import { mapRange, signals } from '../models/movement-signals.js'
import { bendEyebrowInstrument } from '../audio/effects/person-eyebrows.js'
import { sendGuardedMIDIOutput } from '../audio/midi/midi-echo-guard.js'

export const targets = {
	note:'Play a note', head:'Play head pitch', chord:'Play a chord', pitch:'Select pitch',
	velocity:'Note velocity', spread:'Chord spacing', volume:'Expression', pan:'Stereo pan',
	filter:'Filter cutoff', echo:'Echo level', bend:'Pitch bend', cc:'MIDI CC'
}
export const isTrigger = route => ['note','head','chord'].includes(route.target)
export const defaultRoute = (type,signal=type==='hands'?'pinch':'rightElbow') => ({
	type,signal,side:'either',target:type==='hands'?'head':'note',note:60,cc:74,
	from:0,to:1,dead:0,curve:1,on:.7,off:.58,quantise:false
})
export const validRoute = r => r && Object.hasOwn(signals,r.type) && Object.hasOwn(signals[r.type],r.signal)
	&& Object.hasOwn(targets,r.target) && ['either','left','right'].includes(r.side)
	&& Number.isInteger(r.note) && r.note>=0 && r.note<=127 && Number.isInteger(r.cc) && r.cc>=0 && r.cc<120
	&& [r.from,r.to,r.dead,r.curve,r.on,r.off].every(Number.isFinite) && r.from!==r.to
	&& r.dead>=0 && r.dead<1 && r.curve>0 && r.on<=1 && r.off>=0 && r.on>r.off

const limit = n => Math.max(0,Math.min(127,Math.round(n)))
const safe = promise => promise?.catch?.(error=>console.warn('Movement voice failed',error))

// Attach only the effects requested by this player, downstream of face
// expression and upstream of trim. Leave the normal signal chain untouched.
function effects(person, routes) {
	const input = person.eyebrowEffects?.output, output = person.trimNode
	const ctx = input?.context
	const params = {}, nodes = []
	let echo
	if (ctx) {
		for (const {target} of routes) {
			if (params[target]) continue
			if (target==='volume') {
				const node = ctx.createGain()
				nodes.push(node)
				params.volume = node.gain
			} else if (target==='pan') {
				const node = ctx.createStereoPanner()
				nodes.push(node)
				params.pan = node.pan
			} else if (target==='filter') {
				const node = ctx.createBiquadFilter()
				node.frequency.value = Math.min(20000,ctx.sampleRate/2)
				nodes.push(node)
				params.filter = node.frequency
			} else if (target==='echo') {
				const delay = ctx.createDelay()
				delay.delayTime.value = .24
				const wet = ctx.createGain()
				wet.gain.value = 0
				input.connect(delay).connect(wet).connect(output)
				echo = {delay,wet}
				params.echo = wet.gain
			}
		}
		if (nodes.length) {
			input.disconnect(output)
			nodes.reduce((previous,node)=>previous.connect(node),input).connect(output)
		}
	}
	return {
		set(key,x) {
			if (!params[key]) return
			const value = key==='pan' ? 2*x-1 : key==='filter' ? Math.min(ctx.sampleRate/2,100*200**x) : key==='echo' ? .6*x : x
			params[key].setTargetAtTime(value,ctx.currentTime,.018)
		},
		dispose() {
			if (echo) {
				input.disconnect(echo.delay)
				echo.delay.disconnect()
				echo.wet.disconnect()
			}
			if (!nodes.length) return
			input.disconnect(nodes[0])
			for (const node of nodes) node.disconnect()
			input.connect(output)
		}
	}
}

export function createMovementPlayer(person, routes, {midi, audio, muted, feedback}) {
	const states = routes.map((route,index)=>({route,index,filter:new OneEuroFilter({minCutoff:2,beta:5})}))
	const fx = effects(person,routes)
	const controls = {}
	const notes = new Map()
	const ownsGate = routes.some(isTrigger)
	const gain = person.gainNode
	const setGain = value => gain?.gain.setTargetAtTime(value,gain.context.currentTime,.01)
	if (ownsGate) {
		if (person.singing || person.activeNotes?.size || person.sungMIDINote) person.stopAllNotes?.()
		setGain(1)
	}
	const ports = () => midi() ? person.getMIDIOutputsForPlayback() : []
	const options = () => person.getMIDIPortOptionsForPlayback()
	function release(state) {
		for (const note of state.held ?? []) {
			const voice = notes.get(note)
			if (!voice || --voice.count>0) continue
			notes.delete(note)
			safe(voice.instrument?.noteOff(note,0,voice.index))
			for (const output of voice.outputs) sendGuardedMIDIOutput(output,'stopNote',note,voice.options,'movement')
			feedback(note,0)
		}
		state.held = null
	}
	function attack(state) {
		const {root,velocity} = state.pending
		state.pending = null
		if (muted() || person.instrumentLoading) return
		const spacing = Math.round((controls.spread ?? 0)*2)*12
		const chord = state.route.target==='chord' ? [root,root+4+spacing,root+7+spacing] : [root]
		state.held = chord.filter(n=>n<=127)
		for (const [i,note] of state.held.entries()) {
			const held = notes.get(note)
			if (held) { held.count++; continue }
			const instrument = audio() ? person.activeInstrument : null
			const voice = {count:1,instrument,index:state.index+i,outputs:ports(),options:options()}
			notes.set(note,voice)
			safe(instrument?.noteOn(note,velocity,voice.index))
			for (const output of voice.outputs) sendGuardedMIDIOutput(output,'playNote',note,{...voice.options,attack:velocity},'movement')
			feedback(note,velocity)
		}
	}
	function modulate(state,x) {
		const {target,cc} = state.route
		if (target==='bend' || target==='cc') {
			const value = target==='bend' ? Math.round((2*x-1)*8191)/8191 : limit(127*x)
			if (state.sent===value) return
			state.sent = value
			if (target==='bend') bendEyebrowInstrument(person.activeInstrument,value)
			const outputs = ports(), opts = options()
			for (const output of outputs) {
				if (target==='bend') sendGuardedMIDIOutput(output,'sendPitchBend',value,opts,'movement')
				else output.sendControlChange?.(cc,value,opts)
			}
			state.midi = {outputs,opts}
		} else {
			controls[target] = x
			fx.set(target,x)
		}
	}
	function reset(state) {
		release(state)
		const {target,cc} = state.route
		if (state.time!=null && !isTrigger(state.route)) {
			if (target==='bend') bendEyebrowInstrument(person.activeInstrument,0)
			for (const output of state.midi?.outputs ?? []) {
				if (target==='bend') sendGuardedMIDIOutput(output,'sendPitchBend',0,state.midi.opts,'movement')
				else output.sendControlChange?.(cc,0,state.midi.opts)
			}
			delete controls[target]
			fx.set(target,target==='pan' ? .5 : target==='echo' ? 0 : 1)
		}
		state.filter.reset()
		state.pending = state.time = state.side = state.sent = state.midi = null
		state.down = false
	}
	// Evaluate continuous sources first, so simultaneous attacks use this
	// sample's pitch and velocity regardless of the order of mappings in the UI.
	states.sort((a,b)=>Number(isTrigger(a.route))-Number(isTrigger(b.route)))
	return {
		ownsGate,
		update(type,samples,time,face) {
			if (muted()) return this.reset()
			for (const state of states) {
				const r = state.route
				if (type!==r.type || (state.time!=null && time<=state.time)) continue
				const side = r.side==='either' ? state.side : r.side
				const sample = samples.find(s=>type==='body' || !side || s.side===side)
				const raw = sample?.values[r.signal]
				if (!Number.isFinite(raw)) continue
				state.side = sample.side
				const value = mapRange(raw,r)
				const speed = state.time==null ? 0 : (value-state.last)*1000/Math.max(1,time-state.time)
				state.last = value
				state.time = time
				if (!isTrigger(r)) {
					modulate(state,state.filter.filter(value,time))
				} else if (!state.down && value>=r.on) {
					state.down = true
					const head = r.target==='head' && face && person.data ? person.getFaceNote(person.data).noteNumberForMIDI : null
					const root = controls.pitch!=null ? r.note+24*controls.pitch : head ?? r.note
					state.pending = {root:limit(root),velocity:Math.max(.01,controls.velocity ?? Math.min(1,.55+speed*.04))}
					if (!r.quantise) attack(state)
				} else if (state.down && value<=r.off) {
					state.down = false
					release(state)
				}
			}
		},
		tick() {
			for (const state of states) {
				if (!state.down && state.held) release(state)
				if (state.pending) attack(state)
			}
		},
		expire(now) {
			for (const state of states) {
				if (state.time!=null && (muted() || now-state.time>(state.route.type==='body'?350:180))) reset(state)
			}
		},
		reset(){ states.forEach(reset) },
		dispose(){ this.reset(); fx.dispose(); if (ownsGate) setGain(0) }
	}
}
