import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';
import type { HttpClient, HttpRequest, HttpResponse } from '../ports/http-client.js';

Gio._promisify(Soup.Session.prototype, 'send_and_read_async', 'send_and_read_finish');

const USER_AGENT = 'ai-quota-monitor-gnome/0.1';

/** HttpClient backed by an asynchronous Soup 3 session. Never blocks the shell main loop. */
export class SoupHttpClient implements HttpClient {
  private session: Soup.Session | null;
  private readonly cancellable = new Gio.Cancellable();

  constructor(timeoutSeconds: number) {
    this.session = new Soup.Session({ timeout: timeoutSeconds, user_agent: USER_AGENT });
  }

  async send(request: HttpRequest): Promise<HttpResponse> {
    const session = this.session;
    if (session === null) throw new Error('HTTP client disposed');

    const message = Soup.Message.new(request.method, request.url);
    if (message === null) throw new Error(`Invalid URL: ${request.url}`);
    // Never follow redirects: libsoup would forward explicit Cookie and CSRF headers to the new location.
    message.set_flags(Soup.MessageFlags.NO_REDIRECT);
    for (const [name, value] of Object.entries(request.headers ?? {})) {
      message.request_headers.replace(name, value);
    }
    if (request.body !== undefined) {
      const contentType = request.headers?.['Content-Type'] ?? 'application/json';
      message.set_request_body_from_bytes(contentType, new GLib.Bytes(new TextEncoder().encode(request.body)));
    }

    const bytes = await session.send_and_read_async(message, GLib.PRIORITY_DEFAULT, this.cancellable);
    const data = bytes.get_data();
    const body = data === null ? '' : new TextDecoder().decode(data);
    return { status: message.get_status(), body };
  }

  dispose(): void {
    this.cancellable.cancel();
    this.session?.abort();
    this.session = null;
  }
}
