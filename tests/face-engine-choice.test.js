import { probeHardwareWebGPU, resolveFaceModelType } from '../source/models/face-engine-choice.js'
import { readFileSync } from 'node:fs'

const gpuWith = (adapter, rejects = false) => ({
	requestAdapter: jest.fn(async () => {
		if (rejects) throw new Error('blocked')
		return adapter
	})
})

describe('WebGPU test', () => {
	test('a hardware adapter passes', async () => {
		await expect(probeHardwareWebGPU(gpuWith({ info: { vendor: 'nvidia', architecture: 'ampere' } }))).resolves.toBe(true)
	})

	test.each([
		['no WebGPU', undefined],
		['no adapter', gpuWith(null)],
		['a refused adapter', gpuWith(null, true)],
		['a fallback adapter', gpuWith({ isFallbackAdapter: true, info: {} })],
		['a fallback adapter flagged in its info', gpuWith({ info: { isFallbackAdapter: true } })],
		['SwiftShader', gpuWith({ info: { vendor: 'google', architecture: 'swiftshader' } })],
		['Microsoft Basic Render Driver', gpuWith({ info: { vendor: 'microsoft', description: 'Microsoft Basic Render Driver' } })],
		['llvmpipe', gpuWith({ info: { vendor: 'mesa', device: 'llvmpipe (LLVM 17.0.6, 256 bits)' } })],
	])('%s fails', async (_, gpu) => {
		await expect(probeHardwareWebGPU(gpu)).resolves.toBe(false)
	})
})

describe('face engine choice', () => {
	test('auto is the default and follows the WebGPU test', async () => {
		// options.js imports Parcel-only modules, so read its default from the source
		expect(readFileSync('source/settings/options.js', 'utf8')).toMatch(/\bfaceModel:\s*'auto'/)
		await expect(resolveFaceModelType('auto', async () => true)).resolves.toBe('face-gpu')
		await expect(resolveFaceModelType('auto', async () => false)).resolves.toBe('face')
		await expect(resolveFaceModelType(undefined, async () => true)).resolves.toBe('face-gpu')
	})

	test('an explicit choice skips the test', async () => {
		const probe = jest.fn(async () => true)
		await expect(resolveFaceModelType('mediapipe', probe)).resolves.toBe('face')
		for (const choice of ['gpu', 'LiteRT', 'webgpu']) await expect(resolveFaceModelType(choice, probe)).resolves.toBe('face-gpu')
		expect(probe).not.toHaveBeenCalled()
	})
})
