/** Random hex id of `bytes` bytes. No imports on purpose: used by the pure storyboard rules, which tests load without a bundler. */
export function randomHex(bytes = 16): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}
