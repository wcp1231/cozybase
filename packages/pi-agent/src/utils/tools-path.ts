import { spawnSync } from 'child_process';

/**
 * Find a tool (rg or fd) on the system PATH.
 * Returns the path if found, null otherwise.
 */
export function findToolOnPath(toolName: 'rg' | 'fd'): string | null {
  const whichCmd = process.platform === 'win32' ? 'where' : 'which';
  const binaryName = process.platform === 'win32' ? `${toolName}.exe` : toolName;

  try {
    const result = spawnSync(whichCmd, [binaryName], {
      encoding: 'utf-8',
      timeout: 5000,
    });
    if (result.status === 0 && result.stdout) {
      const firstMatch = result.stdout.trim().split(/\r?\n/)[0];
      if (firstMatch) {
        return firstMatch;
      }
    }
  } catch {
    // Ignore
  }
  return null;
}
