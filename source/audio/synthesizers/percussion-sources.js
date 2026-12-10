// Keep the gain/filter graph and noise buffers, but release one-shot sources
// on the audio clock. A roll extends its current sources instead of allocating
// new nodes for every strike. There are no timers or per-hit ended closures.
export const createPercussionSources = (context, initialNodes, destinations, offsets=[]) => {
	const groups = new Set()
	let current = { nodes:initialNodes, started:false, endAt:0 }
	const watch = group => {
		let remaining = group.nodes.length
		for (const node of group.nodes) {
			node.onended = () => {
				node.disconnect()
				if (--remaining === 0) groups.delete(group)
			}
		}
	}
	watch(current)
	const stop = (duration=0, at=context.currentTime) => {
		const endAt = Math.max(context.currentTime, at) + Math.max(0, duration)
		for (const group of groups) {
			if (endAt >= group.endAt) continue
			group.endAt = endAt
			for (const node of group.nodes) node.stop(endAt)
		}
	}
	return {
		start(time, endAt) {
			// An immediate strike can arrive after a lookahead strike was queued.
			// Its envelope replaces that automation, so retire the queued sources
			// and start replacements now instead of waiting for their future start.
			if (current.started && time < current.startAt) stop(0, time)
			if (current.started && time >= current.endAt) {
				const nodes = current.nodes.map((previous, index) => {
					const node = previous.frequency ? context.createOscillator() : context.createBufferSource()
					if (previous.frequency) node.type = previous.type
					else { node.buffer = previous.buffer; node.loop = previous.loop }
					for (const destination of destinations[index]) node.connect(destination)
					return node
				})
				current = { nodes, started:false, endAt:0 }
				watch(current)
			}
			if (!current.started) {
				current.startAt = time
				for (let index=0; index<current.nodes.length; index++) {
					const offset = offsets[index]
					if (offset) current.nodes[index].start(time, offset())
					else current.nodes[index].start(time)
				}
				current.started = true
				groups.add(current)
			}
			current.endAt = endAt
			for (const node of current.nodes) node.stop(endAt)
			return current.nodes
		},
		stop,
	}
}
