type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const ORDER: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 };

function currentLevel(): LogLevel {
  const raw = String(process.env.LOG_LEVEL || (process.env.DEBUG === '1' ? 'debug' : 'info')).toLowerCase();
  return raw === 'debug' || raw === 'warn' || raw === 'error' ? raw : 'info';
}

export function errorMeta(err: unknown): Record<string, unknown> {
  if (err instanceof Error) {
    return { error: err.message, stack: err.stack?.split('\n').slice(0, 6).join('\n') };
  }
  return { error: String(err) };
}

export function createLogger(scope: string) {
  const emit = (level: LogLevel, msg: string, meta?: Record<string, unknown>) => {
    if (ORDER[level] < ORDER[currentLevel()]) return;
    const ts = new Date().toISOString();
    const extra = meta ? ` ${JSON.stringify(meta)}` : '';
    const line = `[${ts}] [${level.toUpperCase()}] [video-studio:${scope}] ${msg}${extra}`;
    if (level === 'error') console.error(line);
    else if (level === 'warn') console.warn(line);
    else if (level === 'debug') console.debug(line);
    else console.log(line);
  };
  return {
    debug: (msg: string, meta?: Record<string, unknown>) => emit('debug', msg, meta),
    info: (msg: string, meta?: Record<string, unknown>) => emit('info', msg, meta),
    warn: (msg: string, meta?: Record<string, unknown>) => emit('warn', msg, meta),
    error: (msg: string, meta?: Record<string, unknown>) => emit('error', msg, meta),
  };
}
