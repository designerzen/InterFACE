import { CANVAS_MTV_MODES, FACE_BRUSH, LIGHT_MY_FIRE, LET_IT_SNOW, getCanvasMTVOffset, isCanvasMTVMode } from '../source/visual/canvas-mtv.js'
import { sampleAmplitude } from '../source/audio/audio-visual.js'

test('Face Brush Painting keeps the saved disco id and Light My Fire sits beside it', () => {
	expect(CANVAS_MTV_MODES.map(mode => [mode.id, mode.label])).toEqual([[FACE_BRUSH, 'Face Brush Painting'], [LIGHT_MY_FIRE, 'Light My Fire'], [LET_IT_SNOW, 'Let It Snow']])
	expect(FACE_BRUSH).toBe('disco')
	expect(isCanvasMTVMode('fire')).toBe(true)
	expect(isCanvasMTVMode('butterchurn')).toBe(false)
})

test('Face Brush Painting is steered by the eyes as before', () => {
	expect(getCanvasMTVOffset(FACE_BRUSH, { frame:0, pan:{ x:1, y:0.5 } })).toEqual({ offsetX:-7, offsetY:-4 * 0.5 + 1 })
})

test('Light My Fire always rises and sways wider and faster as the music gets louder', () => {
	const frames = Array.from({ length:120 }, (_, frame) => frame)
	const sway = level => Math.max(...frames.map(frame => Math.abs(getCanvasMTVOffset(LIGHT_MY_FIRE, { frame, level }).offsetX)))
	for (const level of [0, 0.5, 1]) for (const frame of frames) expect(getCanvasMTVOffset(LIGHT_MY_FIRE, { frame, level }).offsetY).toBeLessThan(0)
	expect(sway(0)).toBe(0)
	expect(sway(1)).toBeGreaterThan(sway(0.2) * 4)
	expect(getCanvasMTVOffset(LIGHT_MY_FIRE, { frame:0, level:1 }).offsetY).toBeLessThan(getCanvasMTVOffset(LIGHT_MY_FIRE, { frame:0, level:0 }).offsetY)
})

test('the eyes do not steer Light My Fire, only the music does', () => {
	for (const frame of [0, 7, 42]) {
		const still = getCanvasMTVOffset(LIGHT_MY_FIRE, { frame, level:0.5, pan:{ x:0, y:0 } })
		expect(getCanvasMTVOffset(LIGHT_MY_FIRE, { frame, level:0.5, pan:{ x:1, y:-1 } })).toEqual(still)
	}
})

test('Let It Snow always falls, faster as the music gets louder, and ignores the eyes', () => {
	for (const level of [0, 0.5, 1]) for (const frame of [0, 7, 42]) {
		const offset = getCanvasMTVOffset(LET_IT_SNOW, { frame, level })
		expect(offset.offsetY).toBeGreaterThan(0)
		expect(getCanvasMTVOffset(LET_IT_SNOW, { frame, level, pan:{ x:1, y:-1 } })).toEqual(offset)
	}
	expect(getCanvasMTVOffset(LET_IT_SNOW, { frame:0, level:1 }).offsetY).toBeGreaterThan(getCanvasMTVOffset(LET_IT_SNOW, { frame:0, level:0 }).offsetY)
})

test('amplitude is silent without an analyser and rises with the signal', () => {
	const analyser = value => ({ fftSize:32, getByteTimeDomainData:data => data.fill(value) })
	expect(sampleAmplitude()).toBe(0)
	expect(sampleAmplitude(analyser(128))).toBe(0)
	expect(sampleAmplitude(analyser(160))).toBeCloseTo(0.75)
	expect(sampleAmplitude(analyser(255))).toBe(1)
})
