import axios from "axios";
import { createHttp, type Method } from "../shared/lib/http";

const social = createHttp({ errorField: "error" });

/** JSON call to the Social API. Throws Error(message) with the server's `error` field, or "HTTP <status>". */
export const api = <T = any>(method: Method, path: string, body?: unknown): Promise<T> => social.json<T>(method, path, body);

/** Same-origin binary download (media attachments). */
export const apiBlob = async (url: string): Promise<Blob> => (await axios.get<Blob>(url, { responseType: "blob" })).data;
