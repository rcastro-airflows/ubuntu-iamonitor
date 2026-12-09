import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import type { FileReader } from '../ports/file-reader.js';

Gio._promisify(Gio.File.prototype, 'load_contents_async', 'load_contents_finish');

/** Reads files asynchronously. A leading "~/" expands to the home directory. */
export class GioFileReader implements FileReader {
  async readText(path: string): Promise<string | null> {
    const expanded = path.startsWith('~/') ? GLib.build_filenamev([GLib.get_home_dir(), path.slice(2)]) : path;
    const file = Gio.File.new_for_path(expanded);
    try {
      const [contents] = await file.load_contents_async(null);
      return new TextDecoder().decode(contents);
    } catch (error) {
      if (error instanceof GLib.Error && error.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND)) return null;
      throw error;
    }
  }
}
