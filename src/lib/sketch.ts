import { boxBlur } from "./edges";

export type XDoGOptions = {
    radius?: number; // base blur radius in pixels
    k?: number; // scale multiplier for second blur
    tau?: number; // weight for second blur
    epsilon?: number; // threshold shift for tanh
    phi?: number; // sharpness of tanh
    threshold?: number; // binarization threshold after tanh mapping
};

// Extended DoG (XDoG) stylization that produces a sparse line drawing from grayscale
export function xdogBinary(
    gray: Float32Array,
    width: number,
    height: number,
    options?: XDoGOptions
): Uint8Array {
    const radius = options?.radius ?? 2;
    const k = options?.k ?? 2.0;
    const tau = options?.tau ?? 0.98;
    const epsilon = options?.epsilon ?? -0.1;
    const phi = options?.phi ?? 10.0;
    const th = options?.threshold ?? 0.5; // 0..1

    const blur1 = boxBlur(gray, width, height, radius, 3);
    const blur2 = boxBlur(gray, width, height, Math.max(1, Math.round(radius * k)), 3);
    const out = new Uint8Array(width * height);
    for (let i = 0; i < out.length; i++) {
        const m = blur1[i] - tau * blur2[i];
        const x = m >= epsilon ? 1 : (1 + Math.tanh(phi * (m - epsilon))) / 2; // 0..1
        out[i] = x < th ? 1 : 0; // edges as 1
    }
    return out;
}




