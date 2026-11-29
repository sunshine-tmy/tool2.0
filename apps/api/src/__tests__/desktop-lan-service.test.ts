/** 故障恢复仅模拟 TCP 网关，不启动业务服务或模型。 */
import { afterEach, expect, it, vi } from "vitest";
import type { AppConfig } from "../config";
import { DesktopLanService, desktopLanService } from "../runtime/desktop-lan-service";
import { startDesktopLanGateway } from "../runtime/desktop-lan-gateway";
import { getLanWebUrls } from "../domains/lan-transfer/access";

vi.mock("../runtime/desktop-lan-gateway", () => ({ startDesktopLanGateway: vi.fn() }));
vi.mock("../domains/lan-transfer/access", () => ({ getLanWebUrls: vi.fn() }));
let service: DesktopLanService | undefined;
afterEach(async () => {
  await service?.close();
  service = undefined;
  vi.useRealTimers();
  vi.resetAllMocks();
});
function setup() {
  const config = { lanTransferWebPort: 46373 } as AppConfig;
  const gateway = {
    port: 46373,
    activeRequests: 0,
    probe: vi.fn().mockResolvedValue(true),
    close: vi.fn().mockResolvedValue(undefined)
  };
  vi.mocked(getLanWebUrls).mockReturnValue(["http://192.168.1.2:46373/tools/lan-transfer"]);
  vi.mocked(startDesktopLanGateway).mockResolvedValue(gateway);
  service = new DesktopLanService(config, "http://127.0.0.1:50001");
  return { config, gateway, service };
}
it("retries a failed start automatically without restarting the application", async () => {
  vi.useFakeTimers();
  const { config, service } = setup();
  vi.mocked(startDesktopLanGateway).mockRejectedValueOnce(Object.assign(new Error("bind"), { code: "EACCES" }));
  await service.start();
  expect(config.lanTransferWebPort).toBe(0);
  await vi.advanceTimersByTimeAsync(15_000);
  expect(config.lanTransferWebPort).toBe(46373);
  expect(startDesktopLanGateway).toHaveBeenCalledTimes(2);
});
it("waits for repeated probe failure, preserves transfers, and later recovers the same port", async () => {
  const { gateway, service } = setup();
  await service.start();
  gateway.probe.mockResolvedValue(false);
  await service.check();
  expect(gateway.close).not.toHaveBeenCalled();
  gateway.activeRequests = 1;
  expect((await service.check()).status).toBe("busy");
  expect(gateway.close).not.toHaveBeenCalled();
  gateway.activeRequests = 0;
  await service.check();
  expect(gateway.close).toHaveBeenCalledOnce();
  expect(startDesktopLanGateway).toHaveBeenLastCalledWith("http://127.0.0.1:50001", 46373);
});
it("re-enumerates changed addresses and shares one repair between concurrent callers", async () => {
  const { gateway, service } = setup();
  await service.start();
  vi.mocked(getLanWebUrls).mockReturnValue(["http://192.168.2.7:46373/tools/lan-transfer"]);
  const [first, second] = await Promise.all([service.check(true), service.check(true)]);
  expect(first).toEqual(second);
  expect(first.interfaces).toEqual([{ address: "192.168.2.7", reachable: true }]);
  expect(gateway.close).toHaveBeenCalledOnce();
});
it("only advertises interfaces whose own listener probe succeeds", async () => {
  const { gateway, service } = setup();
  vi.mocked(getLanWebUrls).mockReturnValue([
    "http://192.168.1.2:46373/tools/lan-transfer",
    "http://10.0.0.2:46373/tools/lan-transfer"
  ]);
  gateway.probe.mockImplementation(async (host: string) => host !== "192.168.1.2");
  await service.start();
  expect(service.shareUrls()).toEqual(["http://10.0.0.2:46373/tools/lan-transfer"]);
  expect(gateway.close).not.toHaveBeenCalled();
});
it("disposes recovery timers and registry and never reopens after close", async () => {
  vi.useFakeTimers();
  const { config, service } = setup();
  await service.start();
  expect(desktopLanService(config)).toBe(service);
  await service.close();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(startDesktopLanGateway).toHaveBeenCalledOnce();
  expect(desktopLanService(config)).toBeUndefined();
  expect(config.lanTransferWebPort).toBe(0);
});
