jest.mock('@chenglou/pretext', () => ({
	prepareWithSegments:text => text,
	layoutWithLines:text => ({ lines:text.split('\n').map(line => ({ text:line, width:line.length * 8 })) }),
}))

import DisplayOverlay2d from '../source/display/display-overlay-2d.js'

const context = () => ({
	save:jest.fn(), restore:jest.fn(), fillText:jest.fn(), strokeText:jest.fn(),
	drawImage:jest.fn(), clearRect:jest.fn()
})

const fonts = Object.getOwnPropertyDescriptor(document, 'fonts')
let overlay, raster, check
beforeEach(() => {
	raster = context()
	check = jest.fn(() => true)
	Object.defineProperty(document, 'fonts', { configurable:true, value:{ check } })
	jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(raster)
	overlay = Object.assign(Object.create(DisplayOverlay2d.prototype), {
		context:context(), canvas:{ width:640, height:480 }, canvasHeight:480,
		instrumentSprites:new Map(), dirtyRects:[], noteParticles:[]
	})
})

afterEach(() => {
	jest.restoreAllMocks()
	if (fonts) Object.defineProperty(document, 'fonts', fonts)
	else delete document.fonts
})

test('moving a label reuses its pixels and keeps the original suffix and shadow', () => {
	overlay.drawInstrument(100, 50, 'Piano', 'Select', 12)
	overlay.drawInstrument(123, 58, 'Piano', 'Select', 12)
	expect(raster.fillText).toHaveBeenCalledTimes(1)
	expect(raster.fillText.mock.calls[0][0]).toBe('PIANO- Select')
	expect(raster.shadowOffsetX).toBeGreaterThan(0)
	const [[first, x, y], [second, left, top]] = overlay.context.drawImage.mock.calls
	expect(second).toBe(first)
	expect([left - x, top - y]).toEqual([23, 8])
	overlay.drawInstrument(123, 58, 'Piano', '*', 12)
	overlay.drawInstrument(123, 58, 'Piano', '*', 16)
	expect(raster.fillText).toHaveBeenCalledTimes(3)
	for (let i = 1; i < 20; i++) overlay.drawInstrument(123, 58, 'Loading', i, 12)
	expect(overlay.instrumentSprites.size).toBe(8)
})

test('leaving the frame clears the last label without rasterising offscreen text', () => {
	overlay.drawInstrument(100, 50, 'Piano', '', 12)
	overlay.clearDirty()
	overlay.drawInstrument(100, -50, 'Flute', '', 12)
	overlay.drawInstrument(100, 530, 'Bass', '', 12)
	overlay.flushFrame()
	expect(overlay.context.clearRect).toHaveBeenCalledTimes(1)
	expect(overlay.instrumentSprites.size).toBe(1)
	expect(overlay.dirtyRects).toHaveLength(0)
	overlay.drawInstrument(100, -2, 'Flute', '', 12)
	expect(overlay.context.drawImage).toHaveBeenCalledTimes(2)
})

test('loading fonts, multiline text and oversized labels use the direct rendering path', () => {
	check.mockReturnValueOnce(false)
	overlay.drawInstrument(100, 50, 'Piano')
	overlay.drawInstrument(100, 50, 'A\nB')
	overlay.drawInstrument(100, 50, 'X'.repeat(200))
	expect(overlay.instrumentSprites.size).toBe(0)
	expect(overlay.context.fillText).toHaveBeenCalledTimes(4)
	overlay.drawInstrument(100, 50, 'Piano')
	expect(overlay.instrumentSprites.size).toBe(1)
})
