// Thay cho content-review/claude-cli.js trong bản phát hành (xem stage.mjs).
import { gate, NotSentError } from "./connections.js";

const PROBLEM = "Bản cài này không kèm Claude";
export const claudeStatus = async () => gate(PROBLEM);
export const askClaude = async () => { throw new NotSentError(PROBLEM); };
