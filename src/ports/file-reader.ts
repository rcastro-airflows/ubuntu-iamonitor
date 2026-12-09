/** Driven port for reading local files, for example credential files written by other apps. */
export interface FileReader {
  /** Resolves with the file text, or null when the file does not exist. */
  readText(path: string): Promise<string | null>;
}
