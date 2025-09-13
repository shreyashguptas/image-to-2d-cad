declare module "@jscad/stl-serializer" {
	export function serialize(options: { binary?: boolean }, geometry: unknown): Uint8Array[];
}


