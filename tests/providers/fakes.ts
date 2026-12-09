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
