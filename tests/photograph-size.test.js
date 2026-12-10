jest.mock('../source/visual/2d', () => ({ takePhotograph: () => 'data:image/png;base64,AAAA' }))

import { createPhotographElement } from '../source/dom/photographs.js'

test('a photograph keeps the size of the canvas it came from', () => {
	const image = createPhotographElement({ width: 1280, height: 720 }).querySelector('img')
	expect(image.getAttribute('width')).toBe('1280')
	expect(image.getAttribute('height')).toBe('720')
})

test.each([
	{},
	{ width: 0, height: 0 },
	{ width: NaN, height: undefined }
])('no size attributes are written for a canvas sized %p', canvas => {
	const image = createPhotographElement(canvas).querySelector('img')
	expect(image.hasAttribute('width')).toBe(false)
	expect(image.hasAttribute('height')).toBe(false)
})
