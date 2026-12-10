import { eyebrowPasses } from './eyebrow-styles.js'

const DEFAULT_OPTIONS = {
	color: 'rgba(0, 0, 0, 0.8)',
	lineWidth: 3
}

/**
 * Draw an eyebrow onto the Canvas
 * @param {*} keypoints 
 * @param {*} isLeft 
 * @param {*} options 
 */
export const drawEyebrows = (canvasContext, keypoints, isLeft=true, options=DEFAULT_OPTIONS) => {
	if (!canvasContext || !Array.isArray(keypoints) || keypoints.length < 2)
	{
		return false
	}

	const settings = { ...DEFAULT_OPTIONS, ...options }
	const style = settings.eyebrowStyle ?? 'classic'
	if (style === 'disabled') return false
	const normalized = keypoints.every(point =>
		Number.isFinite(point?.x) && Number.isFinite(point?.y) &&
		Math.abs(point.x) <= 1.5 && Math.abs(point.y) <= 1.5
	)
	const scaleX = normalized ? canvasContext.canvas.width : 1
	const scaleY = normalized ? canvasContext.canvas.height : 1
	const colour = isLeft ?
		(settings.leftEyebrow ?? settings.color) :
		(settings.rightEyebrow ?? settings.color)

	let centreX = 0
	let centreY = 0
	for (let i = 0; i < keypoints.length; i++) {
		centreX += keypoints[i].x * scaleX
		centreY += keypoints[i].y * scaleY
	}
	centreX /= keypoints.length
	centreY /= keypoints.length
	const start = keypoints[0]
	const end = keypoints[keypoints.length - 1]
	const span = Math.max(8, Math.hypot(end.x * scaleX - start.x * scaleX, end.y * scaleY - start.y * scaleY))
	const strength = Math.max(0, Math.min(1, Number(settings.eyebrowAmount) || 0))
	canvasContext.save()
	canvasContext.strokeStyle = colour
	canvasContext.lineCap = 'round'
	canvasContext.lineJoin = 'round'
	const alpha = canvasContext.globalAlpha ?? 1
	for (const pass of eyebrowPasses(style)) {
		canvasContext.beginPath()
		canvasContext.globalAlpha = alpha * pass.alpha
		canvasContext.lineWidth = (pass.width ?? settings.lineWidth) * (style === 'squish' ? 1 + strength * 0.4 : 1)
		const trace = (pointX, pointY, progress, first) => {
			const x = style === 'squish' ? centreX + (pointX - centreX) * (0.75 - strength * 0.2) : pointX
			const y = (style === 'squish' ? centreY + (pointY - centreY) * 0.3 : style === 'filter' ? centreY + (pointY - centreY) * 0.6 : pointY)
				+ pass.y * span / 50 + (style === 'bend' ? Math.sin(progress * Math.PI * 3) * span * (0.06 + strength * 0.06) : 0)
			if (first) canvasContext.moveTo(x, y)
			else canvasContext.lineTo(x, y)
		}
		trace(start.x * scaleX, start.y * scaleY, 0, true)
		for (let index = 1; index < keypoints.length; index++) {
			const previousX = keypoints[index - 1].x * scaleX
			const previousY = keypoints[index - 1].y * scaleY
			const nextX = keypoints[index].x * scaleX
			const nextY = keypoints[index].y * scaleY
			const steps = style === 'bend' ? 8 : 1
			for (let step = 1; step <= steps; step++) {
				const fraction = step / steps
				trace(previousX + (nextX - previousX) * fraction,
					previousY + (nextY - previousY) * fraction, (index - 1 + fraction) / (keypoints.length - 1), false)
			}
		}
		canvasContext.stroke()
	}
	canvasContext.restore()
	return true
}
