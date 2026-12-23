import test from 'node:test'
import assert from 'node:assert/strict'
import { injectValues, isOnDemand } from '../actions/offline-policy.mjs'

const MB = 1024 * 1024

test('everything needed to start tracking and play is installed', () => {
	for (const url of [
		'app.html', 'app.1a2b3c4d.js', 'source.1a2b3c4d.js', 'source.1a2b3c4d.css', 'face_landmarker.f40deb32.task',
		'@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm', '@litertjs/litert_wasm_internal.wasm',
		'assets/audio/acoustics/EMT140-Plate/emt_140_bright_4.wav',
	]) assert.equal(isOnDemand(url, 20 * MB), false, url)
	assert.equal(isOnDemand('display-canvas-2d.1a2b3c4d.js', 200_000), false)
})

test('large optional files wait until they are used', () => {
	for (const url of [
		'ict-facekit.1cba3e4e.glb', 'display-babylon-3d.d137989a.js', 'kokoro.worker.ebe40d2c.js', 'hand_landmarker.756df140.task',
		'@mediapipe/tasks-vision/wasm/vision_wasm_nosimd_internal.wasm', '@litertjs/litert_wasm_jspi_internal.wasm',
	]) assert.equal(isOnDemand(url, 2 * MB), true, url)
})

test('a missing service worker placeholder stops the build', () => {
	assert.equal(injectValues('const a=self.__A__', { 'self.__A__':[1] }), 'const a=[1]')
	assert.throws(() => injectValues('const a=1', { 'self.__A__':[] }), /Expected one/)
})
