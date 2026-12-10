import { FMVoice } from '../fm-engine.js'

class FMProcessor extends AudioWorkletProcessor {
	constructor(){
		super()
		this.parts = new Map()
		this.activeParts = new Set()
		// Array copies of activeParts and each part's voices, so the sample loop
		// never creates iterators. null means rebuild before next use.
		this.partList = null
		this.events = []
		this.eventIndex = 0
		this.running = true
		this.port.onmessage = ({data}) => {
			if (data.type === 'destroy') { this.running = false; this.parts.clear(); this.activeParts.clear(); this.partList = null; this.events.length = 0; this.eventIndex = 0; return }
			if (data.type === 'panic' || data.type === 'releasePart') {
				const part = this.parts.get(data.part)
				if (part) {
					part.voices.clear()
					part.voiceList = null
					part.bend = 0
					this.activeParts.delete(part)
					this.partList = null
				}
				if (data.type === 'releasePart') this.parts.delete(data.part)
				this.events = this.events.slice(this.eventIndex).filter(event => event.part !== data.part)
				this.eventIndex = 0
				return
			}
			let part = this.parts.get(data.part)
			if (!part) { part = {id:data.part, voices:new Map(), voiceList:null, bend:0, patch:null}; this.parts.set(data.part, part) }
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
				part.voiceList = null
				this.activeParts.add(part)
				this.partList = null
				break
			case 'off': part.voices.get(event.note)?.release(); break
			case 'bend': part.bend = event.value; break
		}
	}
	process(inputs, outputs){
		const frames = outputs[0]?.[0]?.length ?? 128
		for (let o=0; o<outputs.length; o++) for (let c=0; c<outputs[o].length; c++) outputs[o][c].fill(0)
		if (!this.activeParts.size && this.eventIndex === this.events.length) return this.running
		if (!this.activeParts.size && this.events[this.eventIndex].time > currentTime+(frames-1)/sampleRate) return this.running
		for (let i=0; i<frames; i++) {
			const time = currentTime+i/sampleRate
			while (this.eventIndex < this.events.length && this.events[this.eventIndex].time <= time) this.apply(this.events[this.eventIndex++])
			const parts = this.partList ??= Array.from(this.activeParts)
			for (let n=0; n<parts.length; n++) {
				const part = parts[n]
				const voices = part.voiceList ??= Array.from(part.voices.values())
				let sample = 0
				for (let v=0; v<voices.length; v++) {
					const voice = voices[v]
					sample += voice.next(part.bend)
					if (voice.finished) { part.voices.delete(voice.note); part.voiceList = null }
				}
				const channels = outputs[part.id]
				if (channels) {
					const output = Math.tanh(sample)
					for (let c=0; c<channels.length; c++) channels[c][i] = output
				}
				if (!part.voices.size) { this.activeParts.delete(part); this.partList = null }
			}
		}
		if (this.eventIndex === this.events.length) { this.events.length = 0; this.eventIndex = 0 }
		return this.running
	}
}

registerProcessor('photosynth-fm', FMProcessor)
