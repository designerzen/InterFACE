import { readModelOutputs } from '../source/models/read-model-outputs.js'

const tensor = data => ({ data: jest.fn(data), delete: jest.fn() })

test('starts needed reads together, preserves order and releases unused outputs', async () => {
	let finish
	const first = new Promise(resolve => { finish = resolve })
	const outputs = [tensor(() => first), tensor(() => [2]), tensor(() => [3])]
	const result = readModelOutputs(outputs, 2)
	expect(outputs[1].data).toHaveBeenCalledTimes(1)
	expect(outputs[2].data).not.toHaveBeenCalled()
	finish([1])
	expect(await result).toEqual([Float32Array.of(1), Float32Array.of(2)])
	for (const output of outputs) expect(output.delete).toHaveBeenCalledTimes(1)
})

test('a failed read waits for outstanding GPU copies before freeing tensors', async () => {
	let finish
	const pending = new Promise(resolve => { finish = resolve })
	const outputs = [tensor(() => { throw new Error('device lost') }), tensor(() => pending)]
	const result = readModelOutputs(outputs)
	await Promise.resolve()
	for (const output of outputs) expect(output.delete).not.toHaveBeenCalled()
	finish([2])
	await expect(result).rejects.toThrow('device lost')
	for (const output of outputs) expect(output.delete).toHaveBeenCalledTimes(1)
})

test('single-output models copy their data before releasing tensor memory', async () => {
	const buffer = Float32Array.of(42)
	const output = tensor(() => buffer)
	output.delete.mockImplementation(() => buffer.fill(0))
	expect(await readModelOutputs([output])).toEqual([Float32Array.of(42)])
	expect(buffer[0]).toBe(0)
})
