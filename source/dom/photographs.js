import { takePhotograph } from '../visual/2d'

let photographCounter = 0

export const createPhotographElement = (canvas) => {
	const unique = (1000 + (++photographCounter) + "" ).replace("1","")
	const id = `photograph-${unique}`
	const dimensions = {
		w:canvas.width,
		h:canvas.height
	}
	const img = new Image()
	img.src = takePhotograph(canvas)
	img.alt = "Photograph taken " + Date.now().toString()
	// an unsized canvas gets no attribute, as zero would hide the photograph
	if (dimensions.w > 0) img.width = dimensions.w
	if (dimensions.h > 0) img.height = dimensions.h

	const anchor = document.createElement("a")
	anchor.href = img.src
	anchor.innerHTML = `Click to download this photograph`
	anchor.id = id
	anchor.download = `snapshot-${unique}.png`
	anchor.appendChild(img)

	//document.getElementById("photographs").appendChild(anchor)
	return anchor
}


export const appendPhotographElement = (canvas) => {
	const photo = createPhotographElement( canvas )
	document.getElementById("taken-photographs").appendChild( photo )
	// Scroll the photograph frame into view
	requestAnimationFrame( ()=>photo.isConnected && photo.scrollIntoView() )
}