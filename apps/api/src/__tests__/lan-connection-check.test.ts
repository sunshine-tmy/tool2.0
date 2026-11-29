import fastify from "fastify";
import { afterEach, expect, it, vi } from "vitest";
import type { AppConfig } from "../config";
import type { DiagnosticsService } from "../modules/diagnostics/service";
import { registerLanApplicationAccess } from "../system/lan-access/routes";
import { desktopLanService } from "../runtime/desktop-lan-service";
import { registerResponsePolicy } from "../app/responses";

vi.mock("../runtime/desktop-lan-service", () => ({ desktopLanService: vi.fn() }));
const apps: ReturnType<typeof fastify>[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
  vi.resetAllMocks();
});
function setup() {
  const app = fastify();
  registerResponsePolicy(app);
  apps.push(app);
  const check = vi.fn().mockResolvedValue({
    status: "ready",
    port: 46373,
    loopback: true,
    interfaces: [],
    activeRequests: 0,
    checkedAt: new Date().toISOString(),
    message: "主机检查完成"
  });
  vi.mocked(desktopLanService).mockReturnValue({ check } as unknown as NonNullable<
    ReturnType<typeof desktopLanService>
  >);
  registerLanApplicationAccess(app, { desktopManagedCapabilities: true } as AppConfig, {} as DiagnosticsService);
  return { app, check };
}
it("allows the desktop loopback caller and forwards an explicit repair choice", async () => {
  const { app, check } = setup();
  const response = await app.inject({ method: "POST", url: "/api/v1/lan-access/check", payload: { repair: true } });
  expect(response.statusCode, response.body).toBe(200);
  expect(response.json().data.status).toBe("ready");
  expect(check).toHaveBeenCalledWith(true);
});
it("rejects remote, forwarded and cross-origin recovery requests", async () => {
  const { app, check } = setup();
  for (const options of [
    { remoteAddress: "192.168.1.20" },
    { headers: { "x-forwarded-for": "192.168.1.20" } },
    { headers: { origin: "https://evil.example" } },
    { headers: { "sec-fetch-site": "cross-site" } },
    { headers: { host: "evil.example", origin: "http://evil.example" } }
  ]) {
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/lan-access/check",
      payload: { repair: true },
      ...options
    });
    expect(response.statusCode, response.body).toBe(403);
  }
  expect(check).not.toHaveBeenCalled();
});
