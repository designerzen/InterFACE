import music from 'url:../assets/fonts/noto-music/NotoMusic-Regular.ttf'
import emoji from 'url:../assets/fonts/noto-emoji/NotoEmoji-VariableFont_wght.ttf'
import label from 'url:../assets/fonts/oxanium/Oxanium[wght].ttf'
import palette from '../settings/palette.js'

const loadFont = async (name, url) => {
	const font = new FontFace(name, 'url("' + new URL(url, self.location.href).href + '")', {weight:'900'})
	self.fonts.add(await font.load())
}

let fonts
self.onmessage = async ({data}) => {
	const {id, kind, width, height, font, text, fill, stroke, lineWidth, mirrored, shadow, textWidth} = data
	try {
		fonts ??= Promise.all([loadFont('noto-music', music), loadFont('noto-emoji', emoji), loadFont('Oxanium', label)])
		await fonts
		const canvas = new OffscreenCanvas(width, height)
		const ctx = canvas.getContext('2d')
		ctx.font = font
		ctx.textBaseline = 'middle'
		ctx.textAlign = kind === 'label' ? 'left' : 'center'
		ctx.fillStyle = fill ?? palette.white
		ctx.strokeStyle = stroke ?? palette.dark
		ctx.lineWidth = lineWidth ?? 1
		if (shadow) Object.assign(ctx, shadow)
		ctx.translate(width / 2, height / 2)
		if (mirrored) ctx.scale(-1, 1)
		const x = textWidth ? -textWidth / 2 : 0
		ctx.strokeText(text, x, 0)
		ctx.fillText(text, x, 0)
		const bitmap = canvas.transferToImageBitmap()
		self.postMessage({id, bitmap}, [bitmap])
	} catch (error) {
		console.warn('Overlay worker unavailable', error)
		self.postMessage({id})
	}
}
