import { createHmac } from 'node:crypto';
import type { ProviderDependencies } from '../../src/providers/registry.js';
import type { FileReader } from '../../src/ports/file-reader.js';
import type { HttpClient, HttpRequest, HttpResponse } from '../../src/ports/http-client.js';

export class FakeHttp implements HttpClient {
  readonly requests: HttpRequest[] = [];
  constructor(private readonly respond: (request: HttpRequest) => HttpResponse) {}
  async send(request: HttpRequest): Promise<HttpResponse> {
    this.requests.push(request);
    return this.respond(request);
  }
}

export class FakeFiles implements FileReader {
  readonly paths: string[] = [];
  constructor(private readonly files: Record<string, string>) {}
  async readText(path: string): Promise<string | null> {
    this.paths.push(path);
    return this.files[path] ?? null;
  }
}

/** Complete dependency set for provider tests; override what the test exercises. */
export function testDeps(overrides: Partial<ProviderDependencies>): ProviderDependencies {
  return {
    http: new FakeHttp(() => ({ status: 500, body: '' })),
    files: new FakeFiles({}),
    clock: () => new Date('2026-12-09T10:00:00Z'),
    secrets: { lookup: async () => null, store: async () => undefined, clear: async () => undefined },
    cursorDesktop: { readAccessToken: async () => null, readKeyringPassword: async () => null },
    hmacSha1: (key, data) => Uint8Array.from(createHmac('sha1', key).update(data).digest()),
    commands: { run: async () => '' },
    ...overrides,
  };
}
