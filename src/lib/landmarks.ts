import { FaceLandmarker, FilesetResolver } from "@mediapipe/tasks-vision";

export type Landmark2D = { x: number; y: number };

export type FaceFeatures = {
    eyes: Landmark2D[][]; // left/right eye rings
    eyebrows: Landmark2D[][];
    nose: Landmark2D[];
    mouth: Landmark2D[][]; // outer and inner lips
};

let landmarker: FaceLandmarker | null = null;

function withFilteredConsoleError<T>(fn: () => T): T {
    const original = console.error.bind(console) as (...args: unknown[]) => void;
    console.error = ((...args: unknown[]) => {
        const first = args[0];
        if (typeof first === "string" && first.includes("XNNPACK delegate for CPU")) {
            // Drop noisy TF Lite INFO logs that are incorrectly routed to console.error
            return;
        }
        original(...args);
    }) as typeof console.error;
    try {
        return fn();
    } finally {
        console.error = original as typeof console.error;
    }
}

async function getLandmarker(): Promise<FaceLandmarker> {
    if (landmarker) return landmarker;
    const filesetResolver = await FilesetResolver.forVisionTasks(
        // CDN with WASM files
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/wasm"
    );
    landmarker = await withFilteredConsoleError(async () =>
        FaceLandmarker.createFromOptions(filesetResolver, {
            baseOptions: {
                // Official hosted model path (stable)
                modelAssetPath:
                    "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/latest/face_landmarker.task",
            },
            numFaces: 1,
            runningMode: "IMAGE",
            outputFaceBlendshapes: false,
        })
    );
    return landmarker;
}

export async function detectFaceFeatures(imageBitmap: ImageBitmap): Promise<FaceFeatures | null> {
    try {
        const lm = await getLandmarker();
        const result = await withFilteredConsoleError(() => lm.detect(imageBitmap));
        if (!result.faceLandmarks.length) return null;
        const pts = result.faceLandmarks[0];
        // MediaPipe face mesh indexes
        const leftEyeIdx = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246];
        const rightEyeIdx = [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466];
        const leftBrowIdx = [70,63,105,66,107,55,65,52,53,46];
        const rightBrowIdx = [336,296,334,293,300,383,276,283,282,295];
        const noseIdx = [1, 2, 98, 327]; // bridge approx
        const mouthOuterIdx = [61,146,91,181,84,17,314,405,321,375,291,409,270,269,267,0,37,39,40,185];
        const mouthInnerIdx = [78,95,88,178,87,14,317,402,318,324,308,415,310,311,312,13,82,81,80,191];

        const mapPts = (ids: number[]) => ids.map((i) => ({ x: pts[i].x, y: pts[i].y }));
        return {
            eyes: [mapPts(leftEyeIdx), mapPts(rightEyeIdx)],
            eyebrows: [mapPts(leftBrowIdx), mapPts(rightBrowIdx)],
            nose: mapPts(noseIdx),
            mouth: [mapPts(mouthOuterIdx), mapPts(mouthInnerIdx)],
        };
    } catch (err) {
        // Fail-soft if model or wasm cannot be fetched; caller can proceed without landmarks
        console.warn("[landmarks] detection failed", err);
        return null;
    }
}


