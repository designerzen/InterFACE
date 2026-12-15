const DEFAULT_INACTIVE_LENGTH = 10
const DEFAULT_ACTIVE_LENGTH = 22
const DEFAULT_HEIGHT = 54
const DEFAULT_ARC_DEPTH = 8

export const createOctaveLineData = (
	x,
	y,
	octave,
	octaveLow,
	octaveHigh,
	options={}
) => {
	const low = Math.min(Number(octaveLow), Number(octaveHigh))
	const high = Math.max(Number(octaveLow), Number(octaveHigh))
	if (!Number.isFinite(low) || !Number.isFinite(high)) return []

	const activeOctave = Math.min(high, Math.max(low, Number(octave)))
	const inactiveLength = options.inactiveLength ?? DEFAULT_INACTIVE_LENGTH
	const activeLength = options.activeLength ?? DEFAULT_ACTIVE_LENGTH
	const height = Math.max(0, (options.height ?? DEFAULT_HEIGHT) - 4)
	const arcDepth = options.arcDepth ?? DEFAULT_ARC_DEPTH
	const count = Math.floor(high - low) + 1
	const gap = count > 1 ? height / (count - 1) : 0
	const top = y - ((count - 1) * gap) * 0.5

	return Array.from({length:count}, (_, index) => {
		const value = high - index
		const active = value === activeOctave
		const arcProgress = count > 1 ? index / (count - 1) : 0.5
		return {
			value,
			active,
			x:x + Math.sin(arcProgress * Math.PI) * arcDepth,
			y:top + index * gap,
			length:active ? activeLength : inactiveLength
		}
	})
}

export const drawOctaveLines = (context, lines) => {
	context.save()
	context.lineCap = 'round'
	for (const line of lines) {
		context.beginPath()
		context.moveTo(line.x, line.y)
		context.lineTo(line.x + line.length, line.y)
		context.strokeStyle = '#fff'
		context.globalAlpha = line.active ? 1 : 0.72
		context.lineWidth = line.active ? 3 : 2
		context.stroke()
	}
	context.restore()
}

const DEFAULT_STRUM_INACTIVE_LENGTH = 12
const DEFAULT_STRUM_ACTIVE_LENGTH = 24
const DEFAULT_STRUM_MIN_HEIGHT = 48

const isReducedMotionActive = () => Boolean(
	globalThis.document?.documentElement?.classList?.contains('a11y-reduce-motion') ||
	globalThis.document?.documentElement?.classList?.contains('a11y-photoSensitive') ||
	globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
)

/**
 * Lay out the curved right-hand lines as guitar-like strum strings (highest pitch at top,
 * lowest pitch at bottom) together with a pick cursor showing vertical head position.
 */
export const createStrumLineData = (x, y, sideRail = {}, options = {}) => {
	const strings = Array.isArray(sideRail?.strings) ? sideRail.strings : []
	const count = strings.length
	if (!count) return { lines: [], cursor: null }

	const inactiveLength = options.inactiveLength ?? DEFAULT_STRUM_INACTIVE_LENGTH
	const activeLength = options.activeLength ?? DEFAULT_STRUM_ACTIVE_LENGTH
	const height = Math.max(DEFAULT_STRUM_MIN_HEIGHT, (options.height ?? DEFAULT_HEIGHT) - 4)
	const arcDepth = options.arcDepth ?? DEFAULT_ARC_DEPTH
	const gap = count > 1 ? height / (count - 1) : 0
	const top = y - ((count - 1) * gap) * 0.5
	const cursorRatio = Math.min(1, Math.max(0, Number(sideRail?.cursor ?? 0.5)))

	const lines = Array.from({ length: count }, (_, rowIndex) => {
		// Highest string at the top (rowIndex 0), lowest string at the bottom.
		const string = strings[count - 1 - rowIndex]
		const energy = Math.min(1, Math.max(0, Number(string?.energy) || 0))
		const active = Boolean(string?.active)
		const ringing = Boolean(string?.ringing)
		const arcProgress = count > 1 ? rowIndex / (count - 1) : 0.5
		const length = active || energy > 0 ?
			inactiveLength + (activeLength - inactiveLength) * Math.max(active ? 0.75 : 0, energy) :
			inactiveLength

		return {
			index: string?.index ?? (count - 1 - rowIndex),
			noteNumber: string?.noteNumber,
			noteName: string?.noteName,
			active,
			ringing,
			energy,
			x: x + Math.sin(arcProgress * Math.PI) * arcDepth,
			y: top + rowIndex * gap,
			length
		}
	})

	// cursorRatio 1 = top string, 0 = bottom string
	const cursorProgress = 1 - cursorRatio
	const cursor = {
		x: x + Math.sin(cursorProgress * Math.PI) * arcDepth - 6,
		y: top + cursorProgress * height,
		direction: Number(sideRail?.direction) || 0
	}

	return { lines, cursor }
}

export const drawStrumLines = (context, strumData, accentColour = '#fff', reducedMotion = isReducedMotionActive()) => {
	const lines = strumData?.lines ?? []
	if (!lines.length) return

	context.save()
	context.lineCap = 'round'
	for (const line of lines) {
		const pluckBow = !reducedMotion && line.energy > 0 ?
			Math.sin(line.energy * Math.PI * 3) * line.energy * 2.4 :
			0
		context.beginPath()
		context.moveTo(line.x, line.y)
		if (pluckBow !== 0) {
			context.quadraticCurveTo(line.x + line.length * 0.5, line.y + pluckBow, line.x + line.length, line.y)
		} else {
			context.lineTo(line.x + line.length, line.y)
		}
		context.strokeStyle = line.energy > 0.08 ? accentColour : '#fff'
		context.globalAlpha = line.active || line.energy > 0 ? 1 : (line.ringing ? 0.85 : 0.62)
		context.lineWidth = line.energy > 0.15 ? 3.2 : (line.active ? 2.6 : 1.75)
		context.stroke()
	}

	const cursor = strumData?.cursor
	if (cursor) {
		context.beginPath()
		context.fillStyle = accentColour
		context.globalAlpha = 0.95
		context.moveTo(cursor.x + 4, cursor.y)
		context.lineTo(cursor.x - 2, cursor.y - 3)
		context.lineTo(cursor.x - 2, cursor.y + 3)
		context.closePath()
		context.fill()
	}
	context.restore()
}
