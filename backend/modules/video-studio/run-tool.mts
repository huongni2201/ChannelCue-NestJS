import { spawn } from 'node:child_process';
import { killTree } from '../../infrastructure/kill-tree.js';
import { killRender } from './service.mjs';

interface RunOptions { signal: AbortSignal; timeoutMs: number; cwd?: string; env?: NodeJS.ProcessEnv }

/** Chạy một chương trình (tham số đi thẳng, không qua shell), dừng cả tiến trình con khi bị dừng hoặc quá giờ; trả stdout. */
export function runTool(name: string, bin: string, args: string[], { signal, timeoutMs, cwd, env }: RunOptions): Promise<string> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new Error('Đã dừng'));
    // Test đưa vào một tệp .mjs giả thay cho chương trình thật.
    const [cmd, head] = /\.m?js$/.test(bin) ? [process.execPath, [bin]] : [bin, []];
    const child = spawn(cmd, [...head, ...args], { cwd, env, windowsHide: true, detached: process.platform !== 'win32' });
    let out = '';
    let err = '';
    let timedOut = false;
    child.stdout.setEncoding('utf8').on('data', (d) => { out += d; });
    child.stderr.setEncoding('utf8').on('data', (d) => { err = (err + d).slice(-4000); });
    const stop = () => (process.platform === 'win32' ? killTree(child) : killRender(child));
    const timer = setTimeout(() => { timedOut = true; stop(); }, timeoutMs);
    signal.addEventListener('abort', stop, { once: true });
    child.on('error', (e) => { err += `\nError: ${e.message}`; });
    child.on('close', (code) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
      if (code === 0 && !timedOut) return resolve(out);
      const line = err.split('\n').filter((l) => /^\w*(ERROR|Error):/.test(l)).pop()?.replace(/^ERROR:\s*/, '');
      reject(new Error(`${name}: ${timedOut ? 'quá thời gian chờ' : (line || err.trim().slice(-200) || `mã thoát ${code}`).slice(0, 300).trim()}`));
    });
  });
}
