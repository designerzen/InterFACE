import { createPercussionSources } from '../source/audio/synthesizers/percussion-sources.js'

const createContext = () => {
	const nodes = []
	const make = properties => {
		const node = { start:jest.fn(), stop:jest.fn(), connect:jest.fn(), disconnect:jest.fn(), ...properties }
		nodes.push(node)
		return node
	}
	return {
		currentTime:1, nodes,
		createOscillator:jest.fn(() => make({ frequency:{ value:440 }, type:'sine' })),
		createBufferSource:jest.fn(() => make({ buffer:null, loop:false })),
	}
}

const setup = () => {
	const context = createContext()
	const oscillator = context.createOscillator()
	oscillator.type = 'triangle'
	const noise = context.createBufferSource()
	noise.buffer = { duration:4 }
	noise.loop = true
	const destinations = [[{}], [{}, {}]]
	const sources = createPercussionSources(context, [oscillator, noise], destinations)
	return { context, oscillator, noise, sources, destinations }
}

test('rolls extend the existing sources without allocating more nodes or callbacks', () => {
	const { context, oscillator, noise, sources } = setup()
	const ended = oscillator.onended
	for (let hit=0; hit<100; hit++) sources.start(1 + hit * 0.02, 1.5 + hit * 0.02)

	expect(context.nodes).toHaveLength(2)
	expect(oscillator.start).toHaveBeenCalledTimes(1)
	expect(noise.start).toHaveBeenCalledTimes(1)
	expect(oscillator.onended).toBe(ended)
	expect(oscillator.stop).toHaveBeenLastCalledWith(3.48)
	oscillator.onended()
	noise.onended()
	expect(oscillator.disconnect).toHaveBeenCalledTimes(1)
	expect(noise.disconnect).toHaveBeenCalledTimes(1)
})

test('a scheduled gap gets fresh sources while retaining the graph and noise buffer', () => {
	const { context, oscillator, noise, sources, destinations } = setup()
	sources.start(1.1, 1.3)
	const next = sources.start(1.5, 1.8)
	expect(context.nodes).toHaveLength(4)
	expect(next[0].type).toBe('triangle')
	expect(next[1].buffer).toBe(noise.buffer)
	expect(next[1].loop).toBe(true)
	expect(next[0].connect).toHaveBeenCalledWith(destinations[0][0])
	expect(next[1].connect).toHaveBeenCalledTimes(2)
	expect(oscillator.stop).toHaveBeenLastCalledWith(1.3)
	// An ended callback for the first hit must not disconnect its replacement.
	oscillator.onended()
	noise.onended()
	expect(next[0].disconnect).not.toHaveBeenCalled()
	expect(next[0].start).toHaveBeenCalledWith(1.5)
})

test('cleanup is independent of delayed main-thread ended callbacks', () => {
	const { context, sources } = setup()
	sources.start(1, 1.2)
	context.currentTime = 2
	const next = sources.start(2, 2.2)
	expect(context.nodes).toHaveLength(4)
	expect(next[0].start).toHaveBeenCalledWith(2)
	expect(next[0].stop).toHaveBeenCalledWith(2.2)
})

test('choke stops every queued group at the release, including unstarted hits', () => {
	const { context, oscillator, sources } = setup()
	sources.start(1.1, 1.5)
	const next = sources.start(2, 2.5)
	sources.stop(0.005, 1.2)
	expect(oscillator.stop.mock.calls.at(-1)[0]).toBeCloseTo(1.205)
	expect(next[0].stop.mock.calls.at(-1)[0]).toBeCloseTo(1.205)
	// Restart after cancellation cannot attempt to start a spent oscillator.
	context.currentTime = 1.3
	const restarted = sources.start(1.3, 1.7)
	expect(restarted[0]).not.toBe(next[0])
	expect(restarted[0].start).toHaveBeenCalledTimes(1)
})

test('a choke cannot extend an already shorter decay or start an unused voice', () => {
	const { oscillator, sources } = setup()
	sources.stop()
	expect(oscillator.start).not.toHaveBeenCalled()
	expect(oscillator.stop).not.toHaveBeenCalled()
	sources.start(1.1, 1.3)
	sources.stop(0.5, 1.2)
	expect(oscillator.stop).toHaveBeenLastCalledWith(1.3)
})

test('an immediate strike replaces a source queued to start later', () => {
	const { oscillator, sources } = setup()
	sources.start(1.2, 1.5)
	const immediate = sources.start(1.01, 1.3)
	expect(oscillator.stop).toHaveBeenLastCalledWith(1.01)
	expect(immediate[0]).not.toBe(oscillator)
	expect(immediate[0].start).toHaveBeenCalledWith(1.01)
})

test('non-finite stop times fall back to start time so sources cannot ring forever', () => {
	const { oscillator, sources } = setup()
	sources.start(1.1, Number.NaN)
	expect(oscillator.start).toHaveBeenCalledWith(1.1)
	expect(oscillator.stop).toHaveBeenCalledWith(1.1)
})
