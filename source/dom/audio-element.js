import { addTooltip, removeTooltip } from './tooltips.js'
import { audioContext, getMasterMixdown } from '../audio/audio.js'
import { createButton } from './button'

const createCanvasProgressBar = (width, height) => {
	const canvas = document.createElement("canvas")
	canvas.className = "audio-progress"
	canvas.width = width
	canvas.height = height
	return canvas
}

export const createAudioElement = (src, fileName, downloadCallback, waveform=null ) => {
	
	const width = 100
	const height = 1

	let isPlaying = false

	const buttons = []
	const unique = Math.ceil( Date.now() * 10000000 )
	const id = `audio-${unique}`
	
	const wrapper = document.createElement("div")
	wrapper.className = "audio-player paused instrument-"+fileName
	wrapper.id = id

	const progressBar = createCanvasProgressBar(  width, height )
	const canvasContext = progressBar.getContext("2d")
	
	// we guess how long the duration is until the meta tells us for sure
	const estimatedAudioDuration = 3 * 1000

	let audio = new Audio()
	let duration = audio.duration || estimatedAudioDuration
	let currentTime = audio.currentTime	|| 0

	// console.log("Creating an audio element...", audio, {src,fileName, duration, currentTime})
	
	audio.className = "audio-file"
	audio.playbackRate = 1
	audio.onload = e =>{
		URL.revokeObjectURL(src)
	}
	audio.onloadedmetadata = e => {
		// probably infinity!
		duration = !isNaN(audio.duration) ? audio.duration : estimatedAudioDuration
		currentTime = audio.currentTime
	}

	// audio.onprogress = e =>{
	// 	console.log("change indicator", e)
	// }

	audio.ontimeupdate = e =>{
		currentTime = audio.currentTime
		duration = audio.duration
		const progress = currentTime / duration
		// cheeat and use canvas for progress
		canvasContext.clearRect(0, 0, width, height)
	
		canvasContext.fillStyle = "white"
		canvasContext.fillRect(0, 0, progress * width, height)
		// expensive : wrapper.setAttribute("style", `--progress:${progress}` )
	}
	audio.src = URL.createObjectURL(src)
	audio.loop = true

	// hijack and re route the audio
	const proxy = audioContext.createMediaElementSource(audio)
	proxy.connect( getMasterMixdown() )

	const menu = document.createElement("menu")
	menu.className = "audio-download-menu"

	// fileName
	const textPlay = `Play <strong>${fileName}</strong> loop`
	const textPause = `Pause <strong>${fileName}</strong> loop`

	const playPause = createButton(textPlay,`Play or Pause ${fileName} loop`, "button-play-pause" )
	const toggleLoopPlayback = () => {
		isPlaying ? audio.pause() : audio.play()
		isPlaying = !isPlaying
		wrapper.classList.toggle("paused", !isPlaying)
		playPause.innerHTML = isPlaying ? textPause : textPlay
		playPause.setAttribute("aria-pressed", String(isPlaying))
	}
	playPause.addEventListener("mousedown", toggleLoopPlayback)
	playPause.addEventListener("click", e => { if (e.detail === 0) toggleLoopPlayback() })

	buttons.push( playPause )

	const exitButton = document.createElement("button")
	exitButton.className = "button-close"
	exitButton.textContent = "Exit"
	exitButton.setAttribute("aria-label", `Clear this loop`) 
	exitButton.addEventListener("click", e => {
		// DESTROY
		audio.pause()
		audio.ontimeupdate = audio.onloadedmetadata = audio.onload = null
		audio.currentTime = 0
		URL.revokeObjectURL(audio.src)
		proxy.disconnect()
		audio = null
		wrapper.parentElement.removeChild(wrapper)
		buttons.forEach( button => removeTooltip( button) )
	})
	
	buttons.push( exitButton )

	const anchor = document.createElement("a")
	anchor.className = "audio-downloader"
	const extension=src.type?.includes('mp4')?'mp4':src.type?.includes('ogg')?'ogg':src.type?.includes('wav')?'wav':'webm'
	anchor.textContent = `Download this audio file (${extension.toUpperCase()})`
	anchor.download = `${fileName}.${extension}`
	anchor.href = audio.src
		
	wrapper.appendChild(anchor)
	wrapper.appendChild(playPause)
	wrapper.appendChild(audio)
	wrapper.appendChild(menu)
	wrapper.appendChild(exitButton)

	const fileTypes = [extension]

	fileTypes.forEach( buttonName => {
		const button = document.createElement("button")
		button.textContent = buttonName
		button.setAttribute("aria-label", `Download as an ${buttonName} file`) 
		button.type = "button"
		button.className = `download button-download-${buttonName}`
		button.addEventListener("click", e => {
			// user has clicked the download button...
			downloadCallback && downloadCallback(buttonName)
		})
		buttons.push( button )
		menu.appendChild(button)
	})

	buttons.forEach( button => addTooltip( button) )
	
	if (waveform)
	{
		const interactiveWaveform = document.createElement("div")
		interactiveWaveform.className ="waveform-wrapper"
		interactiveWaveform.innerHTML = waveform
		interactiveWaveform.appendChild(progressBar)
		wrapper.appendChild(interactiveWaveform)
	}
	
	return wrapper
}

export const appendAudioElement = ( src, fileName, downloadCallback, waveform ) => {
	src = Array.isArray(src) ? src[0] : src
	const audio = createAudioElement(src, fileName, downloadCallback, waveform)
	document.getElementById("recorded-audio").appendChild( audio )
	// Scroll the audio frame into view
	// The loop may already have been cleared by the next frame
	requestAnimationFrame( ()=>audio.isConnected && audio.scrollIntoView() )
}
