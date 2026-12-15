import { drawFaceFeatures, hasEnabledFaceFeatures } from '../visual/2d.face-features.js'
import { drawBars, drawVisualiser } from '../visual/spectrograms.js'
import { UPDATE_FACE_BUTTON_AFTER_FRAMES } from '../settings/options.displays.js'

// We may want a maximim size
// that then get's scaled up proportiaonatly
// so for example, rather than 1000 it may double 500 instead
// so here we specify the max size... if the screen
// grows bigger than the max size then we simply
// divide the screen size by 2 or 3 accordingly
const DEFAULT_PERFORMANCE_BOUNDARY_SIZE = 1080

/**
 * 
 * @returns {String} portrait-primary, portrait-secondary, landscape-primary, or landscape-secondary
 */
export const getScreenOrientation = () => {
	if ('orientation' in screen) 
	{
		// console.log('Screen Orientation API is supported')
		// console.log(`screen Current Orientation: ${screen.orientation.type}`, {video} )
		// screen.orientation.addEventListener('change', function() {
		// 	console.log(`screen New Orientation: ${screen.orientation.type}`);
		// 	// Add custom logic here to handle orientation changes
		// })
		return screen.orientation.type
		
	} 
	const isLandscape = window.innerWidth > window.innerHeight
	console.log('Screen Orientation API is not supported in your browser.', {isLandscape} )
	return isLandscape ? 'landscape-primary' : 'portrait-primary'
}

export const isScreenPortrait = () => getScreenOrientation().startsWith('portrait-')
export const isScreenLandscape = () => getScreenOrientation().startsWith('landscape-')

export const observeOrientationChange = (callback, debounceTime=5 ) => {
	if ('orientation' in screen && screen.orientation && typeof screen.orientation.addEventListener === 'function') {
		screen.orientation.addEventListener('change', callback )
	} else {
		// Polyfill: listen to window resize and call callback if orientation changes
		let lastOrientation = getScreenOrientation()
		let intervalId = -1
		window.addEventListener('resize', function onResize() {

			const current = getScreenOrientation()
			if (current === lastOrientation) {
				// nothing has changed
				return
			}

			clearInterval( intervalId )
			setTimeout( ()=>{
			
				lastOrientation = current
				callback()
			
			}, debounceTime )
		
		})
		//console.log('Screen Orientation API is not supported in your browser. Polyfilling orientation change with resize event.');
	}
}

/**
 * Overwrite these methods in your own displays
 */
export default class AbstractDisplay{

	static index = 0

	name = "AbstractDisplay"
	// allows you to debug this view
	options
	debug = false
	available = false

	count = 0
	frameRate = 0
	frameRateStable = true
	droppedFrames = 0
	droppedFrameRatio = 0

	// for MTV mode
	extraVisualMode = false


	canvas
	canvasWidth
	canvasHeight
	drawsFaceFeaturesOnCanvas = false
	faceFeatureOverlay = null
	faceFeatureContext = null
	effectsDirty = false
	faceFeaturesDirty = false

	// method to run to kickstart unless option autoStart:true
	start = () => { console.info("Display starting", this ) }

	// Linked List --------------------
	nextDisplayLink
	previousDisplayLink
		

	// Loading ------------------------
	loadComplete
	loadFailed

	// private (consume this in the constructor	)
	loading = new Promise((resolve,reject)=>{
		this.loadComplete = resolve
		this.loadFailed = reject
	})

	// Linked List --------------------

	get previousDisplay(){
		return this.previousDisplayLink
	}
	
	get nextDisplay(){
		return this.nextDisplayLink
	}

	get firstDisplay(){
		let i = this
		while(i.previousDisplay)
		{
			i = i.previousDisplay
		}
		return i
	}

	get lastDisplay(){
		let i = this
		while(i.nextDisplayLink)
		{
			i = i.nextDisplayLink
		}
		return i
	}

	get width(){
		return this.canvasWidth
	}

	get height(){
		return this.canvasHeight
	}


	get discoMode(){
		return false
	}
	set discoMode(value){
		this.extraVisualMode = value
	}

	/**
	 * Unique ID for this Display that includes its type
	 * @returns {String} ID
	 */
	get id(){
		return this.name + "_" + AbstractDisplay.index
	}
		
	/**
	 * Lazily create the canvasContext
	 * NB. Ensure you overwrite this in your
	 * displayas this defaults to 2d whereas
	 * you may want webGL or WebGPU for example
	 */
	get canvasContext()
	{
		if (!this.canvas2DContext)
		{
			this.canvas2DContext = this.canvas.getContext('2d')
		}
		return this.canvas2DContext
	}

	constructor(canvas, initialWidth, initialHeight, options={} ){
		this.canvas = canvas
		this.canvas.width = this.canvasWidth = initialWidth
		this.canvas.height = this.canvasHeight = initialHeight
		this.options = {...options}
		this.frameRateMonitor = {
			lastFrameTime: 0,
			windowStartTime: 0,
			frames: 0,
			droppedFrames: 0,
			cooldownUntil: 0
		}
		//
		this.debug = options.debug || false
		AbstractDisplay.index++
		 
		if (options.resize === true)
		{
			// if we want to use the CSS size rather than implicit sizes...
			this.onViewportResize = this.onViewportResize.bind(this) 
			this.resizeObserver = new ResizeObserver(this.onViewportResize)
			this.resizeObserver.observe(canvas, {box: 'content-box'})
		}
	}

	// Create
	
	/**
	 * Remove display from linked list
	 * Delete all references, listeners and handlers
	 * Free up memory
	 */
	async destroy(){
		// CLEAN UP
		this.cancelAnimationLoop()
		this.resizeObserver?.disconnect()
		this.faceFeatureOverlay?.remove()
		this.faceFeatureOverlay = null
		this.faceFeatureContext = null
		this.effectsCanvas?.remove()
		this.effectsCanvas = this.effectsContext = null
		AbstractDisplay.index--
	}

	clearFaceFeatures(){
		if (this.faceFeaturesDirty && this.faceFeatureContext) {
			this.faceFeatureContext.clearRect(0, 0, this.faceFeatureOverlay.width, this.faceFeatureOverlay.height)
		}
		this.faceFeaturesDirty = false
		if (this.effectsDirty && this.effectsContext) {
			this.effectsContext.clearRect(0, 0, this.width, this.height)
		}
		this.effectsDirty = false
	}

	getEffectsContext(){
		if (!this.effectsCanvas && this.canvas.parentNode) {
			this.effectsCanvas = document.createElement('canvas')
			this.effectsCanvas.className = 'canvas-full-size photosynth-display-effects'
			this.effectsCanvas.setAttribute('aria-hidden', 'true')
			this.effectsCanvas.style.pointerEvents = 'none'
			this.effectsCanvas.width = this.width
			this.effectsCanvas.height = this.height
			this.canvas.before(this.effectsCanvas)
			this.effectsContext = this.effectsCanvas.getContext('2d')
		}
		return this.effectsContext
	}
	getParticleContext(){
		const context = this.getEffectsContext()
		if (context) this.effectsDirty = true
		return context
	}

	/** Render facial details above renderers that own a WebGL/WebGPU canvas. */
	drawFaceFeatures(person, colours, beatJustPlayed = false){
		if (this.drawsFaceFeaturesOnCanvas || typeof document === 'undefined' || !this.canvas?.parentNode)
		{
			return false
		}
		if (!person?.data || (typeof hasEnabledFaceFeatures === 'function' && !hasEnabledFaceFeatures(this.options, person.options)))
		{
			return false
		}
		if (!this.faceFeatureOverlay)
		{
			this.faceFeatureOverlay = document.createElement('canvas')
			this.faceFeatureOverlay.className = 'canvas-full-size photosynth-face-features'
			this.faceFeatureOverlay.setAttribute('aria-hidden', 'true')
			this.faceFeatureOverlay.style.pointerEvents = 'none'
			this.canvas.after(this.faceFeatureOverlay)
			this.faceFeatureContext = this.faceFeatureOverlay.getContext('2d')
		}
		if (!this.faceFeatureContext)
		{
			return false
		}
		if (this.faceFeatureOverlay.width !== this.canvas.width || this.faceFeatureOverlay.height !== this.canvas.height)
		{
			this.faceFeatureOverlay.width = this.canvas.width
			this.faceFeatureOverlay.height = this.canvas.height
		}
		const drew = drawFaceFeatures(this.faceFeatureContext, person, colours, this.options, beatJustPlayed)
		if (drew) this.faceFeaturesDirty = true
		return drew
	}
	
	/**
	 * 
	 * @param {AbstractDisplay} display 
	 */
	addDisplay( display ){
		const last = this.lastDisplay
		// navigate to end of chain and append our new display
		last.nextDisplayLink = display
		display.previousDisplayLink = last
	}

	/**
	 * 
	 */
	drawHitArea(x,y,width,height, colour="transparent"){
		// create path
		const path = new Path2D()
		// path.arc(150, 75, 50, 0, 2 * Math.PI)
		path.rect(x,y,width,height)
		// draw to canvas
		this.canvasContext.fillStyle = colour
		this.canvasContext.fill(path)
		return path
	}

	cancelAnimationLoop(){
		this.animationLoopRunning = false
		cancelAnimationFrame(this.loopId)
	}
	
	// This varies for each display but here we create a neverending
	// loop using requestFrame - be sure to overwrite
	setAnimationLoop( callback, autoStart=false ){
		this.cancelAnimationLoop()
		const looper = ()=>{
			callback()
			if (this.animationLoopRunning) this.loopId = requestAnimationFrame(looper)
		}
		this.start = () => {
			if (this.animationLoopRunning) return
			this.animationLoopRunning = true
			looper()
		}
		if (autoStart)
		{
			this.start()
		}
	}

	/**
	 * Keep a person's button on their face without altering the DOM every frame.
	 * Each person is timed separately, in the frames counted by render()
	 */
	followPersonButton(person, prediction){
		if (!person) return
		this.buttonFrames ??= new WeakMap()
		const since = this.count - this.buttonFrames.get(person)
		// a negative gap means the frame counter has wrapped around
		if (since >= 0 && since < (this.options.updateFaceButtonAfter ?? UPDATE_FACE_BUTTON_AFTER_FRAMES)) return
		this.buttonFrames.set(person, this.count)
		this.movePersonButton(person, prediction)
	}

	movePersonButton(person, prediction){
		const boundingBox = prediction?.box
		if (!boundingBox || !person?.moveButton) return
		const boundingBoxWidth = boundingBox.width || boundingBox.xMax - boundingBox.xMin
		const boundingBoxHeight = boundingBox.height || boundingBox.yMax - boundingBox.yMin
		if (!Number.isFinite(boundingBoxWidth) || !Number.isFinite(boundingBoxHeight) ||
			!Number.isFinite(boundingBox.xMin) || !Number.isFinite(boundingBox.yMin)) return
		const xRange = Math.max(1 - boundingBoxWidth, Number.EPSILON)
		const yRange = Math.max(1 - boundingBoxHeight, Number.EPSILON)
		
		const x = Math.min(Math.max(boundingBox.xMin / xRange, 0), 1)
		const y = Math.min(Math.max(boundingBox.yMin / yRange, 0), 1)
		
		// if we are flipping the display because the video
		// is not inverted, then the button needs to be flipped
		const xFlip = this.options.flipX ? 1 - x : x
		const yFlip = this.options.flipY ? 1 - y : y
		
		//console.error("Display", display.width, display.height, {boundingBoxWidth,boundingBoxHeight,boundingBox} )
		person.moveButton( xFlip, yFlip, boundingBoxWidth, boundingBoxHeight ) 
	}

	/**
	 * Empty the canvas and paint it transparent
	 */
	clear() {
		if (this.effectsDirty && this.effectsContext) {
			this.effectsContext.clearRect(0, 0, this.width, this.height)
		}
		this.effectsDirty = false
	}

	/**
	 * Draw a Person model to the screen
	 */
	drawPerson( person, beatJustPlayed, colours, options={} ){}
	
	/**
	 * Draw a Person model to the screen
	 */
	drawElement(element, x = 0, y = 0, flip = false, width = this.width, height = this.height, options = {}){
		const context = this.getEffectsContext()
		if (!context) return
		this.effectsDirty = true
		context.save()
		if (options.blendMode) context.globalCompositeOperation = options.blendMode
		if (options.opacity !== undefined) context.globalAlpha = Math.max(0, Math.min(1, options.opacity))
		if (flip) { context.translate(width, 0); context.scale(-1, 1) }
		context.drawImage(element, x, y, width, height)
		context.restore()
	}
	
	/**
	 * VU Meter bars
	 * @param {FFT} dataArray 
	 * @param {Number} bufferLength 
	 */
	drawBars(dataArray, bufferLength){
		const context = this.getEffectsContext()
		if (context) {
			this.effectsDirty = true
			drawBars(context, dataArray, bufferLength)
		}
	}
	
	/**
	 * VU Visuals feast!
	 * @param {FFT} dataArray 
	 * @param {Number} bufferLength 
	 */
	drawVisualiser(dataArray, bufferLength, type, timeData, notes){
		const context = this.getEffectsContext()
		if (context) {
			this.effectsDirty = true
			drawVisualiser(context, dataArray, bufferLength, type, timeData, notes)
		}
	}

	drawInstrument(boundingBox, instrumentName, extra){}

	drawText( x, y, text, size, align, font, invertColours ){}
	drawParagraph(x, y,  paragraphh, size, lineHeight, invertColours ){}
	drawEmoticon( x, y, emoji, rotationZ=0, rotationY=0, rotationX=0, activeCircleIndex=-1, numberOfNotesInKey=12, flipX=false, noteRangeDegrees=90, activeNoteColour='#fff' ){}
	drawOctaveIndicator( x, y, octave, octaveLow, octaveHigh, height=54 ){}
	drawStrumIndicator( x, y, sideRail, height=54, accentColour='#fff' ){}

	
	setFilter( filterIndex ){}
	
	/**
	 * Next Filter for the post processing
	 */
	nextFilter(){}

	/**
	 * Reset Filter to none
	 */
	resetFilter(){}

	postProcess( options ){}

	updateFrameRateMonitor(now = performance.now()){
		const monitor = this.frameRateMonitor
		if (!monitor)
		{
			return
		}

		if (!monitor.lastFrameTime)
		{
			monitor.lastFrameTime = now
			monitor.windowStartTime = now
			return
		}

		const delta = now - monitor.lastFrameTime
		monitor.lastFrameTime = now

		if (delta <= 0 || delta > 1000)
		{
			monitor.windowStartTime = now
			monitor.frames = 0
			monitor.droppedFrames = 0
			return
		}

		const targetFps = this.options.targetFrameRate ?? 60
		const targetFrameTime = 1000 / targetFps
		const droppedFrameMultiplier = this.options.droppedFrameMultiplier ?? 1.5
		monitor.frames++

		if (delta > targetFrameTime * droppedFrameMultiplier)
		{
			monitor.droppedFrames++
		}

		const sampleFrames = this.options.frameRateSampleFrames ?? 90
		if (monitor.frames < sampleFrames)
		{
			return
		}

		const elapsed = now - monitor.windowStartTime
		this.frameRate = elapsed > 0 ? (monitor.frames * 1000) / elapsed : 0

		const droppedFrameRatio = monitor.droppedFrames / monitor.frames
		this.droppedFrames = monitor.droppedFrames
		this.droppedFrameRatio = droppedFrameRatio
		const minimumStableFrameRate = this.options.minimumStableFrameRate ?? targetFps * 0.9
		const maximumDroppedFrameRatio = this.options.maximumDroppedFrameRatio ?? 0.1
		this.frameRateStable = this.frameRate >= minimumStableFrameRate && droppedFrameRatio <= maximumDroppedFrameRatio

		if (!this.frameRateStable)
		{
			this.reduceGeometrySubdivisionsForFrameRate()
		}

		monitor.windowStartTime = now
		monitor.frames = 0
		monitor.droppedFrames = 0
	}

	reduceGeometrySubdivisionsForFrameRate(){
		if (this.options.adaptiveGeometrySubdivisions === false)
		{
			return false
		}

		const currentSubdivisions = this.options.geometrySubdivisions ?? 0
		if (currentSubdivisions <= 0)
		{
			return false
		}

		const now = performance.now()
		if (now < (this.frameRateMonitor?.cooldownUntil ?? 0))
		{
			return false
		}

		const nextSubdivisions = currentSubdivisions - 1
		const changed = this.setGeometrySubdivisions(nextSubdivisions, "framerate")
		if (changed && this.frameRateMonitor)
		{
			this.frameRateMonitor.cooldownUntil = now + (this.options.adaptiveSubdivisionCooldown ?? 1500)
		}
		return changed
	}

	setGeometrySubdivisions(value, reason = "manual"){
		const previous = this.options.geometrySubdivisions ?? 0
		const next = Math.max(0, Math.floor(Number(value) || 0))

		if (next === previous)
		{
			return false
		}

		this.options.geometrySubdivisions = next
		this.onGeometrySubdivisionsChanged(next, previous, reason)
		console.info("Display geometry subdivisions changed", {
			display:this.name,
			previous,
			next,
			reason,
			frameRate:this.frameRate,
			droppedFrames:this.droppedFrames,
			droppedFrameRatio:this.droppedFrameRatio
		})
		return true
	}

	onGeometrySubdivisionsChanged(value, previous, reason){}

	/**
	 * Draw to screen?
	 */
	render(){ 
		this.updateFrameRateMonitor()
		this.onRender()
	}
	
	/**
	 * converts the canvas into a PNG / JPEG and adds returns as a blob?
	 * @param {String} type 
	 * @returns Blob
	 */
	takePhotograph(type="image/png"){}

    /**
     * Prevents Overgrowth and small sizes too :)
     * @param {Number} displayWidth 
     * @param {Number} displayHeight 
     * @returns 
     */	
	setSize(width, height){	
		if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0)
		{
			return false
		}
		width = Math.max(1, Math.floor(width))
		height = Math.max(1, Math.floor(height))
		if (this.canvasWidth === width && this.canvasHeight === height &&
			this.canvas.width === width && this.canvas.height === height) return false
		this.canvasWidth = width
		this.canvasHeight = height
		if (this.canvas.width !== width) this.canvas.width = width
		if (this.canvas.height !== height) this.canvas.height = height
		if (this.effectsCanvas) {
			if (this.effectsCanvas.width !== width) this.effectsCanvas.width = width
			if (this.effectsCanvas.height !== height) this.effectsCanvas.height = height
		}
		
		this.onResize(width, height)
		return true
	}
	
    /**
     * Prevents Overgrowth and small sizes too :)
     * @param {Number} displayWidth 
     * @param {Number} displayHeight 
     * @param {Number} dpr - pixe density 
     * @returns 
     */
    resizeCanvasToDisplaySize(width, height, dpr ){
		if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0 ||
			!Number.isFinite(dpr) || dpr <= 0 || !Number.isFinite(width * dpr) || !Number.isFinite(height * dpr)) return false

        // do we ignore the DPR too???
        let displayWidth = Math.round(width * dpr)
        let displayHeight = Math.round(height * dpr)
        let scaleFactor = 1

        // HALVE if over size, and keep halving it till it is smaller
        // the CSS should automatically scale it up
        const screenBoundary = DEFAULT_PERFORMANCE_BOUNDARY_SIZE
        while (displayWidth > screenBoundary || displayHeight > screenBoundary)
        {
            displayWidth /= 2
            displayHeight /= 2
            scaleFactor++
        }
		displayWidth = Math.max(1, Math.floor(displayWidth))
		displayHeight = Math.max(1, Math.floor(displayHeight))
      
        // console.info( "size",{ displayWidth, displayHeight, dpr, width, height })
        // Get the size the browser is displaying the canvas in device pixels.
        // Check if the canvas is not the same size.
        const needResize = this.canvas.width !== displayWidth || this.canvas.height !== displayHeight

        if (needResize) 
        {
            this.started = true

           this.setSize(displayWidth, displayHeight)
        }

        return needResize
    }

	// EVENTS -----------------------------------------------------
	onRender(){

	}

	onResize(width, height){

	}

    /**
     * EVENT
     * @param {Array} entries 
     */
    onViewportResize(entries) {
       
        for (const entry of entries) 
        {
            let width
            let height
            let dpr = window.devicePixelRatio
            // let dprSupport = false

            if (entry.devicePixelContentBoxSize) {
                // NOTE: Only this path gives the correct answer
                // The other paths are an imperfect fallback
                // for browsers that don't provide anyway to do this
                width = entry.devicePixelContentBoxSize[0].inlineSize
                height = entry.devicePixelContentBoxSize[0].blockSize
                dpr = 1 // it's already in width and height
                // dprSupport = true

            } else if (entry.contentBoxSize) {

                if (entry.contentBoxSize[0]) {

                    width = entry.contentBoxSize[0].inlineSize
                    height = entry.contentBoxSize[0].blockSize

                } else {

                    // legacy
                    width = entry.contentBoxSize.inlineSize
                    height = entry.contentBoxSize.blockSize
                }

            } else {
                // legacy
                width = entry.contentRect.width
                height = entry.contentRect.height
            }

            this.resizeCanvasToDisplaySize(width, height, dpr)
        }
    }
}
