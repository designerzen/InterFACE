import { createCameraRate } from '../source/hardware/camera-frame-rate.js'

const createTrack = (frameRate = 30, max = 60) => ({
	applyConstraints: jest.fn(async () => {}),
	getCapabilities: () => ({ frameRate:{ max } }),
	getConstraints: () => ({ deviceId:{ exact:'a' }, frameRate:{ ideal:frameRate } }),
	getSettings: () => ({ width:640, height:480, frameRate }),
})
const good = { worker:true, accelerator:'webgpu', brightness:120, qualityLevel:0 }

test('raises a capable camera once, at its current size', () => {
	const rate = createCameraRate(), track = createTrack()
	for (let i = 0; i < 5; i++) rate.update({ track, ...good })
	expect(track.applyConstraints).toHaveBeenCalledTimes(1)
	expect(track.applyConstraints).toHaveBeenCalledWith({
		deviceId:{ exact:'a' }, width:{ exact:640 }, height:{ exact:480 }, frameRate:{ ideal:60 }
	})
})

test.each([
	['dim light', { brightness:50 }], ['main-thread tracking', { worker:false }],
	['CPU tracking', { accelerator:'wasm' }], ['a struggling machine', { qualityLevel:1 }],
	['no light reading', { brightness:undefined }],
])('leaves the camera alone with %s', (_, change) => {
	const rate = createCameraRate(), track = createTrack()
	rate.update({ track, ...good, ...change })
	expect(track.applyConstraints).not.toHaveBeenCalled()
})

test('leaves cameras that are already fast, or cannot be', () => {
	for (const track of [createTrack(60), createTrack(30, 30)]) {
		createCameraRate().update({ track, ...good })
		expect(track.applyConstraints).not.toHaveBeenCalled()
	}
})

test('drops back once when the room stays dim, and starts afresh for a new camera', () => {
	const rate = createCameraRate(), track = createTrack()
	rate.update({ track, ...good })
	rate.update({ track, ...good, brightness:20 })
	rate.update({ track, ...good, brightness:undefined })
	rate.update({ track, ...good, brightness:20 })
	expect(track.applyConstraints).toHaveBeenCalledTimes(1)
	rate.update({ track, ...good, brightness:20 })
	expect(track.applyConstraints).toHaveBeenLastCalledWith(expect.objectContaining({ frameRate:{ ideal:30 } }))
	rate.update({ track, ...good })
	expect(track.applyConstraints).toHaveBeenCalledTimes(2)
	const next = createTrack()
	rate.update({ track:next, ...good })
	expect(next.applyConstraints).toHaveBeenCalledTimes(1)
})

test('only sustained strain lowers the rate', () => {
	let time = 0
	const rate = createCameraRate({ now:() => time }), track = createTrack()
	rate.update({ track, ...good })
	rate.update({ track, ...good, qualityLevel:2 })
	time = 9000
	rate.update({ track, ...good, qualityLevel:0 })
	time = 12000
	rate.update({ track, ...good, qualityLevel:2 })
	expect(track.applyConstraints).toHaveBeenCalledTimes(1)
	time = 22000
	rate.update({ track, ...good, qualityLevel:2 })
	expect(track.applyConstraints).toHaveBeenCalledTimes(2)
})

test('a rate picked by hand wins, and zooming keeps the current rate', () => {
	const rate = createCameraRate(), track = createTrack()
	const manual = { frameRate:{ ideal:30 } }
	expect(rate.withRate(manual, track)).toBe(manual)
	rate.update({ track, ...good })
	expect(track.applyConstraints).not.toHaveBeenCalled()
	expect(rate.withRate({ advanced:[{ zoom:2 }] }, track)).toEqual({ advanced:[{ zoom:2 }], frameRate:{ ideal:30 } })
	rate.withRate({}, track)
	rate.update({ track, ...good })
	expect(track.applyConstraints).toHaveBeenCalledTimes(1)
})
