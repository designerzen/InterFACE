// Use pixels for ratios and angles. Normalised x and y have different scales.
const clamp = x => Math.max(0, Math.min(1, x))
const distance = (a,b) => Math.hypot(a.x-b.x, a.y-b.y)
const bend = (a,b,c) => {
	const u = distance(a,b), v = distance(b,c)
	if (Math.min(u,v) < 1) return undefined
	return Math.acos(Math.max(-1, Math.min(1, ((b.x-a.x)*(c.x-b.x)+(b.y-a.y)*(c.y-b.y))/(u*v)))) / Math.PI
}
export const signals = {
	hands: {
		pinch:'Thumb and index pinch', middlePinch:'Thumb and middle pinch', ringPinch:'Thumb and ring pinch',
		littlePinch:'Thumb and little pinch', thumb:'Thumb curl', index:'Index curl', middle:'Middle curl',
		ring:'Ring curl', little:'Little finger curl', spread:'Finger spread', turn:'Wrist tilt',
		height:'Palm height', horizontal:'Palm position', finger:'Index fingertip height', extension:'Index extension'
	},
	body: {
		leftElbow:'Left elbow bend', rightElbow:'Right elbow bend', leftLift:'Left wrist lift',
		rightLift:'Right wrist lift', shoulders:'Shoulder tilt', shrug:'Shoulder elevation', lean:'Torso lean',
		reach:'Arm spread', leftKnee:'Left knee bend', rightKnee:'Right knee bend'
	}
}

export function measureMovement(kind, landmarks, width, height, crop = {x:0,y:0,size:1}) {
	const hand = kind === 'hands'
	if (landmarks?.length !== (hand ? 21 : 33)) return null
	const p = landmarks.map(({x,y,visibility}) => ({
		x:(1-crop.x-x*crop.size)*width, y:(crop.y+y*crop.size)*height, visibility
	}))
	const visible = (...ids) => ids.every(i => Number.isFinite(p[i].x+p[i].y) && (p[i].visibility ?? 1) >= .55)
	if (hand) {
		const palm = distance(p[0],p[9])
		// HandLandmarker may encode unset visibility as zero. Visibility is
		// meaningful for PoseLandmarker only.
		if (p.some(point=>!Number.isFinite(point.x+point.y)) || palm < 8) return null
		const values = {
			height:1-p[9].y/height, horizontal:p[9].x/width, finger:1-p[8].y/height,
			turn:.5 + Math.atan2(p[9].x-p[0].x, p[0].y-p[9].y)/(2*Math.PI),
			spread:distance(p[8],p[20])/(2*palm), extension:distance(p[5],p[8])/palm
		}
		for (const [i,name] of ['thumb','index','middle','ring','little'].entries()) {
			const tip = 4+i*4
			values[name] = bend(p[tip-3],p[tip-2],p[tip])
			if (i) values[i===1?'pinch':name+'Pinch'] = 1-distance(p[4],p[tip])/palm
		}
		return {x:p[0].x/width, y:p[0].y/height, values}
	}
	if (!visible(11,12)) return null
	const span = distance(p[11],p[12])
	if (span < 12) return null
	const x = (p[11].x+p[12].x)/2, y = (p[11].y+p[12].y)/2
	const values = { shoulders:.5+(p[12].y-p[11].y)/span }
	for (const [i,side] of ['left','right'].entries()) {
		if (visible(13+i,15+i)) values[side+'Elbow'] = bend(p[11+i],p[13+i],p[15+i])
		if (visible(15+i)) values[side+'Lift'] = .5+(p[11+i].y-p[15+i].y)/(2*span)
		if (visible(23+i,25+i,27+i)) values[side+'Knee'] = bend(p[23+i],p[25+i],p[27+i])
	}
	if (visible(15,16)) values.reach = distance(p[15],p[16])/(4*span)
	if (visible(23,24)) values.lean = .5+(x-(p[23].x+p[24].x)/2)/span
	if (visible(0)) values.shrug = 1-(y-p[0].y)/span
	return {x:x/width,y:y/height,values}
}

// Without a face, use fixed lanes in the mirrored image. A wrist attached to a
// tracked body is a better anchor for a reaching hand than the head is.
export function assignMovements(samples, players, anchors, kind) {
	const assigned = new Map()
	const pairs = []
	for (const sample of samples) {
		for (let i=0;i<players;i++) {
			const anchor = anchors[i]
			const wrists = kind==='hands' ? anchor?.wrists : null
			const cost = wrists?.length ? Math.min(...wrists.map(w=>Math.hypot(sample.x-w.x,sample.y-w.y)))
				: Math.abs(sample.x-(anchor?.x ?? (i+.5)/players))
			pairs.push({sample,i,cost})
		}
	}
	const used = new Set()
	for (const {sample,i} of pairs.sort((a,b)=>a.cost-b.cost)) {
		if (used.has(sample)) continue
		const group = assigned.get(i) ?? []
		if (group.some(other=>other.side===sample.side)) continue
		group.push(sample)
		assigned.set(i,group)
		used.add(sample)
	}
	return assigned
}

const median = a => a.sort((x,y)=>x-y)[Math.floor(a.length/2)]
// Pick the largest repeatable change relative to the player's resting jitter.
// Preserve the sign so a tiny movement in either direction can open a gate.
export function learnMovement(rest, active, key) {
	let best = null
	for (const signal of key ? [key] : Object.keys(rest[0] ?? {})) {
		const samples = frames=>frames.map(frame=>frame[signal]).filter(Number.isFinite)
		const a = samples(rest), b = samples(active)
		if (Math.min(a.length,b.length)<5) continue
		const from = median(a), to = median(b)
		const noise = Math.max(.003,median(a.map(v=>Math.abs(v-from))),median(b.map(v=>Math.abs(v-to))))
		const score = Math.abs(to-from)/noise
		if (score >= 4 && (!best || score>best.score)) best = {signal,from,to,score}
	}
	return best
}

export function mapRange(value,route) {
	const position = clamp((value-route.from)/(route.to-route.from))
	const range = clamp((position-route.dead)/(1-route.dead))
	return range ** route.curve
}
