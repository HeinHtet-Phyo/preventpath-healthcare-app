import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import * as net from "node:net";
import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";

/**
 * End-to-end multipart upload against the real server process (started with
 * tsx, as in production). Running it out-of-process matters: vitest shims
 * `require` inside ES modules, which would hide module-loading bugs.
 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fixturesDir = path.join(root, "test", "fixtures");

let server: ChildProcess;
let baseUrl: string;

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => resolve(port));
    });
    s.on("error", reject);
  });
}

beforeAll(async () => {
  const port = await freePort();
  baseUrl = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ["--import", "tsx", "src/http/server.ts"], {
    cwd: root,
    env: { ...process.env, PORT: String(port), HOST: "127.0.0.1" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("server did not start in 15s")), 15_000);
    server.stdout!.on("data", (chunk: Buffer) => {
      if (chunk.toString().includes("listening")) {
        clearTimeout(timer);
        resolve();
      }
    });
    server.on("exit", (code) => reject(new Error(`server exited early (${code})`)));
  });
}, 20_000);

afterAll(() => {
  server?.kill();
});

async function upload(filename: string, type: string) {
  const form = new FormData();
  form.append("file", new Blob([fs.readFileSync(path.join(fixturesDir, filename))], { type }), filename);
  const res = await fetch(`${baseUrl}/api/upload/patient-input`, { method: "POST", body: form });
  return { status: res.status, body: (await res.json()) as any };
}

describe("POST /api/upload/patient-input", () => {
  it("accepts a TXT file of key=value lines", async () => {
    const { status, body } = await upload("patient-input.txt", "text/plain");
    expect(status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.data.age).toBe(52);
    expect(body.data.sexAtBirth).toBe("male");
    expect(body.data.bpCheckedLast6Months).toBe(false);
  });

  it("accepts a PDF file and extracts its text", async () => {
    const { status, body } = await upload("patient-input.pdf", "application/pdf");
    expect(status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.data.age).toBe(61);
    expect(body.data.livesInEngland).toBe(true);
  });

  it("rejects a corrupt PDF with pdf_parse_failed", async () => {
    const form = new FormData();
    form.append("file", new Blob(["not a pdf"], { type: "application/pdf" }), "bad.pdf");
    const res = await fetch(`${baseUrl}/api/upload/patient-input`, { method: "POST", body: form });
    expect(res.status).toBe(400);
    expect(((await res.json()) as any).error).toBe("pdf_parse_failed");
  });

  it("rejects a request with no file", async () => {
    const res = await fetch(`${baseUrl}/api/upload/patient-input`, { method: "POST", body: new FormData() });
    expect(res.status).toBe(400);
  });
});
