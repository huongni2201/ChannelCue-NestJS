type Level = "debug" | "info" | "warn" | "error";

export function createExtLogger(scope: string) {
  const emit = (level: Level, msg: string, meta?: unknown) => {
    const prefix = `[ChannelCue:${scope}]`;
    const args: unknown[] = meta !== undefined ? [prefix, msg, meta] : [prefix, msg];
    if (level === "error") console.error(...args);
    else if (level === "warn") console.warn(...args);
    else if (level === "debug") console.debug(...args);
    else console.log(...args);
  };
  return {
    debug: (msg: string, meta?: unknown) => emit("debug", msg, meta),
    info: (msg: string, meta?: unknown) => emit("info", msg, meta),
    warn: (msg: string, meta?: unknown) => emit("warn", msg, meta),
    error: (msg: string, meta?: unknown) => emit("error", msg, meta),
  };
}
