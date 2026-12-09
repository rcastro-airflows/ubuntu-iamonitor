import Gio from 'gi://Gio';
import type { CommandRunner } from '../ports/command-runner.js';

Gio._promisify(Gio.Subprocess.prototype, 'communicate_utf8_async', 'communicate_utf8_finish');

export class GioCommandRunner implements CommandRunner {
  async run(argv: readonly string[]): Promise<string> {
    const process = Gio.Subprocess.new([...argv], Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE);
    const [stdout] = await process.communicate_utf8_async(null, null);
    if (!process.get_successful()) throw new Error(`Command failed: ${argv[0]}`);
    return stdout ?? '';
  }
}
