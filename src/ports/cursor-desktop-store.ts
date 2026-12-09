/** Driven port for the Cursor desktop app's local auth state. */
export interface CursorDesktopStore {
  /** Raw `cursorAuth/accessToken` value from Cursor's state database, or null when absent. */
  readAccessToken(): Promise<string | null>;
  /** Password of Cursor's "Chromium Safe Storage" keyring item, or null when absent or locked. */
  readKeyringPassword(): Promise<string | null>;
}
