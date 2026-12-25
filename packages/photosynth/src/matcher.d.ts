import type { Performer as Person } from './performer.js';

export interface PredictionMatchContext {
    now?: number;
    frameSize?: { width: number; height: number } | null;
    sampleAppearance?: ((prediction: Object, now: number) => Int8Array | null) | null;
    sampleEmbedding?: ((prediction: Object, now: number) => Float32Array | Int8Array | null) | null;
    profileStore?: { identify: Function } | null;
}

export declare class PredictionMatcher {
    constructor(options?: Record<string, any>);
    reset(): void;
    swapSlots(slotIndexA: number, slotIndexB: number): void;
    bindProfileToSlot(slotIndex: number, profile: any): void;
    unbindProfileFromSlot(slotIndex: number): void;
    clearProfileBindings(profileId: string): void;
    getSlotState(slotIndex: number): any;
    normaliseBoundingBox(box: any): {
        left: number;
        right: number;
        top: number;
        bottom: number;
        width: number;
        height: number;
        area: number;
        centerX: number;
        centerY: number;
    } | null;
    getBoundingBoxOverlap(boxA: any, boxB: any): number;
    getBoundingBoxMatchScore(predictionBox: any, personBox: any, person: any): {
        distance: number;
        overlap: number;
        score: number;
    } | null;
    getClosestTrackedPersonIndex(predictionBox: any, normalisedPeople: any, activePeople: any, assignedPersonIndexes: any): number;
    /**
     * Match this frame's model predictions to stable Person slots.
     * Model output order can change, so score every possible pair before assigning.
     * @param {Array<Object>} predictions
     * @param {Array<Person>} activePeople
     * @param {PredictionMatchContext} [context]
     * @returns {Array<{prediction:Object, predictionIndex:Number, person:Person, personIndex:Number}>}
     */
    matchPredictionsToPeople(predictions?: Array<Object>, activePeople?: Array<Person>, context?: PredictionMatchContext): Array<{
        prediction: Object;
        predictionIndex: number;
        person: Person;
        personIndex: number;
        profileId?: string | null;
        profileName?: string;
    }>;
}
