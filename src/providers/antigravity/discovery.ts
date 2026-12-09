import type { CommandRunner } from '../../ports/command-runner.js';
import type { FileReader } from '../../ports/file-reader.js';

export interface LanguageServer {
  readonly pid: number;
  readonly csrfToken: string;
  readonly ports: readonly number[];
}

const LISTEN_LINE = /127\.0\.0\.1:(\d+)\s.*users:\(\("language_server[^"]*",pid=(\d+),/;

/**
 * Finds Antigravity language servers: listening sockets from `ss`, then each process's
 * command line for `--app_data_dir antigravity` and `--csrf_token`.
 */
export async function findLanguageServers(commands: CommandRunner, files: FileReader): Promise<LanguageServer[]> {
  const portsByPid = new Map<number, number[]>();
  for (const line of (await commands.run(['/usr/bin/ss', '-ltnpH'])).split('\n')) {
    const match = LISTEN_LINE.exec(line);
    if (!match) continue;
    const pid = Number(match[2]);
    portsByPid.set(pid, [...(portsByPid.get(pid) ?? []), Number(match[1])]);
  }

  const servers: LanguageServer[] = [];
  for (const [pid, ports] of portsByPid) {
    const cmdline = await files.readText(`/proc/${pid}/cmdline`);
    if (cmdline === null) continue;
    const args = cmdline.split('\0');
    const flag = (name: string) => {
      const index = args.indexOf(name);
      return index >= 0 ? args[index + 1] : undefined;
    };
    const csrfToken = flag('--csrf_token');
    if (flag('--app_data_dir')?.startsWith('antigravity') && csrfToken) {
      servers.push({ pid, csrfToken, ports: [...ports].sort((a, b) => a - b) });
    }
  }
  return servers;
}
