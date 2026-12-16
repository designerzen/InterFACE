import { TAU } from '../maths/maths.js'

export const FACE_BRUSH = 'disco'
export const LIGHT_MY_FIRE = 'fire'
export const LET_IT_SNOW = 'snow'

// MTV effects that smear the canvas onto itself instead of using Butterchurn.
// Face Brush Painting keeps the 'disco' id so saved choices still work.
export const CANVAS_MTV_MODES = Object.freeze([
	{ id:FACE_BRUSH, label:'Face Brush Painting', description:'Your eyes steer a scrolling canvas, so your face paints trails across it' },
	{ id:LIGHT_MY_FIRE, label:'Light My Fire', description:'The picture rises like flames, swaying harder as the music gets louder' },
	{ id:LET_IT_SNOW, label:'Let It Snow', description:'Gravity pulls the picture down like falling snow, drifting and dropping faster as the music gets louder' },
// thumbnails are made by actions/render-mtv-thumbnails.mjs
].map(mode => Object.freeze({ ...mode, thumbnail:`./assets/images/mtv/${mode.id}.webp` })))

export const isCanvasMTVMode = id => CANVAS_MTV_MODES.some(mode => mode.id === id)

/**
 * How far to shift the previous frame for this frame of a canvas MTV effect.
 * @param {string} effect - FACE_BRUSH or LIGHT_MY_FIRE
 * @param {Object} state
 * @param {number} state.frame - frame counter
 * @param {{x:number, y:number}} [state.pan] - eye direction and head pitch, for Face Brush Painting
 * @param {number} [state.level] - loudness of the music from 0 to 1, for Light My Fire
 * @returns {{offsetX:number, offsetY:number}}
 */
export const getCanvasMTVOffset = (effect, { frame, pan = { x:0, y:0 }, level = 0 }) => {
	if (effect === LIGHT_MY_FIRE) {
		// Only the music moves it: always rising, faster as the track gets
		// louder, and swaying sideways only while there is sound. Eyes play no part.
		return {
			offsetX:Math.sin(frame * 0.15) * level * 6,
			offsetY:-(2 + level * 4)
		}
	}
	if (effect === LET_IT_SNOW) {
		// Gravity: always falling, dropping faster as the track gets louder,
		// with a slow lazy drift that the music nudges. Eyes play no part.
		return {
			offsetX:Math.sin(frame * 0.05) * (0.6 + level * 2.5),
			offsetY:2 + level * 4
		}
	}
	const t = (frame * 0.01) % TAU
	return {
		offsetX:-7 * pan.x + Math.sin(t),
		offsetY:-4 * pan.y + Math.cos(t)
	}
}
