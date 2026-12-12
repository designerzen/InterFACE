/** @jest-environment jsdom */
import { jest, test, expect } from '@jest/globals'

jest.mock('../source/display/walls.js', () => ({
	createWalls: jest.fn(() => ({})),
	disposeWalls: jest.fn(),
	animateWallStripe: jest.fn()
}))
// Three is ESM-only, so provide just what an emoticon is built from
jest.mock('three', () => {
	class Vector { set(x, y, z){ Object.assign(this, { x, y, z }) } }
	class Scene { children = []; add(child){ this.children.push(child) } }
	class BufferGeometry { setAttribute(){} }
	class Material { constructor(){ this.color = { set(){} } } }
	class Mesh {
		visible = true
		position = new Vector()
		scale = new Vector()
		rotation = new Vector()
		constructor(geometry, material){ Object.assign(this, { geometry, material }) }
	}
	return { Scene, BufferGeometry, BufferAttribute: class {}, Mesh, Points: Mesh, MeshBasicMaterial: Material, PointsMaterial: Material }
})

import { Scene } from 'three'
import AbstractDisplay from '../source/display/display-abstract.js'
import DisplayThree from '../source/display/display-three-webgpu-particle.js'
import { hexToRgba, hslToHex, hslToRgba } from '../source/display/display-colour.js'
import { updateMirrorFrame } from '../source/display/mirror-stage.js'
import { createWalls } from '../source/display/walls.js'

test('shared colour conversions agree, wrap hues and can reuse their target', () => {
	expect(hslToHex(0, 100, 50)).toBe('#ff0000ff')
	expect(hslToHex(120, 100, 50, 0.5)).toBe('#00ff0080')
	expect(hslToHex(-120, 100, 50)).toBe(hslToHex(240, 100, 50))
	expect(hexToRgba('#00ff0080')).toEqual([0, 255, 0, 128])
	expect(hexToRgba('#00ff00')).toEqual([0, 255, 0, 255])
	const target = [0, 0, 0, 0]
	expect(hslToRgba(240, 100, 50, 2, target)).toBe(target)
	expect(target).toEqual([0, 0, 1, 1])
})

test('fractional sizes only resize a display once', () => {
	const display = new AbstractDisplay(document.createElement('canvas'), 100, 100)
	display.onResize = jest.fn()
	expect(display.setSize(640.7, 480.2)).toBe(true)
	expect(display.setSize(640.7, 480.2)).toBe(false)
	expect(display.onResize).toHaveBeenCalledTimes(1)
	expect([display.width, display.height]).toEqual([640, 480])
})

test('Three emoticons reuse their meshes as faces move and hide them when a face leaves', () => {
	const display = Object.create(DisplayThree.prototype)
	const scene = new Scene()
	Object.assign(display, { scene, emoticonMeshes: new Map() })
	const drawFaces = positions => {
		for (const x of positions) display.drawEmoticon(x, 100, '🙂', 0, 0, 0, 1, 5)
		display.hideUnusedEmoticons()
	}

	drawFaces([10, 200])
	const objects = scene.children.length
	for (let frame = 1; frame < 20; frame++) drawFaces([10 + frame, 200 + frame])
	expect(scene.children).toHaveLength(objects)
	expect(display.emoticonMeshes.size).toBe(2)

	drawFaces([42])
	const [first, second] = display.emoticonMeshes.values()
	expect(first.activeNoteMarker.visible).toBe(true)
	expect(second.activeNoteMarker.visible).toBe(false)
	expect(second.meshes.some(mesh => mesh.visible)).toBe(false)
})

test('Mirror walls are rebuilt only when their framing changes', () => {
	const host = {
		scene: { add: jest.fn() },
		camera: { aspect: 1.5, fov: 40, zoom: 1, parent: {}, add: jest.fn() },
		options: {}
	}
	updateMirrorFrame(host)
	updateMirrorFrame(host)
	expect(createWalls).toHaveBeenCalledTimes(1)
	host.camera.aspect = 2
	updateMirrorFrame(host)
	expect(createWalls).toHaveBeenCalledTimes(2)
	host.mirrorCalibration = { targetDiam: 2, aspect: .75, targetX: 0, targetY: 0, targetZ: 0 }
	updateMirrorFrame(host)
	updateMirrorFrame(host)
	expect(createWalls).toHaveBeenCalledTimes(3)
	host.options.wallDepthScale = 3
	updateMirrorFrame(host)
	expect(createWalls).toHaveBeenCalledTimes(4)
	expect(createWalls.mock.lastCall[1].wallDepth).toBe(6)
})
