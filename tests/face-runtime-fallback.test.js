import { jest } from '@jest/globals'
import { createFallbackPredictor } from '../source/models/face-runtime-fallback.js'

const createPredictor = (result, metrics) => {
	const predict = jest.fn(async () => {
		if (result instanceof Error) throw result
		return result
	})
	predict.lastMetrics = metrics
	predict.setOptions = jest.fn()
	return predict
}

describe('face runtime fallback', () => {
	let warn, error
	beforeEach(() => {
		warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
		error = jest.spyOn(console, 'error').mockImplementation(() => {})
	})
	afterEach(() => {
		warn.mockRestore()
		error.mockRestore()
	})

	test('passes results, metrics and options through while the primary works', async () => {
		const primary = createPredictor(['face'], { accelerator: 'webgpu' })
		const loadFallback = jest.fn()
		const predict = createFallbackPredictor(primary, loadFallback)
		await expect(predict(1)).resolves.toEqual(['face'])
		expect(primary).toHaveBeenCalledWith(1)
		expect(predict.lastMetrics.accelerator).toBe('webgpu')
		predict.setOptions({ numFaces: 2 })
		expect(primary.setOptions).toHaveBeenCalledWith({ numFaces: 2 })
		expect(loadFallback).not.toHaveBeenCalled()
	})

	test('an occasional failure does not switch engines', async () => {
		const primary = createPredictor(new Error('glitch'))
		const loadFallback = jest.fn()
		const predict = createFallbackPredictor(primary, loadFallback, 3)
		await expect(predict()).rejects.toThrow('glitch')
		await expect(predict()).rejects.toThrow('glitch')
		primary.mockResolvedValueOnce([])
		await expect(predict()).resolves.toEqual([])
		await expect(predict()).rejects.toThrow('glitch')
		expect(loadFallback).not.toHaveBeenCalled()
	})

	test('repeated failures switch to the fallback, which then serves frames', async () => {
		const primary = createPredictor(new Error('device lost'), { accelerator: 'webgpu' })
		const fallback = createPredictor(['mediapipe face'], { accelerator: 'mediapipe' })
		const predict = createFallbackPredictor(primary, async () => fallback, 3)
		for (let i = 0; i < 3; i++) await expect(predict()).rejects.toThrow('device lost')
		// frames that arrive while it loads are rejected rather than queued
		await expect(predict()).rejects.toThrow('switching')
		await new Promise(resolve => setTimeout(resolve))
		await expect(predict()).resolves.toEqual(['mediapipe face'])
		expect(predict.lastMetrics.accelerator).toBe('mediapipe')
		predict.setOptions({ numFaces: 1 })
		expect(fallback.setOptions).toHaveBeenCalledWith({ numFaces: 1 })
		expect(primary).toHaveBeenCalledTimes(3)
	})

	test('repeated frames served from cache between failures do not hide them', async () => {
		const metrics = { didRun: false }
		const primary = createPredictor(new Error('inference failed'), metrics)
		const loadFallback = jest.fn(async () => createPredictor([]))
		const predict = createFallbackPredictor(primary, loadFallback, 3)
		for (let i = 0; i < 3; i++)
		{
			await expect(predict()).rejects.toThrow('inference failed')
			// the next display frame repeats the video frame and returns the cached faces
			primary.mockResolvedValueOnce(['stale face'])
			if (i < 2) await expect(predict()).resolves.toEqual(['stale face'])
		}
		expect(loadFallback).toHaveBeenCalledTimes(1)
	})

	test('a fallback that cannot load is tried only once', async () => {
		const primary = createPredictor(new Error('device lost'))
		const loadFallback = jest.fn(async () => { throw new Error('no wasm') })
		const predict = createFallbackPredictor(primary, loadFallback, 1)
		await expect(predict()).rejects.toThrow('device lost')
		await new Promise(resolve => setTimeout(resolve))
		for (let i = 0; i < 3; i++) await expect(predict()).rejects.toThrow('device lost')
		expect(loadFallback).toHaveBeenCalledTimes(1)
	})
})
