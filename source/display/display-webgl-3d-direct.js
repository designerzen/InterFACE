/**
 * Raw WebGL 2.0 implementation for 3D landmarks
 * No external libraries (No Three.js, No Babylon)
 * Based on working TypeScript implementation from displays/DisplayWebGL3d.ts
 */

import AbstractDisplay from './display-abstract.js'
import { DISPLAY_WEB_GL_3D } from './display-types.js'
import { UPDATE_FACE_BUTTON_AFTER_FRAMES } from '../settings/options.displays.js'
import { MEDIAPIPE_FACE_MESH_CONNECTED_KEYPOINTS_PAIRS } from '../models/face-landmark-constants.js'
import { createKeypointSubdivider } from '../models/keypoint-subdivision.js'
import { getLandmarkOpacity, getPredictionLandmarks } from './display-landmarks.js'
import { hexToRgba, hslToHex } from './display-colour.js'

const DEFAULT_OPTIONS_DISPLAY_WEBGL_3D = {
	debug: false,
	stats: false,
	resize: true,
	updateFaceButtonAfter: UPDATE_FACE_BUTTON_AFTER_FRAMES,
	opacity: 1,
	dotSize: 2,
	geometrySubdivisions: 0
}

export default class DisplayWebGL3D extends AbstractDisplay {
	// Faces are drawn one at a time and copied straight into GPU buffers, so one
	// reusable subdivision workspace per display avoids per-frame point objects
	subdividePoints = createKeypointSubdivider()


	name = DISPLAY_WEB_GL_3D
	transparentCanvas = true

	get type() {
		return DISPLAY_WEB_GL_3D
	}

	// WebGL core
	gl = null
	program = null
	vao = null
	vbo = null
	ibo = null
	lineCount = 0
	vertexBufferSize = 0
	contextLost = false
	landmarkData = null
	pointData = null

	// Uniform locations
	uProjectionMatrix = null
	uPointSize = null
	uColor = null

	// DPR tracking
	dpr = 1

	constructor(canvas, initialWidth = 1920, initialHeight = 1080, options = DEFAULT_OPTIONS_DISPLAY_WEBGL_3D) {
		options = Object.assign({}, DEFAULT_OPTIONS_DISPLAY_WEBGL_3D, options)
		super(canvas, initialWidth, initialHeight, options)

		this.dpr = 1
		this.onContextLost = event => {
			event.preventDefault()
			this.contextLost = true
			this.available = false
		}
		this.onContextRestored = () => {
			this.vertexBufferSize = 0
			this.contextLost = false
			this.initWebGL(canvas).catch(error => this.options.onError?.(error))
		}
		canvas.addEventListener('webglcontextlost', this.onContextLost)
		canvas.addEventListener('webglcontextrestored', this.onContextRestored)

		this.initWebGL(canvas).then(e => {
			this.loadComplete('ready')
		}).catch(error => {
			console.error('ERROR loading WebGL 3D display', error)
			this.loadFailed(error)
		})
	}

	/**
	 * Initialize WebGL2 context and shaders
	 */
	async initWebGL(canvas) {
		this.gl = canvas.getContext('webgl2', {
			antialias: true,
			alpha: true,
			preserveDrawingBuffer: true
		})

		if (!this.gl) {
			throw new Error('WebGL 2.0 not supported')
		}

		// Vertex shader
		const vsSource = `#version 300 es
			layout(location = 0) in vec3 aPosition;
			uniform mat4 uProjectionMatrix;
			uniform float uPointSize;
			void main() {
				gl_Position = uProjectionMatrix * vec4(aPosition, 1.0);
				gl_PointSize = uPointSize;
			}
		`

		// Fragment shader
		const fsSource = `#version 300 es
			precision mediump float;
			uniform vec4 uColor;
			out vec4 outColor;
			void main() {
				outColor = uColor;
			}
		`

		this.program = this.createProgram(vsSource, fsSource)
		this.gl.useProgram(this.program)

		// Enable alpha blending
		this.gl.enable(this.gl.BLEND)
		this.gl.blendFunc(this.gl.SRC_ALPHA, this.gl.ONE_MINUS_SRC_ALPHA)
		this.gl.clearColor(0, 0, 0, 0)

		// Get uniform locations
		this.uProjectionMatrix = this.gl.getUniformLocation(this.program, 'uProjectionMatrix')
		this.uPointSize = this.gl.getUniformLocation(this.program, 'uPointSize')
		this.uColor = this.gl.getUniformLocation(this.program, 'uColor')

		// Setup VAO & VBO
		this.vao = this.gl.createVertexArray()
		this.vbo = this.gl.createBuffer()
		this.ibo = this.gl.createBuffer()

		this.gl.bindVertexArray(this.vao)
		this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.vbo)
		this.gl.enableVertexAttribArray(0)
		this.gl.vertexAttribPointer(0, 3, this.gl.FLOAT, false, 0, 0)

		// Pre-fill index buffer for lines
		const indices = new Uint16Array(MEDIAPIPE_FACE_MESH_CONNECTED_KEYPOINTS_PAIRS.flat())
		this.lineCount = indices.length
		this.gl.bindBuffer(this.gl.ELEMENT_ARRAY_BUFFER, this.ibo)
		this.gl.bufferData(this.gl.ELEMENT_ARRAY_BUFFER, indices, this.gl.STATIC_DRAW)

		this.updateProjection()
		this.available = true
	}

	/**
	 * Create WebGL program from vertex and fragment shaders
	 */
	createProgram(vsSource, fsSource) {
		const vs = this.compileShader(this.gl.VERTEX_SHADER, vsSource)
		const fs = this.compileShader(this.gl.FRAGMENT_SHADER, fsSource)
		const program = this.gl.createProgram()
		this.gl.attachShader(program, vs)
		this.gl.attachShader(program, fs)
		this.gl.linkProgram(program)
		this.gl.deleteShader(vs)
		this.gl.deleteShader(fs)
		if (!this.gl.getProgramParameter(program, this.gl.LINK_STATUS)) {
			throw new Error('Program link error: ' + this.gl.getProgramInfoLog(program))
		}
		return program
	}

	/**
	 * Compile individual shader
	 */
	compileShader(type, source) {
		const shader = this.gl.createShader(type)
		this.gl.shaderSource(shader, source)
		this.gl.compileShader(shader)
		if (!this.gl.getShaderParameter(shader, this.gl.COMPILE_STATUS)) {
			const info = this.gl.getShaderInfoLog(shader)
			this.gl.deleteShader(shader)
			throw new Error('Shader compile error: ' + info)
		}
		return shader
	}

	/**
	 * Update projection matrix
	 */
	updateProjection() {
		if (!this.gl || this.contextLost || !this.uProjectionMatrix || this.canvasWidth <= 0 || this.canvasHeight <= 0) return

		// Orthographic projection: (0,0) top-left, (W,H) bottom-right
		const left = 0
		const right = this.canvasWidth
		const top = 0
		const bottom = this.canvasHeight
		const near = -1000
		const far = 1000

		// Column-major mat4
		const ortho = new Float32Array([
			2 / (right - left), 0, 0, 0,
			0, 2 / (top - bottom), 0, 0,
			0, 0, -2 / (far - near), 0,
			-(right + left) / (right - left), -(top + bottom) / (top - bottom), -(far + near) / (far - near), 1
		])

		this.gl.uniformMatrix4fv(this.uProjectionMatrix, false, ortho)
	}

	/**
	 * Transform landmark data to screen coordinates
	 */
	transformData(data, internalScale, regionSize, offsetX, offsetY) {
		const numPoints = Math.floor(data.length / 3)
		const useRegion = regionSize !== undefined && offsetX !== undefined && offsetY !== undefined
		const scaleX = useRegion ? (regionSize / internalScale) : (this.canvasWidth / internalScale)
		const scaleY = useRegion ? (regionSize / internalScale) : (this.canvasHeight / internalScale)
		const offX = offsetX || 0
		const offY = offsetY || 0

		if (!this.transformedVertices || this.transformedVertices.length < numPoints * 3) this.transformedVertices = new Float32Array(numPoints * 3)
		if (this.transformedData?.buffer !== this.transformedVertices.buffer || this.transformedData.length !== numPoints * 3) {
			this.transformedData = this.transformedVertices.length === numPoints * 3
				? this.transformedVertices : this.transformedVertices.subarray(0, numPoints * 3)
		}
		const transformedData = this.transformedData
		for (let i = 0; i < numPoints; i++) {
			transformedData[i * 3] = data[i * 3] * scaleX + offX
			transformedData[i * 3 + 1] = data[i * 3 + 1] * scaleY + offY
			transformedData[i * 3 + 2] = data[i * 3 + 2] * scaleX
		}
		return transformedData
	}

	/**
	 * Hex color to RGBA
	 */
	hexToRgba(hex) {
		return hexToRgba(hex)
	}

	/**
	 * Draw landmarks as points
	 */
	drawLandmarks(data, colorHex, internalScale, regionSize, offsetX, offsetY) {
		if (!this.gl || !this.program || this.contextLost || this.canvasWidth <= 0 || this.canvasHeight <= 0) return

		const numPoints = Math.floor(data.length / 3)
		if (numPoints === 0) return
		const transformedData = this.transformData(data, internalScale, regionSize, offsetX, offsetY)

		// Set state
		this.gl.useProgram(this.program)
		this.gl.bindVertexArray(this.vao)
		this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.vbo)
		this.uploadVertices(transformedData)

		// Uniforms
		const [r, g, b, a] = this.hexToRgba(colorHex)
		this.gl.uniform4f(this.uColor, r / 255, g / 255, b / 255, (a / 255) * this.options.opacity)
		this.gl.uniform1f(this.uPointSize, this.options.dotSize)

		// Draw points
		this.gl.drawArrays(this.gl.POINTS, 0, numPoints)
	}

	/**
	 * Draw face mesh connections as lines
	 */
	drawFaceConnections(data, colorHex, internalScale, regionSize, offsetX, offsetY) {
		if (!this.gl || !this.program || !this.ibo || this.contextLost || this.canvasWidth <= 0 || this.canvasHeight <= 0) return
		if (Math.floor(data.length / 3) < 468) return

		const transformedData = this.transformData(data, internalScale, regionSize, offsetX, offsetY)

		// Set state
		this.gl.useProgram(this.program)
		this.gl.bindVertexArray(this.vao)
		this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.vbo)
		this.uploadVertices(transformedData)

		// Re-bind IBO
		this.gl.bindBuffer(this.gl.ELEMENT_ARRAY_BUFFER, this.ibo)

		// Uniforms
		const [r, g, b, a] = this.hexToRgba(colorHex)
		this.gl.uniform4f(this.uColor, r / 255, g / 255, b / 255, (a / 255) * this.options.opacity)

		// Draw lines
		this.gl.drawElements(this.gl.LINES, this.lineCount, this.gl.UNSIGNED_SHORT, 0)
	}

	/**
	 * Clear canvas
	 */
	uploadVertices(data){
		if (this.vertexBufferSize < data.byteLength) {
			this.vertexBufferSize = Math.max(data.byteLength, this.vertexBufferSize * 2, 1024)
			this.gl.bufferData(this.gl.ARRAY_BUFFER, this.vertexBufferSize, this.gl.DYNAMIC_DRAW)
		}
		this.gl.bufferSubData(this.gl.ARRAY_BUFFER, 0, data)
	}

	clear() {
		super.clear()
		if (!this.gl || this.contextLost) return
		this.gl.clear(this.gl.COLOR_BUFFER_BIT | this.gl.DEPTH_BUFFER_BIT)
	}

	/**
	 * Draw a person's landmarks
	 */
	drawPerson(person, beatJustPlayed, colours = {}, options = {}) {
		if (!this.available || this.contextLost || this.canvasWidth <= 0 || this.canvasHeight <= 0) return
		const drawMesh = options.drawMesh ?? person.options?.drawMesh ?? this.options.drawMesh
		const drawNodes = options.drawNodes ?? person.options?.drawNodes ?? this.options.drawNodes
		const meshOnSing = options.meshOnSing ?? person.options?.meshOnSing ?? this.options.meshOnSing
		const prediction = person.visualData ?? person.data
		const landmarks = getPredictionLandmarks(prediction)
		if (!prediction || landmarks.length === 0) return

		// the button follows the face even when the mask itself is hidden
		this.followPersonButton(person, prediction)
		const drawMask = options.drawMask ?? person.options?.drawMask ?? this.options.drawMask
		if (drawMask === false) return

		const connections = drawMesh || (!drawNodes && meshOnSing && person.singing)
		const nodes = drawNodes || !drawMesh
		const subdivisions = Math.max(0, (this.options.geometrySubdivisions ?? 0) - (this.qualityLevel ?? 0))
		const pointLandmarks = nodes && subdivisions > 0
			? this.subdividePoints(landmarks, subdivisions)
			: landmarks
		const hue = colours?.h ?? person.hue ?? 0

		// Convert landmarks to Float32Array
		const landmarkData = this.packLandmarks(landmarks, 'landmarkData')
		const pointData = pointLandmarks === landmarks ? landmarkData : this.packLandmarks(pointLandmarks, 'pointData')

		// HSL to Hex
		const hex = this.hslToHex(hue, colours.s ?? 100, colours.l ?? 50, getLandmarkOpacity(person, colours, options))

		// Draw connections first (so they appear behind points)
		if (connections) {
			this.drawFaceConnections(landmarkData, hex, 1, undefined, 0, 0)
		}

		// Draw points on top
		if (nodes) {
			if (connections && landmarks.length >= 468 && pointData === landmarkData) {
				// The mesh draw already uploaded these vertices and set the colour.
				this.gl.uniform1f(this.uPointSize, this.options.dotSize)
				this.gl.drawArrays(this.gl.POINTS, 0, landmarks.length)
			} else this.drawLandmarks(pointData, hex, 1, undefined, 0, 0)
		}
	}

	packLandmarks(landmarks, key){
		let data = this[key]
		if (data?.length !== landmarks.length * 3) data = this[key] = new Float32Array(landmarks.length * 3)
		for (let i = 0; i < landmarks.length; i++) {
			const point = landmarks[i]
			data[i * 3] = Number.isFinite(point?.x) ? point.x : 0
			data[i * 3 + 1] = Number.isFinite(point?.y) ? point.y : 0
			data[i * 3 + 2] = Number.isFinite(point?.z) ? point.z : 0
		}
		return data
	}

	/**
	 * Convert HSL to hex color
	 */
	hslToHex(h, s, l, a = 1) {
		return hslToHex(h, s, l, a)
	}

	/**
	 * Handle window/canvas resize
	 */
	onResize(width, height) {
		if (this.gl) {
			this.canvas.width = Math.floor(width)
			this.canvas.height = Math.floor(height)
			this.gl.viewport(0, 0, this.canvas.width, this.canvas.height)
			this.updateProjection()
		}
	}

	/**
	 * Render
	 */
	render() {
		this.count++
		super.render()
	}

	/**
	 * Draw bars (audio visualization) - not implemented for WebGL
	 */
	drawBars(dataArray, bufferLength) {
		super.drawBars(dataArray, bufferLength)
	}

	/**
	 * Draw visualiser - not implemented for WebGL
	 */
	drawVisualiser(...args) {
		super.drawVisualiser(...args)
	}

	/**
	 * Draw instrument - not implemented for WebGL
	 */
	drawInstrument(boundingBox, instrumentName, extra) {
		// To be implemented if needed
	}

	drawText(x, y, text, size, align, font, invertColours) {
		// Text is rendered by DisplayOverlay2d; do not request a 2D context
		// from a canvas already owned by WebGL.
	}

	drawParagraph(x, y, paragraphs, size, lineHeight, invertColours) {
		// Text is rendered by DisplayOverlay2d.
	}

	/**
	 * Draw emoticon - not implemented for WebGL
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
		// To be implemented if needed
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
		this.available = false
		this.canvas.removeEventListener('webglcontextlost', this.onContextLost)
		this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored)
		if (this.gl) {
			this.gl.deleteBuffer(this.vbo)
			this.gl.deleteBuffer(this.ibo)
			this.gl.deleteVertexArray(this.vao)
			this.gl.deleteProgram(this.program)
			this.gl = null
		}

		this.cancelAnimationLoop()
		return super.destroy()
	}
}
