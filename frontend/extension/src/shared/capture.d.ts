interface CapturedRequest {
  at: string;
  kind: string;
  method: string;
  url: string;
  requestHeaders: Record<string, string>;
  requestBody: string | null;
  status: number;
  responseType: string;
  responseBody: string | null;
  durationMs: number;
}

interface XMLHttpRequest {
  __rev?: { method: string; url: string; headers: Record<string, string> };
  __rvMeta?: { method: string; url: string };
}
