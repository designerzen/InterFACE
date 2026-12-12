import { FMVoice } from '../fm-engine.js'

class FMProcessor extends AudioWorkletProcessor {
	constructor(){
		super()
		this.parts = new Map()
		this.activeParts = new Set()
		this.events = []
		this.eventIndex = 0
		this.running = true
		this.mix = new Float64Array(128)
		this.port.onmessage = ({data}) => {
			if (data.type === 'destroy') { this.running = false; this.parts.clear(); this.activeParts.clear(); this.events.length = 0; this.eventIndex = 0; return }
			if (data.type === 'panic' || data.type === 'releasePart') {
				const part = this.parts.get(data.part)
				if (part) {
					part.voices.clear()
					part.bend = 0
					this.activeParts.delete(part)
				}
				if (data.type === 'releasePart') this.parts.delete(data.part)
				this.events = this.events.slice(this.eventIndex).filter(event => event.part !== data.part)
				this.eventIndex = 0
				return
			}
			let part = this.parts.get(data.part)
			if (!part) { part = {id:data.part, voices:new Map(), bend:0, patch:null}; this.parts.set(data.part, part) }
			// Snapshot the selected patch on receipt, before scheduling. A later
			// program change must not alter held or future scheduled notes.
			if (data.type === 'patch') { part.patch = data.patch; return }
			if (data.type === 'on' && !data.patch) data.patch = part.patch
			if (this.eventIndex) { this.events = this.events.slice(this.eventIndex); this.eventIndex = 0 }
			// Most events arrive in order. Insert only when a look-ahead note or
			// another instrument makes the incoming timestamp out of order.
			let index = this.events.length
			while (index > 0 && this.events[index-1].time > data.time) index--
			if (index === this.events.length) this.events.push(data)
			else this.events.splice(index, 0, data)
		}
	}
	apply(event){
		const part = this.parts.get(event.part)
		if (!part) return
		switch(event.type) {
			case 'on':
				if (!event.patch) break
				if (part.voices.size >= 16) part.voices.delete(part.voices.keys().next().value)
				part.voices.set(event.note, new FMVoice(event.patch, event.note, event.velocity, sampleRate, event.time))
				this.activeParts.add(part)
				break
			case 'off': part.voices.get(event.note)?.release(); break
			case 'bend': part.bend = event.value; break
		}
	}
	// First sample index in [from, frames) at which an event is due
	dueAt(event, from, frames){
		let index = Math.min(frames, Math.max(from, Math.ceil((event.time-currentTime)*sampleRate)))
		while (index > from && event.time <= currentTime+(index-1)/sampleRate) index--
		while (index < frames && event.time > currentTime+index/sampleRate) index++
		return index
	}
	// Each voice renders its whole span before the next, rather than every
	// voice per sample: no per-sample Map entries or iterators reach the GC.
	renderSpan(outputs, from, to){
		const mix = this.mix
		for (const part of this.activeParts) {
			mix.fill(0, from, to)
			const voices = part.voices, bend = part.bend
			for (const [note, voice] of voices) {
				for (let i=from; i<to; i++) {
					mix[i] += voice.next(bend)
					if (voice.released && voice.finished) { voices.delete(note); break }
				}
			}
			const channels = outputs[part.id]
			if (channels) for (let i=from; i<to; i++) {
				const sample = Math.tanh(mix[i])
				for (let c=0; c<channels.length; c++) channels[c][i] = sample
			}
			if (!voices.size) this.activeParts.delete(part)
		}
	}
	process(inputs, outputs){
		const frames = outputs[0]?.[0]?.length ?? 128
		for (let o=0; o<outputs.length; o++) for (let c=0; c<outputs[o].length; c++) outputs[o][c].fill(0)
		if (!this.activeParts.size && this.eventIndex === this.events.length) return this.running
		if (!this.activeParts.size && this.events[this.eventIndex].time > currentTime+(frames-1)/sampleRate) return this.running
		if (this.mix.length < frames) this.mix = new Float64Array(frames)
		// Split the quantum only where an event lands, so notes keep their exact
		// sample offset while voices render in contiguous runs.
		let from = 0
		while (from < frames) {
			while (this.eventIndex < this.events.length && this.events[this.eventIndex].time <= currentTime+from/sampleRate) this.apply(this.events[this.eventIndex++])
			const to = this.eventIndex < this.events.length ? Math.max(from+1, this.dueAt(this.events[this.eventIndex], from+1, frames)) : frames
			if (this.activeParts.size) this.renderSpan(outputs, from, to)
			from = to
		}
		if (this.eventIndex === this.events.length) { this.events.length = 0; this.eventIndex = 0 }
		return this.running
	}
}

registerProcessor('photosynth-fm', FMProcessor)
