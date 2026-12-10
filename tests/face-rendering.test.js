jest.mock('../source/visual/2d.face-features.js', () => ({ drawFaceFeatures:jest.fn() }))

import { drawFace } from '../source/visual/2d.face.js'
import { drawFaceFeatures } from '../source/visual/2d.face-features.js'

const context = { canvas:{ width:640, height:480 } }
const faceLandmarker = { FACE_LANDMARKS_TESSELATION:[], FACE_LANDMARKS_FACE_OVAL:[] }
const createDrawingUtils = () => ({ drawConnectors:jest.fn(), drawLandmarks:jest.fn() })
const createPerson = () => ({ options:{ drawMask:true, drawNodes:true }, data:{ faceLandmarks:[{ x:.1, y:.2, z:.3 }, { x:.5, y:.6, z:.7 }] } })

test('only subdivides node masks, keeping mesh landmark indices intact', () => {
	const person = createPerson()
	const utils = createDrawingUtils()
	person.options = { drawMask:true, drawMesh:true }
	drawFace(context, person, false, {}, utils, faceLandmarker, { geometrySubdivisions:3 })
	expect(utils.drawConnectors.mock.calls[0][0]).toBe(person.data.faceLandmarks)
	expect(utils.drawLandmarks).not.toHaveBeenCalled()
})

test('reuses node subdivision data and refreshes coordinates between frames', () => {
	const person = createPerson()
	const utils = createDrawingUtils()
	drawFace(context, person, false, {}, utils, faceLandmarker, { geometrySubdivisions:2 })
	const points = utils.drawLandmarks.mock.calls[0][0]
	const midpoint = points[1]
	person.data.faceLandmarks = [{ x:.2, y:.4 }, { x:.6, y:.8 }]
	drawFace(context, person, false, {}, utils, faceLandmarker, { geometrySubdivisions:2 })
	expect(utils.drawLandmarks.mock.calls[1][0]).toBe(points)
	expect(points[1]).toBe(midpoint)
	expect(midpoint.x).toBeCloseTo(.3)
	expect(midpoint.y).toBeCloseTo(.5)
	expect(midpoint.z).toBeUndefined()
})

test('skips coordinate traversal when only facial features are visible', () => {
	const person = createPerson()
	person.options = { drawMask:false }
	Object.defineProperty(person.data.faceLandmarks[0], 'x', { get:() => { throw new Error('unneeded coordinate traversal') } })
	const utils = createDrawingUtils()
	drawFace(context, person, false, {}, utils, faceLandmarker, { geometrySubdivisions:3 })
	expect(drawFaceFeatures).toHaveBeenCalled()
	expect(utils.drawLandmarks).not.toHaveBeenCalled()
	expect(utils.drawConnectors).not.toHaveBeenCalled()
})

test('normalizes pixel landmarks for masks without changing the prediction', () => {
	const person = createPerson()
	person.data.faceLandmarks = [{ x:320, y:240, z:64 }]
	const utils = createDrawingUtils()
	drawFace(context, person, false, {}, utils, faceLandmarker)
	expect(utils.drawLandmarks.mock.calls[0][0]).toEqual([{ x:.5, y:.5, z:.1 }])
	expect(person.data.faceLandmarks[0].x).toBe(320)
})
