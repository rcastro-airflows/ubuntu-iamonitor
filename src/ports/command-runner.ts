/** Driven port for running a local command and reading its standard output. */
export interface CommandRunner {
  /** Resolves with stdout; rejects when the command cannot start or exits with an error. */
  run(argv: readonly string[]): Promise<string>;
}
