/**
 * Generic 2D Canvas to override
 */
import Stats from 'stats-gl'
import AbstractDisplay from "./display-abstract.js"
import { DISPLAY_CANVAS_2D } from "./display-types.js"
import { createNoteCircleData } from "./note-circle.js"
import { createOctaveLineData, createStrumLineData, drawOctaveLines, drawStrumLines } from "./octave-indicator.js"

import { drawNotation as drawTraditionalNotation } from '../audio/notation.js'

import { drawCircle, drawCircles, drawElement, drawRoundedRect } from "../visual/2d.js"
// import { drawEye } from "../visual/2d.eyes"
// import { drawLip } from "../visual/2d.mouth"
import { hasOffscreenCanvasCapability} from '../capabilities.js'
import { drawBars, drawWaves, drawVisualiser } from "../visual/spectrograms.js"
import { drawInstrument, drawParagraph, drawRotatedText, drawText } from "../visual/2d.text.js"
import { SpriteSheet } from '../visual/sprite-sheet.js'
import { MIRRORABLE_EMOJIS } from '../models/emoji.js'

const DEFAULT_FILTER = {
	name:"source-over",
	description:"This is the default setting and draws new shapes on top of the existing canvas content."
}

const FILTER_LIBRARY = [
	{
		name:"source-over",
		description:"This is the default setting and draws new shapes on top of the existing canvas content."
	},
	{
		name:"screen",
		description:"The pixels are inverted, multiplied, and inverted again. A lighter picture is the result (opposite of multiply)"
	},
	// {
	// 	name:"source-in",
	// 	description:"The new shape is drawn only where both the new shape and the destination canvas overlap. Everything else is made transparent."
	// },
	// {
	// 	name:"source-out",
	// 	description:"The new shape is drawn where it doesn't overlap the existing canvas content."
	// },
	// {
	// 	name:"source-atop",
	// 	description:"The new shape is only drawn where it overlaps the existing canvas content."
	// },

	// {
	// 	name:"destination-over",
	// 	description:"New shapes are drawn behind the existing canvas content."
	// },
	// {
	// 	name:"destination-in",
	// 	description:"The existing canvas content is kept where both the new shape and existing canvas content overlap. Everything else is made transparent."
	// },
	// {
	// 	name:"destination-out",
	// 	description:"The existing content is kept where it doesn't overlap the new shape."
	// },
	// {
	// 	name:"destination-atop",
	// 	description:"The existing canvas is only kept where it overlaps the new shape. The new shape is drawn behind the canvas content."
	// },

	{
		name:"lighter",
		description:"Where both shapes overlap the color is determined by adding color values."
	},
	// {
	// 	name:"copy",
	// 	description:"Only the new shape is shown."
	// },
	{
		name:"xor",
		description:"Shapes are made transparent where both overlap and drawn normal everywhere else."
	},
	{
		name:"multiply",
		description:"The pixels of the top layer are multiplied with the corresponding pixel of the bottom layer. A darker picture is the result."
	},

	{
		name:"overlay",
		description:"A combination of multiply and screen. Dark parts on the base layer become darker, and light parts become lighter."
	},
	{
		name:"darken",
		description:"Retains the darkest pixels of both layers."
	},
	{
		name:"lighten",
		description:"Retains the lightest pixels of both layers."
	},

	{
		name:"color-dodge",
		description:"Divides the bottom layer by the inverted top layer."
	},
	{
		name:"color-burn",
		description:"Divides the inverted bottom layer by the top layer, and then inverts the result."
	},

	{
		name:"hard-light",
		description:"A combination of multiply and screen like overlay, but with top and bottom layer swapped."
	},
	{
		name:"soft-light",
		description:"A softer version of hard-light. Pure black or white does not result in pure black or white."
	},

	{
		name:"difference",
		description:"Subtracts the bottom layer from the top layer or the other way round to always get a positive value."
	},
	{
		name:"exclusion",
		description:"Like difference, but with lower contrast."
	},

	{
		name:"hue",
		description:"Preserves the luma and chroma of the bottom layer, while adopting the hue of the top layer."
	},
	{
		name:"saturation",
		description:"Preserves the luma and hue of the bottom layer, while adopting the chroma of the top layer."
	},
	// could be good but expensive
	{
		name:"color",
		description:"Preserves the luma of the bottom layer, while adopting the hue and chroma of the top layer."
	},
	{
		name:"luminosity",
		description:"Preserves the hue and chroma of the bottom layer, while adopting the luma of the top layer."
	},
]
//.reverse()

const DEFAULT_OPTIONS_DISPLAY_CANVAS = {
	offscreen:false,
	debug:false,
	stats:false,
	resize:false
}
const EMOJI_SPRITE_FONT = '900 54px "noto-emoji"'
const EMOJI_VISUAL_OFFSET_Y = -15

const createEmojiSpriteSheet = () => {
	const sprites = new SpriteSheet()
	sprites.preloadMirroredEmojis(MIRRORABLE_EMOJIS, { font:EMOJI_SPRITE_FONT })
	return sprites
}
let stats

/**
 * Canvas based front end engine for Tensor flow @media pipe
 * new Display2D( document.getElementById('interface') ) // document.querySelector("canvas")
 */
export default class Display2D extends AbstractDisplay{

	name = DISPLAY_CANVAS_2D
	
	canvas2DContext = null
	emojiSprites = null

	filterIndex = 0

	get type() {
		return DISPLAY_CANVAS_2D
	}
	getParticleContext(){ return this.canvasContext }

	get filterModel(){
		return FILTER_LIBRARY[this.filterIndex]
	}

	get filter(){
		return this.filterModel.name
	}

	get filterDescription(){
		return this.filterModel.description
	}

	/**
	 * Lazily create the canvasContext
	 */
	get canvasContext()
	{
		if (!this.canvas2DContext)
		{
			this.canvas2DContext = this.canvas.getContext('2d')
		}
		return this.canvas2DContext
	}

	get nextFilterIndex()
	{
		return (this.filterIndex + 1) % FILTER_LIBRARY.length
	}

	constructor( canvas, initialWidth, initialHeight, options=DEFAULT_OPTIONS_DISPLAY_CANVAS )
	{
		const applicableCanvas = options.offscreen && hasOffscreenCanvasCapability() ? canvas.transferControlToOffscreen() : canvas
		options = Object.assign( {}, DEFAULT_OPTIONS_DISPLAY_CANVAS, options )
		super( applicableCanvas, initialWidth, initialHeight, options )
		this.emojiSprites = createEmojiSpriteSheet()
		// immediately fetch context?  this is useful for immediate rendering
		// NB. this will destroy the offscreen canvas
		if (!options.offscreen) 
		{
			// this.getContext
		}

		// TODO: Load any specified worker


		this.create(applicableCanvas, options).then( e=>{
			this.loadComplete("ready")
		}).catch(error => {
			console.error("ERROR loading display root data", error)
			this.loadFailed(error)
		})
	}

	/**
	 * Finds canvas
	 */
	async create( canvas, options)
	{
		canvas.addEventListener("click", e => this.nextFilter() )
		
		if (options.debug)
		{
			this.addDebugElements()
		}
			
		if (options.stats)
		{
			this.addStats( canvas )
		}

		this.available = true
		return true
	}

	async destroy(){
		await super.destroy()
		if (stats)
		{
			this.removeStats()
		}

		if (this.available)
		{

		}
		return false
	}

	render(){
		if (stats)
		{
			stats.update()
		}
		this.count++
		super.render()
	}

	
	addDebugElements(){

	}

	
	/**
	 * Stats Options
	 * logsPerSecond: How often to log performance data, in logs per second. graphsPerSecond: How often to update the graph, in graphs per second.
	 * trackGPU: A boolean value to enable or disable GPU tracking.
	 * trackHz: A boolean value to enable or disable Hz tracking.
	 * trackCPT: (Threejs specific) A boolean value to enable or disable Threejs Compute Shading tracking.
	 * samplesLog: Number of recent log samples to keep for computing averages.
	 * samplesGraph: Number of recent graph samples to keep for computing averages.
	 * precision: Precision of the data, in number of decimal places (only affects CPU and GPU).
	 * minimal: A boolean value to control the minimalistic mode of the panel display. If set to true, a simple click on the panel will switch between different metrics.
	 *  mode: Sets the initial panel to display - 0 for FPS, 1 for CPU, and 2 for GPU (if supported).
	 *  horizontal: Display the canvases on the X axis, set to align on vertical axis.
	 * 
	 */
	addStats(canvas){
		if (!stats)
		{
			const statsOptions = {
				trackGPU: false,
				trackHz: true,
				trackCPT: false,
				logsPerSecond: 2,
				graphsPerSecond: 3,	// (30)
				samplesLog: 4, 
				samplesGraph: 10, 
				precision: 2, 
				horizontal: true,
				minimal: true, 
				mode: 0
			}
			stats =  new Stats(statsOptions)
			stats.init(canvas)
		}
		if (!document.getElementById("realtime-statistics"))
		{
			const element = document.body.appendChild(stats.dom)
			element.id="realtime-statistics"
			element.className="statistics"
		}
	}

	/**
	 * Remove the stats panel
	 */
	removeStats(){
		if (stats)
		{
			document.body.removeChild(stats.dom)
			stats.end()
			stats.destroy()
			stats = null
		}
	}

	/**
	 * Next Filter for the post processing. 
	 * WARNING : Some of these make the person invisible!
	 */
	resetFilter(){
		this.canvasContext.globalCompositeOperation = DEFAULT_FILTER.name
		// console.info("Display filter RESET", this.filter, this.filterDescription )
	}

	setFilter( filterIndex ){
		this.filterIndex = filterIndex
		// console.info("Display filter", this.filter, this.filterDescription )
	}

	/**
	 * Next Filter for the post processing. 
	 * WARNING : Some of these make the person invisible!
	 */
	nextFilter(){
		this.setFilter( this.nextFilterIndex )
		console.info("Display filter", this.filter, this.filterDescription, this.filterModel )
	}

	/**
	 * Empty the canvas and paint it transparent
	 */
	clear() {
		this.canvasContext.clearRect( 0,0, this.width, this.height )
	}

	/**
	 * Paints an existing element onto our display
	 * Used to paint a video frame to the canvas
	 * @param {HTMLElement} element - video / image
	 * @param {Number} x - default to 0
	 * @param {Number} y - default to 0
	 * @param {Boolean} flip - default to true
	 */
	drawElement( element, x=0, y=0, flip=true, width, height, options={} ){
		const context = this.canvasContext
		if (!options.filter && !options.blendMode && options.opacity === undefined) return drawElement(context, element, x, y, flip, width, height)
		context.save()
		try {
			// Blend only this layer; video and later face overlays keep their own state.
			context.globalCompositeOperation = options.blendMode ?? this.filter
			if (options.opacity !== undefined) context.globalAlpha = Math.max(0, Math.min(1, options.opacity))
			drawElement( context, element, x, y, flip, width, height )
		} finally {
			context.restore()
		}
	}

	/**
	 * You'll likely want to write your own...
	 * @param {Person} person 
	 */
	drawPerson( person, beatJustPlayed, colours, options={} ){
		this.followPersonButton(person, person?.data)
	}
	
	/**
	 * VU Meter bars
	 * @param {FFT} dataArray 
	 * @param {Number} bufferLength 
	 */
	drawBars( dataArray, bufferLength ){

		drawBars( this.canvasContext, dataArray, bufferLength )
	}
		
	/**
	 * VU Meter bars
	 * @param {FFT} dataArray 
	 * @param {Number} bufferLength 
	 */
	drawWaves( dataArray, bufferLength ){

		drawWaves( this.canvasContext, dataArray, bufferLength )
	}
		
	/**
	 * Audio and played-note visualisation
	 * @param {FFT} dataArray 
	 * @param {Number} bufferLength 
	 */
	drawVisualiser( dataArray, bufferLength, type = "vu", timeData = null, notes = null ){
		drawVisualiser(this.canvasContext, dataArray, bufferLength, type, timeData, notes)
	}

	drawInstrument(x, y, instrumentName, extra, fontSize=24 ){
		drawInstrument( this.canvasContext, x, y, instrumentName, extra, fontSize ) 
	}

	drawParagraph(x, y,  paragraph, size, lineHeight, invertColours, align="center", font="Oxanium", maxWidth ){
		drawParagraph( this.canvasContext, x, y, paragraph, size, lineHeight, invertColours, align, font, maxWidth )
	}

	drawText( x, y, text, size=24, align="center", font="oxanium", invertColours=false ){
		drawText( this.canvasContext, x, y, text, size, align, font, invertColours )
	}

	drawNotation(x, y, noteNumbers = [], octave, size = 32) {
		this.canvasContext.save()
		this.canvasContext.shadowColor = 'rgba(0, 0, 0, 0.9)'
		this.canvasContext.shadowBlur = 0
		this.canvasContext.shadowOffsetX = 2
		this.canvasContext.shadowOffsetY = 2
		drawTraditionalNotation(this, x, y, noteNumbers, octave, size)
		this.canvasContext.restore()
	}

	
	/**
	 * 
	 * @param {Number} cx 
	 * @param {Number} cy 
	 * @param {Number} range 
	 * @param {Number} numberOfPoints 
	 */
	getNoteCircleData( cx, cy, range=90, radius=70, numberOfPoints=12 ){
		return createNoteCircleData(cx, cy, range, radius, numberOfPoints)
	}

	/**
	 * 
	 */
	drawEmoticon( x, y, emoji, rotationZ=0, rotationY=0, rotationX=0, activeCircleIndex=-1, numberOfNotesInKey=12, flipX=false, noteRangeDegrees=90, activeNoteColour='#fff' ){
		const size = 54
		if (emoji) {
			const context = this.canvasContext
			context.save()
			context.transform(0, rotationY, rotationX, 0, x, y + EMOJI_VISUAL_OFFSET_Y)
			context.rotate(rotationZ)
			const drawnFromSprite = this.emojiSprites?.draw(context, emoji, 0, 0, {
				font:`900 ${size}px "noto-emoji"`,
				mirrored:flipX
			})
			context.restore()
			if (!drawnFromSprite) {
				drawRotatedText(context, x, y + EMOJI_VISUAL_OFFSET_Y, emoji, size, rotationZ, rotationX, rotationY, "center", "noto-emoji", false, flipX)
			}
		}
	
		if (numberOfNotesInKey > 0)
		{
			// draw the positions for the actual scales
			const data = this.getNoteCircleData( x, y + EMOJI_VISUAL_OFFSET_Y - 4, noteRangeDegrees, size * 0.67, numberOfNotesInKey )
			let activeCircle
			if (activeCircleIndex > -1){
				// draw the active circle
				activeCircle = data[ Math.min(activeCircleIndex,data.length - 1)]
				activeCircle.radius = 4
			}
			drawCircles( this.canvasContext, data, 2, 0, '#fff' )
			if (activeCircle)
			{
				drawCircle(this.canvasContext, activeCircle.x, activeCircle.y, 2.25, 0, activeNoteColour)
			}
			// console.log("drawEmoticon", x, y, emoji, rotationZ, data )
		}
	}


	/**
	 * Draws a background for things to overlay
	 * @param {Number} x 
	 * @param {Number} y 
	 * @param {Number} width 
	 * @param {Number} height 
	 * @param {Number} radius 
	 * @param {Number} fillColour 
	 * @param {Number} lineColour 
	 * @param {Number} strokeWidth 
	 */
	drawRectangle(x, y, width, height, radius=0, fillColour="#FFFFFF", lineColour="#000000", strokeWidth=1 ){ 
		
		this.canvasContext.strokeStyle = lineColour
		this.canvasContext.fillStyle  = fillColour || lineColour
		this.canvasContext.strokeWidth = strokeWidth

		console.error( "drawRectangle(", {x, y, width, height, radius} )
		drawRoundedRect( this.canvasContext, x, y, width, height, radius, true, true )
	}
	
	/**
	 * Overwrite the existing canvas with the same one but
	 * positioned at a specific offset to make it look cool
	 * @param {Number} offsetX 
	 * @param {Number} offsetY 
	 */
	overdraw( offsetX=0, offsetY=-1) {
		
		// ctx.clearRect(0, 0, width, height);
		if (!this.canvas || this.canvas.width <= 0 || this.canvas.height <= 0)
		{
			return false
		}
		
		//this.canvasContext.translate(0, -1)
		this.canvasContext.drawImage( this.canvas, offsetX, offsetY )
		// for (var i = 0; i < numImages; i++) {
		// 	this.canvasContext.drawImage(img, i * img.width, 0);
		// }
		// 
		return true
	}

	drawOctaveIndicator(x, y, octave, octaveLow, octaveHigh, height=54) {
		const lines = createOctaveLineData(x + 38, y + EMOJI_VISUAL_OFFSET_Y - 2, octave, octaveLow, octaveHigh, {height})
		drawOctaveLines(this.canvasContext, lines)
	}

	drawStrumIndicator(x, y, sideRail, height=54, accentColour='#fff') {
		const strumData = createStrumLineData(x + 38, y + EMOJI_VISUAL_OFFSET_Y - 2, sideRail, {height})
		drawStrumLines(this.canvasContext, strumData, accentColour)
	}

	/**
	 * Converts the canvas into a PNG / JPEG and adds returns as a blob?
	 * @param {String} type 
	 * @returns Blob
	 */
	takePhotograph(type="image/png"){
		// TODO: reassemble canvas with logo and stuff?
		return this.canvas.toDataURL(type)
	}
	
	/**
	 * Post process the canvas with some kind of effect
	 * Here the effect will offset the image on the canvas
	 * @param {Object} options 
	 */
	postProcess( options ){
		if (!this.canvas || this.canvas.width <= 0 || this.canvas.height <= 0)
		{
			return false
		}
		if (Number.isInteger(options.filterIndex) && options.filterIndex !== this.filterIndex)
		{
			this.filterIndex = options.filterIndex % FILTER_LIBRARY.length
		}
		this.canvasContext.save()	
		this.canvasContext.globalCompositeOperation = this.filter
		// use this filter
		this.overdraw( options.offsetX ?? 0, options.offsetY ?? 0 )
		this.canvasContext.restore()
		return true
	}
}
