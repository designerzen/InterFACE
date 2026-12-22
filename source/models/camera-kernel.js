import { adjusted, lightingVersion, tones } from './camera-lighting.js'

// Invert the Canvas2D crop matrix, then normalise to camera texture coordinates.
export const inverseCrop = ({ a, b, c, d, e, f }, width, height) => {
	const det = a*d - b*c
	return [d/det/width, -c/det/width, (c*f-d*e)/det/width,
		-b/det/height, a/det/height, (b*e-a*f)/det/height]
}

const shader = `
@group(0) @binding(0) var frame: texture_external;
@group(0) @binding(1) var linearSampler: sampler;
@group(0) @binding(2) var<storage, read> p: array<f32>;
@group(0) @binding(3) var<storage, read_write> rgb: array<f32>;
fn tone(x:f32) -> f32 {
	if (p[8] == 0.0) { return x; }
	return p[9u + u32(round(clamp(x, 0.0, 1.0) * 255.0))];
}
@compute @workgroup_size(8,8)
fn main(@builtin(global_invocation_id) id:vec3u) {
	let size = u32(p[6]);
	if (id.x >= size || id.y >= size) { return; }
	let pixel = vec3f(vec2f(id.xy) + 0.5, 1.0);
	let uv = vec2f(dot(pixel, vec3f(p[0],p[1],p[2])), dot(pixel, vec3f(p[3],p[4],p[5])));
	var colour = vec3f(0.0);
	if (all(uv >= vec2f(0.0)) && all(uv < vec2f(1.0))) {
		let src = textureSampleBaseClampToEdge(frame, linearSampler, uv);
		colour = vec3f(tone(src.r), tone(src.g), tone(src.b));
	}
	let index = 3u * (id.y * size + id.x);
	colour = colour * (1.0 - p[7]) + p[7];
	rgb[index] = colour.r;
	rgb[index+1u] = colour.g;
	rgb[index+2u] = colour.b;
}`

export const createCameraKernel = async (device, maxSize) => {
	const pipeline = await device.createComputePipelineAsync({
		layout:'auto', compute:{ module:device.createShaderModule({code:shader}), entryPoint:'main' }
	})
	const sampler = device.createSampler({ minFilter:'linear', magFilter:'linear' })
	const data = new Float32Array(265)
	const header = data.subarray(0, 9)
	const params = device.createBuffer({size:data.byteLength, usage:GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST})
	// Jobs are serial. Keep one exact-size input buffer for each of the two models.
	const buffers = new Map()
	let uploadedToneVersion = -1
	return (frame, transform, size, min) => {
		if (size > maxSize) throw new Error('Unexpected camera model dimensions')
		if (!buffers.has(size)) buffers.set(size, device.createBuffer({
			size:size*size*3*4, usage:GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST
		}))
		const buffer = buffers.get(size)
		data.set(inverseCrop(transform, frame.displayWidth, frame.displayHeight))
		data[6] = size
		data[7] = min
		data[8] = Number(adjusted)
		if (adjusted && uploadedToneVersion !== lightingVersion) {
			for (let i=0; i<256; i++) data[9+i] = tones[i]/255
			uploadedToneVersion = lightingVersion
			device.queue.writeBuffer(params, 0, data)
		} else {
			device.queue.writeBuffer(params, 0, header)
		}
		const group = device.createBindGroup({layout:pipeline.getBindGroupLayout(0), entries:[
			{binding:0, resource:device.importExternalTexture({source:frame})},
			{binding:1, resource:sampler},
			{binding:2, resource:{buffer:params}},
			{binding:3, resource:{buffer}}
		]})
		const encoder = device.createCommandEncoder()
		const pass = encoder.beginComputePass()
		pass.setPipeline(pipeline)
		pass.setBindGroup(0, group)
		pass.dispatchWorkgroups(Math.ceil(size/8), Math.ceil(size/8))
		pass.end()
		device.queue.submit([encoder.finish()])
		return buffer
	}
}
