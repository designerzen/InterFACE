/**
 * Three.js WebGL 2 particle display. The historical WebGPU ID is retained
 * for saved URLs; Babylon provides the independent replacement renderer.
 */

import AbstractDisplay from "./display-abstract.js"
import { DISPLAY_THREE_WEBGPU_PARTICLE } from "./display-types.js"
import { UPDATE_FACE_BUTTON_AFTER_FRAMES } from "../settings/options.displays.js"
import { getLandmarkOpacity, getPredictionLandmarks } from "./display-landmarks.js"
import { hslToRgba } from "./display-colour.js"

import {
	Scene,
	OrthographicCamera,
	Vector3,
	Vector2,
	Color,
	AmbientLight,
	PointLight,
	BufferGeometry,
	BufferAttribute,
	Points,
	PointsMaterial,
	Matrix4,
	Quaternion,
	Euler,
	Mesh
} from "three"

// This compatibility display deliberately uses WebGL 2.
import { WebGLRenderer, MeshBasicMaterial } from "three"

// Math utilities
import { createNoteCircleData } from "./note-circle.js"
import { createKeypointSubdivider } from "../models/keypoint-subdivision.js"
import { applyWebGPUParticleMarch } from "./webgpu-particle-motion.js"

const DEFAULT_OPTIONS_DISPLAY_THREE_WEBGPU = {
	debug: false,
	stats: false,
	resize: true,
	updateFaceButtonAfter: UPDATE_FACE_BUTTON_AFTER_FRAMES,
	particleCount: 468, // MediaPipe face has 468 landmarks
	particleSize: 2,
	particleColour: { r: 1, g: 0.8, b: 0.6 },
	wireframe: false,
	showTrace: false,
	geometrySubdivisions: 0
}

/**
 * THREE.js WebGPU-powered particle display for mediapipe landmarks
 * Uses TLSL shaders for GPU-side particle animation and rendering
 */
export default class DisplayThreeWebGPUParticle extends AbstractDisplay {
	// Faces are drawn one at a time and copied straight into GPU buffers, so one
	// reusable subdivision workspace per display avoids per-frame point objects
	subdividePoints = createKeypointSubdivider()


	name = DISPLAY_THREE_WEBGPU_PARTICLE
	transparentCanvas = true

	get type() {
		return DISPLAY_THREE_WEBGPU_PARTICLE
	}

	// THREE.js core
	renderer = null
	scene = null
	camera = null

	// Particle system
	particleMesh = null
	particleGeometry = null
	particleMaterial = null
	instanceCount = 0

	// Storage buffers (not used with WebGL, kept for compatibility)
	positionBuffer = null
	velocityBuffer = null
	colourBuffer = null

	// Emoticon particles
	emoticonParticles = []
	emoticonMeshes = new Map()
	emoticonSlot = 0
	people = new Map()

	// Event handlers
	onWindowResizeHandler = null
	onBeforeRenderHandler = null

	// Time tracking
	clock = null
	elapsedTime = 0

	constructor(canvas, initialWidth, initialHeight, options = DEFAULT_OPTIONS_DISPLAY_THREE_WEBGPU) {
		options = Object.assign({}, DEFAULT_OPTIONS_DISPLAY_THREE_WEBGPU, options)
		super(canvas, initialWidth, initialHeight, options)

		this.create(canvas, options).then(e => {
			this.loadComplete("ready")
		}).catch(error => {
			console.error("ERROR loading WebGPU particle display", error)
			this.loadFailed(error)
		})
	}

	/**
	 * Initialize WebGPU renderer, scene, camera, and particle system
	 */
	async create(canvas, options) {

		const probeCanvas = document.createElement("canvas")
		const canCreateWebGLContext = Boolean(
			probeCanvas.getContext("webgl2")
		)
		if (!WebGLRenderer || !canCreateWebGLContext) {
			throw new Error("Three WebGPU Particle display requires WebGLRenderer and a WebGL-capable canvas")
		}

		// Create the WebGL 2 renderer.
		this.renderer = new WebGLRenderer({
			canvas: canvas,
			antialias: true,
			alpha: true,
			premultipliedAlpha: false
		})

		this.renderer.setPixelRatio(1)
		this.renderer.setSize(this.canvasWidth, this.canvasHeight, false)
		this.renderer.setClearColor(new Color(0x000000), 0)

		// No async init needed for WebGL renderer

		// Create scene
		this.scene = new Scene()

		// Create camera
		this.camera = new OrthographicCamera(
			0,
			this.canvasWidth,
			0,
			this.canvasHeight,
			-10000,
			10000
		)
		this.camera.position.set(0, 0, 100)
		this.camera.lookAt(0, 0, 0)

		// Add lighting
		const ambientLight = new AmbientLight(0xffffff, 0.8)
		this.scene.add(ambientLight)

		const pointLight = new PointLight(0xffffff, 1)
		pointLight.position.set(this.canvasWidth / 2, this.canvasHeight / 2, -this.canvasHeight / 2)
		this.scene.add(pointLight)

		// Handle window resize with stored reference
		this.onWindowResizeHandler = this.onWindowResize.bind(this)
		window.addEventListener("resize", this.onWindowResizeHandler)

		this.available = true
		return true
	}

	/**
	 * Handle window resize
	 */
	onWindowResize() {
		this.onResize(this.canvasWidth, this.canvasHeight)
	}

	onResize(width, height) {
		// The stage can size us before create() has finished; it reads these then
		if (!this.camera) return
		this.camera.left = 0
		this.camera.right = width
		this.camera.top = 0
		this.camera.bottom = height
		this.camera.updateProjectionMatrix()

		if (this.renderer) {
			this.renderer.setSize(width, height, false)
		}
	}

	/**
	 * Create GPU-accelerated particle system using WebGPU storage buffers
	 * @param {Number} particleCount - Number of particles
	 */
	createParticleSystem(particleCount) {

		this.instanceCount = particleCount

		this.particleGeometry = new BufferGeometry()

		const positionAttribute = new BufferAttribute(
			new Float32Array(particleCount * 3),
			3
		)
		this.particleGeometry.setAttribute('position', positionAttribute)

		this.positionBuffer = positionAttribute
		this.velocityBuffer = new Float32Array(particleCount * 3)
		this.colourBuffer = new Float32Array(particleCount * 4)
		
		for (let i = 0; i < this.colourBuffer.length; i += 4) {
			this.colourBuffer[i] = 1     // r
			this.colourBuffer[i + 1] = 0.8 // g
			this.colourBuffer[i + 2] = 0.6 // b
			this.colourBuffer[i + 3] = 1   // a
		}

		// Create material with TLSL shaders
		this.particleMaterial = this.createParticleMaterial()

		this.particleMesh = new Points(
			this.particleGeometry,
			this.particleMaterial
		)

		this.scene.add(this.particleMesh)
	}

	/**
	 * Create TSL-based particle material with WebGPU shaders
	 * Uses THREE.js Node Materials with WGSL backend
	 * @returns Material with TSL vertex and fragment shaders
	 */
	createParticleMaterial() {

		const material = new PointsMaterial({
			color: new Color(
				this.options.particleColour.r,
				this.options.particleColour.g,
				this.options.particleColour.b
			),
			size: this.options.particleSize,
			transparent: true,
			sizeAttenuation: true
		})

		return material
	}

	/**
	 * Clear the scene
	 */
	clear() {
		super.clear()
		for (const state of this.people.values()) state.particleMesh.visible = false
	}

	/**
	 * Update particle positions from face landmark data
	 * @param {Array} landmarks - Face landmark positions
	 */
	updateParticlePositions(landmarks) {

		if (!this.positionBuffer) return

		if (landmarks.length !== this.instanceCount) {
			this.recreateParticleSystem(landmarks.length)
		}

		const positionData = this.positionBuffer.array

		for (let i = 0; i < Math.min(landmarks.length, this.instanceCount); i++) {

			const landmark = landmarks[i]

			positionData[i * 3] = (Number.isFinite(landmark?.x) ? landmark.x : 0) * this.canvasWidth
			positionData[i * 3 + 1] = (Number.isFinite(landmark?.y) ? landmark.y : 0) * this.canvasHeight
			positionData[i * 3 + 2] = (Number.isFinite(landmark?.z) ? landmark.z : 0) * 100
		}

		applyWebGPUParticleMarch({
			positions:positionData,
			frame:this.count,
			options:this.options,
			dimensions:3
		})

		// Mark buffer as needing update
		this.positionBuffer.needsUpdate = true
	}

	recreateParticleSystem(particleCount) {
		if (this.particleMesh) {
			this.scene.remove(this.particleMesh)
			this.particleMesh.geometry.dispose()
			this.particleMesh.material.dispose()
		}
		this.createParticleSystem(particleCount)
	}

	/**
	 * Update particle colours from person data
	 * @param {Person} person - Person object
	 * @param {Number} hue - Hue value
	 * @param {Object} colours - Colour palette
	 */
	updateParticleColours(person, hue, colours = {}) {

		if (!this.colourBuffer) return

		const rgb = this.hslToRgb(hue, colours.s ?? 100, colours.l ?? 50)

		if (this.particleMaterial) {
			this.particleMaterial.color.setRGB(rgb.r, rgb.g, rgb.b)
			this.particleMaterial.opacity = getLandmarkOpacity(person, colours)
		}
	}

	hslToRgb(h, s, l) {
		const [r, g, b] = hslToRgba(h, s, l)
		return { r, g, b }
	}

	/**
	 * Draw person with updated particle positions
	 */
	drawPerson(person, beatJustPlayed, colours, options = {}) {
		const prediction = person.visualData ?? person.data
		if (!prediction) return

		// Update face button position, even when the mask itself is hidden
		this.followPersonButton(person, prediction)

		const drawMask = options.drawMask ?? person.options?.drawMask ?? this.options.drawMask
		if (drawMask === false) return
		const hue = colours?.h ?? person.hue ?? 0

		const landmarks = getPredictionLandmarks(prediction)
		if (landmarks.length === 0) return
		const subdivisions = Math.max(0, (this.options.geometrySubdivisions ?? 0) - (this.qualityLevel ?? 0))
		const pointLandmarks = subdivisions > 0
			? this.subdividePoints(landmarks, subdivisions)
			: landmarks

		let state = this.people.get(person)
		if (state) Object.assign(this, state)
		else this.createParticleSystem(pointLandmarks.length)
		this.particleMesh.visible = true
		this.updateParticlePositions(pointLandmarks)
		this.updateParticleColours(person, hue, colours)
		if (!state || state.particleGeometry !== this.particleGeometry) {
			state = {
				particleMesh:this.particleMesh, particleGeometry:this.particleGeometry,
				particleMaterial:this.particleMaterial, instanceCount:this.instanceCount,
				positionBuffer:this.positionBuffer, velocityBuffer:this.velocityBuffer,
				colourBuffer:this.colourBuffer, seen:true
			}
			this.people.set(person, state)
		}
		state.seen = true
	}

	/**
	 * Render the scene
	 */
	async render() {
		for (const [person, state] of this.people) {
			if (!state.seen) {
				this.scene.remove(state.particleMesh)
				state.particleGeometry.dispose()
				state.particleMaterial.dispose()
				this.people.delete(person)
			} else state.seen = false
		}
		this.hideUnusedEmoticons()
		this.count++
		this.elapsedTime += 0.016

		if (this.renderer && !this.renderer.isDisposed) {
			this.renderer.render(this.scene, this.camera)
		}
		super.render()
	}

	/** Hide the groups of faces that drew no emoticon this frame */
	hideUnusedEmoticons() {
		const used = this.emoticonSlot ?? 0
		this.emoticonSlot = 0
		if (!this.emoticonMeshes || this.emoticonMeshes.size <= used) return
		for (const [slot, group] of this.emoticonMeshes) {
			if (slot < used) continue
			for (const mesh of group.meshes) mesh.visible = false
			if (group.activeNoteMarker) group.activeNoteMarker.visible = false
		}
	}

	/**
	 * Draw bars for audio visualization
	 */
	drawBars(dataArray, bufferLength) {
		super.drawBars(dataArray, bufferLength)
	}

	/**
	 * Draw visualiser
	 */
	drawVisualiser(...args) {
		super.drawVisualiser(...args)
	}

	/**
	 * Draw instrument
	 */
	drawInstrument(boundingBox, instrumentName, extra) {
		// To be implemented if needed
	}

	/**
	 * Draw text
	 */
	drawText(x, y, text, size, align, font, invertColours) {
		// To be implemented if needed
	}

	/**
	 * Draw paragraph
	 */
	drawParagraph(x, y, paragraph, size, lineHeight, invertColours) {
		// To be implemented if needed
	}

	/**
	 * Draw emoticon using particles arranged in circular formation
	 * Creates a halo of particles around the emoticon center position
	 * @param {Number} x - X position on screen
	 * @param {Number} y - Y position on screen
	 * @param {String} emoji - Emoji character to identify this emoticon
	 * @param {Number} rotationZ - Z-axis rotation in radians
	 * @param {Number} rotationY - Y-axis rotation in radians
	 * @param {Number} rotationX - X-axis rotation in radians
	 * @param {Number} activeCircleIndex - Index of active note circle (-1 for none)
	 * @param {Boolean} flipX - Whether to flip the emoticon horizontally
	 */
	drawEmoticon(x, y, emoji, rotationZ = 0, rotationY = 0, rotationX = 0, activeCircleIndex = -1, numberOfNotesInKey = 12, flipX = false, noteRangeDegrees = 90, activeNoteColour = '#fff') {

		// Faces draw in turn, so the call order identifies a reusable group. A key
		// made from the position would allocate new meshes whenever a face moved.
		const emoticonKey = this.emoticonSlot ?? 0
		this.emoticonSlot = emoticonKey + 1
		const emoticonSize = 54

		// Get or create emoticon particle group
		let emoticonGroup = this.emoticonMeshes.get(emoticonKey)
		if (!emoticonGroup) {
			emoticonGroup = {
				meshes: [],
				activeNoteMarker: null,
				key: emoticonKey
			}
			this.emoticonMeshes.set(emoticonKey, emoticonGroup)
		}

		// Generate circular note pattern
		const noteCircleData = this.getNoteCircleData(x, y, noteRangeDegrees, emoticonSize, numberOfNotesInKey)
		emoticonGroup.meshes.forEach((mesh, index) => {
			mesh.visible = index < noteCircleData.length
		})

		// Update or create particle meshes for note circle
		for (let i = 0; i < noteCircleData.length; i++) {

			const notePoint = noteCircleData[i]
			const particleSize = activeCircleIndex === i ? 4 : 2

			if (i >= emoticonGroup.meshes.length) {
				// Create new particle mesh for this note position
				const particleGeometry = new BufferGeometry()
				const positionAttr = new BufferAttribute(
					new Float32Array([0, 0, 0]),
					3
				)
				particleGeometry.setAttribute('position', positionAttr)

				const particleMaterial = new MeshBasicMaterial({
					transparent: true
				})

				const particleMesh = new Mesh(particleGeometry, particleMaterial)
				this.scene.add(particleMesh)
				emoticonGroup.meshes.push(particleMesh)
			}

			// Update mesh
			const mesh = emoticonGroup.meshes[i]
			mesh.visible = true
			mesh.position.set(notePoint.x, notePoint.y, 0)
			mesh.scale.set(particleSize, particleSize, particleSize)

			// Apply rotations
			mesh.rotation.order = 'ZYX'
			mesh.rotation.z = rotationZ
			mesh.rotation.y = rotationY
			mesh.rotation.x = rotationX

			// Apply flip if needed
			if (flipX) {
				mesh.scale.x *= -1
			}
		}

		if (!emoticonGroup.activeNoteMarker) {
			const markerGeometry = new BufferGeometry()
			markerGeometry.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0]), 3))
			const markerMaterial = new PointsMaterial({
				color: activeNoteColour,
				size: 4.5,
				sizeAttenuation: false,
				depthTest: false,
				depthWrite: false
			})
			emoticonGroup.activeNoteMarker = new Points(markerGeometry, markerMaterial)
			emoticonGroup.activeNoteMarker.renderOrder = 1
			this.scene.add(emoticonGroup.activeNoteMarker)
		}

		const activeNotePoint = activeCircleIndex > -1 && noteCircleData.length ?
			noteCircleData[Math.min(activeCircleIndex, noteCircleData.length - 1)] :
			null
		emoticonGroup.activeNoteMarker.visible = Boolean(activeNotePoint)
		if (activeNotePoint) {
			emoticonGroup.activeNoteMarker.position.set(activeNotePoint.x, activeNotePoint.y, 0.01)
			emoticonGroup.activeNoteMarker.material.color.set(activeNoteColour)
		}
	}

	/**
	 * Calculate note circle data for emoticon halo
	 * Creates points arranged in a circular arc above the emoticon
	 * @param {Number} cx - Center X coordinate
	 * @param {Number} cy - Center Y coordinate
	 * @param {Number} range - Angle range in degrees
	 * @param {Number} radius - Circle radius
	 * @param {Number} numberOfPoints - Number of points in circle
	 * @returns {Array} Array of {x, y} points
	 */
	getNoteCircleData(cx, cy, range = 90, radius = 70, numberOfPoints = 12) {
		return createNoteCircleData(cx, cy, range, radius, numberOfPoints)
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
	takePhotograph(type = "image/png") {
		if (this.renderer && this.renderer.domElement) {
			return this.renderer.domElement.toDataURL(type)
		}
		return null
	}

	/**
	 * Destroy and clean up resources
	 */
	async destroy() {
		// Remove event listeners
		if (this.onWindowResizeHandler) {
			window.removeEventListener("resize", this.onWindowResizeHandler)
			this.onWindowResizeHandler = null
		}

		// Cancel animation loop
		this.cancelAnimationLoop()

		// Dispose emoticon meshes
		for (let emoticonGroup of this.emoticonMeshes.values()) {
			for (let mesh of emoticonGroup.meshes) {
				if (mesh.geometry) mesh.geometry.dispose()
				if (mesh.material) mesh.material.dispose()
			}
			if (emoticonGroup.activeNoteMarker) {
				emoticonGroup.activeNoteMarker.geometry.dispose()
				emoticonGroup.activeNoteMarker.material.dispose()
			}
		}
		this.emoticonMeshes.clear()
		this.emoticonParticles = []

		for (const state of this.people.values()) {
			state.particleGeometry.dispose()
			state.particleMaterial.dispose()
		}
		this.people.clear()

		// Dispose renderer
		if (this.renderer) {
			this.renderer.dispose()
		}

		// Clear scene
		if (this.scene) {
			this.scene.clear()
		}

		return super.destroy()
	}
}
