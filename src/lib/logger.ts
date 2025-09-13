export type LogEvent = {
	name: string;
	step?: string;
	message?: string;
	meta?: Record<string, unknown>;
	durationMs?: number;
	timestamp: string;
};

export function logEvent(event: Omit<LogEvent, "timestamp">) {
	const payload: LogEvent = { ...event, timestamp: new Date().toISOString() } as LogEvent;
	console.log("[app]", JSON.stringify(payload));
}

export function withTimer<T>(name: string, step: string, fn: () => Promise<T>): Promise<T> {
	const start = performance.now();
	return fn()
		.then((result) => {
			logEvent({ name, step, durationMs: performance.now() - start });
			return result;
		})
		.catch((err) => {
			logEvent({ name, step, message: err instanceof Error ? err.message : String(err), durationMs: performance.now() - start });
			throw err;
		});
}
