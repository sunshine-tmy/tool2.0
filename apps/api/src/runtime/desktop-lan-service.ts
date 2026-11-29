/** 局域网监听独立自愈；不重启后端、网卡或防火墙，也不打断活跃传输。 */
import type { AppConfig } from "../config";
import type { LanConnectionCheck } from "@toolbox/shared";
import { getLanWebUrls } from "../domains/lan-transfer/access";
import { startDesktopLanGateway, type DesktopLanGateway } from "./desktop-lan-gateway";

const services = new WeakMap<AppConfig, DesktopLanService>();
export const desktopLanService = (config: AppConfig) => services.get(config);

export class DesktopLanService {
  private gateway?: DesktopLanGateway;
  private timer?: ReturnType<typeof setTimeout>;
  private pending?: Promise<LanConnectionCheck>;
  private closed = false;
  private failures = 0;
  private lastPort: number;
  private result: LanConnectionCheck = {
    status: "unavailable",
    port: 0,
    loopback: false,
    interfaces: [],
    activeRequests: 0,
    checkedAt: new Date().toISOString(),
    message: "正在启动局域网服务。"
  };

  constructor(
    private readonly config: AppConfig,
    private readonly upstream: string,
    private readonly onEvent: (code: string) => void = () => undefined
  ) {
    this.lastPort = config.lanTransferWebPort;
    services.set(config, this);
  }

  async start() {
    await this.check();
    this.schedule();
  }

  check(repair = false): Promise<LanConnectionCheck> {
    if (this.closed) return Promise.resolve(this.result);
    if (this.pending) return this.pending;
    this.pending = this.checkOnce(repair).finally(() => {
      this.pending = undefined;
    });
    return this.pending;
  }

  shareUrls() {
    if (!this.config.lanTransferWebPort) return [];
    const reachable = new Set(this.result.interfaces.filter((item) => item.reachable).map((item) => item.address));
    return getLanWebUrls(this.config.lanTransferWebPort).filter((url) => reachable.has(new URL(url).hostname));
  }

  private schedule() {
    clearTimeout(this.timer);
    if (this.closed) return;
    this.timer = setTimeout(() => {
      void this.check().finally(() => this.schedule());
    }, 15_000);
    this.timer.unref();
  }

  private async open() {
    this.gateway = await startDesktopLanGateway(this.upstream, this.lastPort);
    this.lastPort = this.gateway.port;
    console.info("Desktop LAN listener started", { port: this.lastPort });
    this.onEvent("LAN_LISTENER_STARTED");
  }

  private async checkOnce(repair: boolean): Promise<LanConnectionCheck> {
    let errorCode: string | undefined;
    try {
      if (!this.gateway) await this.open();
      if (this.closed) return this.result;
      let snapshot = await this.probe();
      const unhealthy =
        !snapshot.loopback || (snapshot.interfaces.length > 0 && !snapshot.interfaces.some((i) => i.reachable));
      this.failures = unhealthy ? this.failures + 1 : 0;
      if (unhealthy && this.failures === 1) this.onEvent("LAN_PROBE_FAILED");
      if ((repair || this.failures >= 2) && !this.closed) {
        if (this.gateway!.activeRequests > 0) {
          this.config.lanTransferWebPort = snapshot.loopback ? this.gateway!.port : 0;
          this.result = {
            ...snapshot,
            status: "busy",
            message: "仍有文件传输或远程请求，暂不重建连接。请待传输结束后重试。"
          };
          return this.result;
        }
        // 只有闲置时重建监听，保留原端口；被 Windows 占用/限制时由网关回退到空闲端口。
        await this.gateway!.close();
        this.gateway = undefined;
        if (this.closed) return this.result;
        await this.open();
        snapshot = await this.probe();
        this.failures = 0;
        this.onEvent(snapshot.loopback ? "LAN_LISTENER_RECOVERED" : "LAN_RECOVERY_FAILED");
      }
      this.config.lanTransferWebPort = snapshot.loopback ? snapshot.port : 0;
      this.result = snapshot;
      return snapshot;
    } catch (error) {
      errorCode = error instanceof Error && "code" in error ? String(error.code) : "LAN_LISTENER_FAILED";
      console.warn("Desktop LAN connection check failed", { code: errorCode });
      this.onEvent("LAN_CHECK_FAILED");
      this.config.lanTransferWebPort = 0;
      this.result = {
        status: "unavailable",
        port: this.gateway?.port ?? 0,
        loopback: false,
        interfaces: [],
        activeRequests: this.gateway?.activeRequests ?? 0,
        checkedAt: new Date().toISOString(),
        errorCode,
        message: "局域网监听暂不可用，系统将自动重试。可在主机点击恢复连接，无需重启电脑。"
      };
      return this.result;
    }
  }

  private async probe(): Promise<LanConnectionCheck> {
    const gateway = this.gateway!;
    // 每次重新枚举网卡，适应 DHCP 换址、Wi-Fi/网线切换及睡眠恢复。
    const addresses = getLanWebUrls(gateway.port)
      .map((url) => new URL(url).hostname)
      .slice(0, 8);
    const [loopback, ...reachability] = await Promise.all([
      gateway.probe("127.0.0.1"),
      ...addresses.map((address) => gateway.probe(address))
    ]);
    const interfaces = addresses.map((address, index) => ({ address, reachable: reachability[index]! }));
    const localNetworkWorks = interfaces.some((item) => item.reachable);
    const status = !loopback
      ? "unavailable"
      : !interfaces.length
        ? "no-network"
        : localNetworkWorks
          ? "ready"
          : "local-only";
    return {
      status,
      port: gateway.port,
      loopback: loopback!,
      interfaces,
      activeRequests: gateway.activeRequests,
      checkedAt: new Date().toISOString(),
      message:
        status === "ready"
          ? "主机监听和网卡地址响应正常；若其他设备仍连接超时，请检查同一 Wi-Fi、访客隔离、VPN 或安全软件。此检查不代表已从其他设备连通。"
          : status === "no-network"
            ? "未检测到可用局域网地址，请连接 Wi-Fi 或网线，连接后会自动更新。"
            : status === "local-only"
              ? "本机可响应，但网卡地址探测失败。空闲时将自动重建监听；请同时检查 VPN 和安全软件。"
              : "本机监听没有响应，空闲时将自动尝试恢复。"
    };
  }

  async close() {
    this.closed = true;
    clearTimeout(this.timer);
    services.delete(this.config);
    await this.pending;
    await this.gateway?.close();
    this.gateway = undefined;
    this.config.lanTransferWebPort = 0;
  }
}
