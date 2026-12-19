/**
 * A table of GNM's 68 OpenXR blendshapes beside MediaPipe's nearest one.
 * OpenXR's _l and _r and MediaPipe's Left and Right both name the person's
 * own side. Several OpenXR shapes split what MediaPipe scores once, such as
 * the four lip quarters of mouthFunnel; those rows share a MediaPipe score.
 */

const GROUPS = [
	['Brows', /brow/],
	['Eyes', /^(eyes_|upper_lid|lid_)/],
	['Cheeks and nose', /^(cheek|dimpler|nose)/],
	['Jaw and chin', /^(jaw|chin)/],
	['Lips and mouth', /^(lip|lower_lip|upper_lip|mouth)/],
	['Tongue', /^tongue/]
]

const SIDES = { l: 'Left', r: 'Right' }

// MediaPipe scores worked out on this page, shown under the GNM shape they stand in for
const DERIVED = [
	{ after: 'tongue_out', label: 'tongue out (network on MediaPipe mouth)', mediapipe: 'tongueOutModel' }
]

// OpenXR stem → MediaPipe name, with {side} for the person's left or right
const MEDIAPIPE = {
	brow_lowerer: 'browDown{side}',
	inner_brow_raiser: 'browInnerUp',
	outer_brow_raiser: 'browOuterUp{side}',
	cheek_puff: 'cheekPuff',
	cheek_raiser: 'cheekSquint{side}',
	dimpler: 'mouthDimple{side}',
	nose_wrinkler: 'noseSneer{side}',
	eyes_closed: 'eyeBlink{side}',
	eyes_look_down: 'eyeLookDown{side}',
	eyes_look_up: 'eyeLookUp{side}',
	// looking to the person's left is inward for the right eye and outward for the left
	eyes_look_left: { l: 'eyeLookOutLeft', r: 'eyeLookInRight' },
	eyes_look_right: { l: 'eyeLookInLeft', r: 'eyeLookOutRight' },
	lid_tightener: 'eyeSquint{side}',
	upper_lid_raiser: 'eyeWide{side}',
	jaw_drop: 'jawOpen',
	jaw_sideways_left: 'jawLeft',
	jaw_sideways_right: 'jawRight',
	jaw_thrust: 'jawForward',
	chin_raiser_b: 'mouthShrugLower',
	chin_raiser_t: 'mouthShrugUpper',
	lip_corner_puller: 'mouthSmile{side}',
	lip_corner_depressor: 'mouthFrown{side}',
	lip_funneler: 'mouthFunnel',
	lip_pucker: 'mouthPucker',
	lip_pressor: 'mouthPress{side}',
	lip_stretcher: 'mouthStretch{side}',
	lip_suck_lb: 'mouthRollLower',
	lip_suck_rb: 'mouthRollLower',
	lip_suck_lt: 'mouthRollUpper',
	lip_suck_rt: 'mouthRollUpper',
	lower_lip_depressor: 'mouthLowerDown{side}',
	upper_lip_raiser: 'mouthUpperUp{side}',
	lips_toward: 'mouthClose',
	mouth_left: 'mouthLeft',
	mouth_right: 'mouthRight'
	// MediaPipe's 52 blendshapes have no tongueOut: see DERIVED for the page's own
}

/**
 * MediaPipe's closest blendshape to one OpenXR blendshape, if it has one
 * @param {String} name OpenXR name such as lip_corner_puller_l
 */
export const mediaPipeNameFor = name => {
	if (typeof MEDIAPIPE[name] === 'string') return MEDIAPIPE[name]
	const [, stem, side] = name.match(/^(.+)_([lr])[bt]?$/) ?? []
	const match = MEDIAPIPE[stem]
	if (!match) return null
	if (typeof match === 'object') return match[side]
	return match.replace('{side}', SIDES[side])
}

const readable = name => name.replace(/_([lr])$/, (_, side) => ` (${SIDES[side].toLowerCase()})`)
	.replace(/_([lr])([bt])$/, (_, side, edge) => ` (${SIDES[side].toLowerCase()} ${edge === 'b' ? 'lower' : 'upper'})`)
	.replace(/_([bt])$/, (_, edge) => ` (${edge === 'b' ? 'lower' : 'upper'})`)
	.replaceAll('_', ' ')

const createMeter = label => Object.assign(document.createElement('meter'), { min: 0, max: 1, value: 0, title: label })

/**
 * @param {HTMLElement} container
 * @param {String[]} names GNM's expression names, in the order its weights arrive
 */
export const createBlendshapePanel = (container, names) => {
	const rows = names.map((name, index) => ({ name, index, group: GROUPS.findIndex(([, test]) => test.test(name)), mediapipe: mediaPipeNameFor(name) }))
	const cells = []
	const extras = []
	const tables = GROUPS.map(([title], group) => {
		const table = document.createElement('table')
		table.className = 'gnm-blendshapes'
		table.createCaption().textContent = title
		table.createTHead().innerHTML = '<tr><th scope="col">Blendshape</th><th scope="col">GNM</th><th scope="col">MediaPipe</th></tr>'
		const body = table.createTBody()
		for (const row of rows.filter(entry => entry.group === group)) {
			const tr = body.insertRow()
			const label = tr.appendChild(document.createElement('th'))
			label.scope = 'row'
			label.textContent = readable(row.name)
			const gnm = createMeter(`GNM ${row.name}`)
			const gnmValue = document.createElement('span')
			tr.insertCell().append(gnm, gnmValue)
			const mediapipeCell = tr.insertCell()
			let mediapipe = null, mediapipeValue = null
			if (row.mediapipe) {
				mediapipe = createMeter(`MediaPipe ${row.mediapipe}`)
				mediapipeValue = document.createElement('span')
				mediapipeCell.append(mediapipe, mediapipeValue)
			} else {
				mediapipeCell.textContent = 'none'
			}
			cells[row.index] = { gnm, gnmValue, mediapipe, mediapipeValue, mediapipeName: row.mediapipe }
			for (const derived of DERIVED.filter(entry => entry.after === row.name)) {
				const extra = body.insertRow()
				const extraLabel = extra.appendChild(document.createElement('th'))
				extraLabel.scope = 'row'
				extraLabel.textContent = derived.label
				extra.insertCell().textContent = 'as above'
				const meter = createMeter(`MediaPipe ${derived.mediapipe}`)
				const value = document.createElement('span')
				extra.insertCell().append(meter, value)
				extras.push({ mediapipe: meter, mediapipeValue: value, mediapipeName: derived.mediapipe })
			}
		}
		return table
	})
	container.replaceChildren(...tables)

	return {
		/**
		 * @param {ArrayLike<Number>} [weights] GNM weights by expression index
		 * @param {Map<String, Number>} [mediapipeScores]
		 */
		update(weights, mediapipeScores) {
			cells.forEach((cell, index) => {
				const value = weights?.[index]
				cell.gnm.value = value ?? 0
				cell.gnmValue.textContent = Number.isFinite(value) ? value.toFixed(2) : '–'
			})
			for (const cell of [...cells, ...extras]) {
				if (!cell?.mediapipe) continue
				const score = mediapipeScores?.get(cell.mediapipeName)
				cell.mediapipe.value = score ?? 0
				cell.mediapipeValue.textContent = Number.isFinite(score) ? score.toFixed(2) : '–'
			}
		}
	}
}
