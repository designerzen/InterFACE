/** Colour conversions shared by the GPU displays */

const clampUnit = value => Math.max(0, Math.min(1, value))

/**
 * @param {Number} h - degrees, any range
 * @param {Number} s - 0-100
 * @param {Number} l - 0-100
 * @param {Number} a - 0-1
 * @param {Array} target - reuse an array to avoid allocating every frame
 * @returns {Array} [r, g, b, a] each 0-1
 */
export const hslToRgba = (h, s, l, a = 1, target = [0, 0, 0, 0]) => {
	h = h % 360
	if (h < 0) h += 360
	s = s / 100
	l = l / 100

	const c = (1 - Math.abs(2 * l - 1)) * s
	const hp = h / 60
	const x = c * (1 - Math.abs((hp % 2) - 1))

	let r = 0, g = 0, b = 0
	if (hp < 1) { r = c; g = x }
	else if (hp < 2) { r = x; g = c }
	else if (hp < 3) { g = c; b = x }
	else if (hp < 4) { g = x; b = c }
	else if (hp < 5) { r = x; b = c }
	else if (hp < 6) { r = c; b = x }

	const m = l - c / 2
	target[0] = clampUnit(r + m)
	target[1] = clampUnit(g + m)
	target[2] = clampUnit(b + m)
	target[3] = clampUnit(a)
	return target
}

const toHexByte = value => Math.round(value * 255).toString(16).padStart(2, '0')

/** @returns {String} #rrggbbaa */
export const hslToHex = (h, s, l, a = 1) => {
	const rgba = hslToRgba(h, s, l, a)
	return '#' + toHexByte(rgba[0]) + toHexByte(rgba[1]) + toHexByte(rgba[2]) + toHexByte(rgba[3])
}

/** @returns {Array} [r, g, b, a] each 0-255 */
export const hexToRgba = hex => {
	hex = hex.replace('#', '')
	return [
		parseInt(hex.substring(0, 2), 16),
		parseInt(hex.substring(2, 4), 16),
		parseInt(hex.substring(4, 6), 16),
		hex.length > 6 ? parseInt(hex.substring(6, 8), 16) : 255
	]
}
