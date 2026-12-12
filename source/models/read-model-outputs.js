/**
 * Queue independent GPU readbacks together. The face landmarker also emits
 * an unused auxiliary score after its landmarks and presence flag.
 * Keep tensors alive until every requested read settles, even on failure.
 */
export const readModelOutputs = async (outputs, count = outputs.length) => {
	try {
		if (count === 1) return [Float32Array.from(await outputs[0].data())]
		const reads = outputs.slice(0, count).map(async output => Float32Array.from(await output.data()))
		const settled = await Promise.allSettled(reads)
		return settled.map(result => {
			if (result.status === 'rejected') throw result.reason
			return result.value
		})
	} finally {
		for (const output of outputs) output.delete()
	}
}
