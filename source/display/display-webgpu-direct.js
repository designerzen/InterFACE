/**
 * WebGPU implementation for 3D landmarks
 * Based on working TypeScript implementation from displays/DisplayWebGPU.ts
 */

import AbstractDisplay from './display-abstract.js'
import { DISPLAY_WEB_GPU_3D } from './display-types.js'
import { UPDATE_FACE_BUTTON_AFTER_FRAMES } from '../settings/options.displays.js'
import { createKeypointSubdivider } from '../models/keypoint-subdivision.js'
import { getLandmarkOpacity, getPredictionLandmarks } from './display-landmarks.js'
import { hexToRgba, hslToHex, hslToRgba } from './display-colour.js'
import { applyWebGPUParticleMarch } from './webgpu-particle-motion.js'
import { WebGPUPaint } from './webgpu-paint.js'

const DEFAULT_OPTIONS_DISPLAY_WEBGPU_3D = {
	debug: false,
	stats: false,
	resize: true,
	updateFaceButtonAfter: UPDATE_FACE_BUTTON_AFTER_FRAMES,
	opacity: 1,
	dotSize: 1.75,
	geometrySubdivisions: 0
}

export default class DisplayWebGPU extends AbstractDisplay {
	// Faces are drawn one at a time and copied straight into GPU buffers, so one
	// reusable subdivision workspace per display avoids per-frame point objects
	subdividePoints = createKeypointSubdivider()


	name = DISPLAY_WEB_GPU_3D
	transparentCanvas = true

	get type() {
		return DISPLAY_WEB_GPU_3D
	}

	// WebGPU resources
	context = null
	device = null
	pipeline = null
	uniformBuffer = null
	bindGroup = null
	vertexBuffer = null
	vertexBufferSize = 0

	// DPR tracking
	dpr = 1
	pointData = null
	_uniformData = new Float32Array(8)
	_pointBuffer = null
	lastColour = '#ffffff'
	frameHasDrawn = false
	destroyed = false
	recovering = null
	paint = null
	frameStarted = false
	effectsPainted = false

	constructor(canvas, initialWidth = 1920, initialHeight = 1080, options = DEFAULT_OPTIONS_DISPLAY_WEBGPU_3D) {
		options = Object.assign({}, DEFAULT_OPTIONS_DISPLAY_WEBGPU_3D, options)
		super(canvas, initialWidth, initialHeight, options)

		this.dpr = 1

		const ctx = canvas.getContext('webgpu')
		if (ctx) {
			this.context = ctx
		} else {
			this.loadFailed(new Error('WebGPU context failed'))
			return
		}

		this.init().then(e => {
			this.loadComplete('ready')
		}).catch(error => {
			console.error('ERROR loading WebGPU display', error)
			this.loadFailed(error)
		})
	}

	/**
	 * Initialize WebGPU
	 */
	async init() {
		if (!navigator.gpu) throw new Error('WebGPU not supported')

		const adapter = await navigator.gpu.requestAdapter()
		if (!adapter) throw new Error('No WebGPU Adapter found')

		this.device = await adapter.requestDevice()
		if (!this.device) throw new Error('Failed to create WebGPU device')
		const device = this.device
		device.lost.then(info => {
			if (this.destroyed || this.device !== device || this.recovering) return
			this.available = false
			this.recovering = this.recoverDevice().catch(error => {
				console.error('WebGPU recovery failed', info, error)
				this.options.onError?.(error)
			}).finally(() => { this.recovering = null })
		})

		this.createPipelines()
		this.createSharedBuffers()

		// Configure context
		const format = navigator.gpu.getPreferredCanvasFormat()
		this.context.configure({
			device: this.device,
			format: format,
			alphaMode: 'premultiplied'
		})

		this.available = true
	}

	async recoverDevice(){
		this.disposePaint()
		this.vertexBuffer?.destroy()
		this.uniformBuffer?.destroy()
		this.vertexBuffer = this.uniformBuffer = this.bindGroup = this.pipeline = null
		this.vertexBufferSize = 0
		await this.init()
		if (this.destroyed) {
			this.device?.destroy()
			return
		}
		this.frameHasDrawn = false
	}

	getPaint(){
		return this.paint ??= new WebGPUPaint(this.device, navigator.gpu.getPreferredCanvasFormat(), this.canvasWidth, this.canvasHeight)
	}
	disposePaint(){
		this.paint?.destroy()
		this.paint = null
		this.frameStarted = this.effectsPainted = this.frameHasDrawn = false
	}
	beginFrame(){
		if (!this.frameStarted) {
			this.getPaint().clear()
			this.frameStarted = true
		}
	}
	paintEffects(){
		if (this.effectsPainted) return
		if (this.effectsCanvas) {
			if (!this.effectsCanvas.hidden) this.effectsCanvas.hidden = true
			if (this.effectsDirty) this.getPaint().paintCanvas(this.effectsCanvas)
		}
		this.effectsPainted = true
	}

	/**
	 * Create rendering pipelines
	 */
	createPipelines() {
		if (!this.device) return

		const shaderModule = this.device.createShaderModule({
			code: `
				struct Uniforms {
					resolution: vec2f,
					pointSize: f32,
					color: vec4f,
				}
				@binding(0) @group(0) var<uniform> uniforms: Uniforms;

				struct VertexOutput {
					@builtin(position) position: vec4f,
					@location(0) local: vec2f,
				}

				@vertex
				fn vs_dots(@builtin(vertex_index) v_idx: u32, @location(0) l_pos: vec2f) -> VertexOutput {
					var pos = vec2f(0.0, 0.0);
					if (v_idx == 0u) { pos = vec2f(-1.0, -1.0); }
					if (v_idx == 1u) { pos = vec2f( 1.0, -1.0); }
					if (v_idx == 2u) { pos = vec2f(-1.0,  1.0); }
					if (v_idx == 3u) { pos = vec2f( 1.0,  1.0); }

					let p_offset = pos * (uniforms.pointSize * 0.5);
					let final_p = l_pos + p_offset;
					
					let clip_x = (final_p.x / uniforms.resolution.x) * 2.0 - 1.0;
					let clip_y = (final_p.y / uniforms.resolution.y) * 2.0 - 1.0;
					
					var out: VertexOutput;
					out.position = vec4f(clip_x, -clip_y, 0.0, 1.0);
					out.local = pos;
					return out;
				}

				@fragment
				fn fs_main(in: VertexOutput) -> @location(0) vec4f {
					let distanceFromCenter = length(in.local);
					let alpha = uniforms.color.a * (1.0 - smoothstep(0.72, 1.0, distanceFromCenter));
					if (alpha <= 0.001) {
						discard;
					}
					return vec4f(uniforms.color.rgb, alpha);
				}
			`
		})

		const blendState = {
			color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
			alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }
		}

		const format = navigator.gpu.getPreferredCanvasFormat()

		// Dots Pipeline
		this.pipeline = this.device.createRenderPipeline({
			layout: 'auto',
			vertex: {
				module: shaderModule,
				entryPoint: 'vs_dots',
				buffers: [{
					arrayStride: 8,
					stepMode: 'instance',
					attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x2' }]
				}]
			},
			fragment: {
				module: shaderModule,
				entryPoint: 'fs_main',
				targets: [{
					format: format,
					blend: blendState
				}]
			},
			primitive: {
				topology: 'triangle-strip'
			}
		})

	}

	createSharedBuffers() {
		if (!this.device || !this.pipeline) return

		this.uniformBuffer = this.device.createBuffer({
			size: 32,
			usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
		})

		this.bindGroup = this.device.createBindGroup({
			layout: this.pipeline.getBindGroupLayout(0),
			entries: [{ binding: 0, resource: { buffer: this.uniformBuffer } }]
		})
	}

	/**
	 * Hex color to RGBA
	 */
	hexToRgba(hex) {
		return hexToRgba(hex)
	}

	/**
	 * Convert HSL to hex color
	 */
	hslToHex(h, s, l, a = 1) {
		return hslToHex(h, s, l, a)
	}

	/**
	 * Convert HSL directly to normalized [r, g, b, a] floats (zero allocations:
	 * the returned array is reused, so read it before the next call)
	 */
	hslToRgbaNormalized(h, s, l, a = 1) {
		return hslToRgba(h, s, l, a, this._rgba ??= [0, 0, 0, 0])
	}

	/**
	 * Draw landmarks as soft points only.
	 */
	drawLandmarks(data, colorHexOrRgba) {
		if (!this.available || this.recovering || !this.device || !this.pipeline || !this.uniformBuffer || !this.bindGroup || this.canvasWidth <= 0 || this.canvasHeight <= 0) return

		const numPoints = Math.floor(data.length / 2)
		if (numPoints === 0) return
		this.beginFrame()

		const u = this._uniformData ??= new Float32Array(8)
		u[0] = this.canvasWidth
		u[1] = this.canvasHeight
		u[2] = this.options.dotSize
		u[3] = 0
		if (Array.isArray(colorHexOrRgba)) {
			u[4] = colorHexOrRgba[0]
			u[5] = colorHexOrRgba[1]
			u[6] = colorHexOrRgba[2]
			u[7] = colorHexOrRgba[3]
		} else {
			const rgba = this.hexToRgba(colorHexOrRgba)
			u[4] = rgba[0] / 255
			u[5] = rgba[1] / 255
			u[6] = rgba[2] / 255
			u[7] = rgba[3] / 255
		}

		this.device.queue.writeBuffer(this.uniformBuffer, 0, u)
		this.ensureVertexBufferCapacity(data.byteLength)
		this.device.queue.writeBuffer(this.vertexBuffer, 0, data)

		// Begin render pass
		const commandEncoder = this.device.createCommandEncoder()
		const textureView = this.getPaint().view

		const renderPass = commandEncoder.beginRenderPass({
			colorAttachments: [{
				view: textureView,
				clearValue: { r: 0, g: 0, b: 0, a: 0 },
				loadOp: 'load',
				storeOp: 'store'
			}]
		})

		renderPass.setPipeline(this.pipeline)
		renderPass.setBindGroup(0, this.bindGroup)
		renderPass.setVertexBuffer(0, this.vertexBuffer)
		renderPass.draw(4, numPoints, 0, 0)

		renderPass.end()
		this.device.queue.submit([commandEncoder.finish()])
		this.frameHasDrawn = true
	}

	ensureVertexBufferCapacity(requiredSize) {
		if (!this.device) return

		if (this.vertexBuffer && this.vertexBufferSize >= requiredSize) {
			return
		}

		this.vertexBuffer?.destroy()
		this.vertexBufferSize = Math.max(requiredSize, this.vertexBufferSize * 2, 1024)
		this.vertexBuffer = this.device.createBuffer({
			size: this.vertexBufferSize,
			usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST
		})
	}

	/**
	 * Clear canvas
	 */
	clear() {
		super.clear()
		this.frameHasDrawn = false
		this.frameStarted = this.effectsPainted = false
		if (!this.available || this.recovering || !this.device || this.canvasWidth <= 0 || this.canvasHeight <= 0) return
		this.beginFrame()
	}

	/**
	 * Draw a person's landmarks
	 */
	drawPerson(person, beatJustPlayed, colours = {}, options = {}) {
		if (!this.available || this.recovering || this.destroyed || this.canvasWidth <= 0 || this.canvasHeight <= 0) return
		const prediction = person.visualData ?? person.data
		const landmarks = getPredictionLandmarks(prediction)
		if (!prediction || landmarks.length === 0) return

		// the button follows the face even when the mask itself is hidden
		this.followPersonButton(person, prediction)
		const drawMask = options.drawMask ?? person.options?.drawMask ?? this.options.drawMask
		if (drawMask === false) return

		const subdivisions = Math.max(0, (this.options.geometrySubdivisions ?? 0) - (this.qualityLevel ?? 0))
		const pointLandmarks = subdivisions > 0
			? this.subdividePoints(landmarks, subdivisions)
			: landmarks
		const hue = colours?.h ?? person.hue ?? 0

		const neededFloats = pointLandmarks.length * 2
		if (!this._pointBuffer || this._pointBuffer.length < neededFloats) {
			this._pointBuffer = new Float32Array(neededFloats)
		}
		if (this.pointData?.buffer !== this._pointBuffer.buffer || this.pointData.length !== neededFloats) {
			this.pointData = this._pointBuffer.length === neededFloats
				? this._pointBuffer : this._pointBuffer.subarray(0, neededFloats)
		}
		const pointData = this.pointData
		const w = this.canvasWidth
		const h = this.canvasHeight
		for (let i = 0; i < pointLandmarks.length; i++) {
			const point = pointLandmarks[i]
			pointData[i * 2] = (Number.isFinite(point?.x) ? point.x : 0) * w
			pointData[i * 2 + 1] = (Number.isFinite(point?.y) ? point.y : 0) * h
		}

		const rgba = this.hslToRgbaNormalized(hue, colours.s ?? 100, colours.l ?? 50, getLandmarkOpacity(person, colours, options))

		applyWebGPUParticleMarch({
			positions:this.pointData,
			frame:this.count,
			options:this.options,
			dimensions:2
		})

		this.drawLandmarks(this.pointData, rgba)
	}

	/**
	 * Handle window/canvas resize
	 */
	onResize(width, height) {
		if (this.paint && (this.paint.width !== Math.floor(width) || this.paint.height !== Math.floor(height))) this.disposePaint()
		if (this.device) {
			if (this.canvas.width !== Math.floor(width)) this.canvas.width = Math.floor(width)
			if (this.canvas.height !== Math.floor(height)) this.canvas.height = Math.floor(height)
		}
	}

	/**
	 * Render
	 */
	render() {
		if (!this.available || this.recovering || this.destroyed || this.canvasWidth <= 0 || this.canvasHeight <= 0) return
		this.beginFrame()
		this.paintEffects()
		if (this.faceFeatureOverlay) {
			if (!this.faceFeatureOverlay.hidden) this.faceFeatureOverlay.hidden = true
			if (this.faceFeaturesDirty) this.getPaint().paintCanvas(this.faceFeatureOverlay)
		}
		this.getPaint().present(this.context)
		this.frameStarted = this.effectsPainted = false
		this.frameHasDrawn = false
		this.count++
		super.render()
	}

	/**
	 * Draw bars (audio visualization) - not implemented for WebGPU
	 */
	drawBars(dataArray, bufferLength) {
		super.drawBars(dataArray, bufferLength)
	}

	/**
	 * Draw visualiser - not implemented for WebGPU
	 */
	drawVisualiser(...args) {
		super.drawVisualiser(...args)
	}

	/**
	 * Draw instrument - not implemented for WebGPU
	 */
	drawInstrument(boundingBox, instrumentName, extra) {
		// To be implemented if needed
	}

	/**
	 * Draw text
	 */
	drawText(x, y, text, size, align, font, invertColours) {
		// Text is rendered by DisplayOverlay2d; do not request a 2D context
		// from a canvas already owned by WebGPU.
	}

	/**
	 * Draw paragraph
	 */
	drawParagraph(x, y, paragraphs, size, lineHeight, invertColours) {
		// Text is rendered by DisplayOverlay2d.
	}

	/**
	 * Draw emoticon - not implemented for WebGPU
	 */
	drawEmoticon(x, y, emoji, rotationZ = 0, rotationY = 0, rotationX = 0, activeCircleIndex = -1, numberOfNotesInKey = 12, flipX = false) {
		// To be implemented if needed
	}

	/**
	 * Set filter
	 */
	setFilter(filterIndex) {
		// To be implemented if needed
	}

	/**
	 * Next filter
	 */
	nextFilter() {
		// To be implemented if needed
	}

	/**
	 * Reset filter
	 */
	resetFilter() {
		// To be implemented if needed
	}

	/**
	 * Post-process
	 */
	postProcess(options) {
		if (!this.available || this.recovering || this.destroyed || this.canvasWidth <= 0 || this.canvasHeight <= 0) return false
		const offsetX = Number.isFinite(options?.offsetX) ? options.offsetX : 0
		const offsetY = Number.isFinite(options?.offsetY) ? options.offsetY : 0
		this.getPaint().feedback(offsetX, offsetY)
		this.frameStarted = this.frameHasDrawn = true
		this.effectsPainted = false
		// These transient 2D layers are now part of the GPU paint history.
		super.clearFaceFeatures()
		return true
	}

	/**
	 * Take screenshot
	 */
	takePhotograph(type = 'image/png') {
		if (this.canvas && this.canvas instanceof HTMLCanvasElement) {
			return this.canvas.toDataURL(type)
		}
		return null
	}

	/**
	 * Cleanup and destroy
	 */
	async destroy() {
		this.destroyed = true
		this.available = false
		await this.recovering
		this.disposePaint()
		this.vertexBuffer?.destroy()
		this.vertexBuffer = null
		this.vertexBufferSize = 0
		this.uniformBuffer?.destroy()
		this.uniformBuffer = null
		this.bindGroup = null
		this.pipeline = null
		this.context?.unconfigure()
		this.context = null
		const device = this.device
		this.device = null
		device?.destroy()

		this.cancelAnimationLoop()
		return super.destroy()
	}
}
