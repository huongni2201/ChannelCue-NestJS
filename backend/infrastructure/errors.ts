/** Metadata added by the HTTP clients and browser workers. */
export type TaskError = Error & {
  code?: string;
  status?: number;
  fatal?: boolean;
  limit?: boolean;
  shot?: string;
};

export function asError(cause: unknown): TaskError {
  if (cause instanceof Error) return cause;
  if (cause && typeof cause === "object" && "message" in cause) {
    const error: TaskError = new Error(String(cause.message), { cause });
    if ("code" in cause && typeof cause.code === "string") error.code = cause.code;
    if ("status" in cause && typeof cause.status === "number") error.status = cause.status;
    if ("fatal" in cause && typeof cause.fatal === "boolean") error.fatal = cause.fatal;
    if ("limit" in cause && typeof cause.limit === "boolean") error.limit = cause.limit;
    if ("shot" in cause && typeof cause.shot === "string") error.shot = cause.shot;
    return error;
  }
  return new Error(String(cause), { cause });
}
