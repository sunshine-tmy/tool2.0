/** 桌面业务共享地址：使用网关绑定后的端口；不推断防火墙或其他设备的实际可达性。 */
import { Type } from "@sinclair/typebox";
import type { FastifyInstance } from "fastify";
import {
  LanApplicationAccessSchema,
  LanConnectionCheckSchema,
  ApiFailureSchema,
  EmptyResultSchema,
  apiSuccessSchema,
  listTools,
  ok,
  fail
} from "@toolbox/shared";
import type { AppConfig } from "../../config";
import type { DiagnosticsService } from "../../modules/diagnostics/service";
import { getLanWebUrls } from "../../domains/lan-transfer/access";
import { desktopLanService } from "../../runtime/desktop-lan-service";

export function registerLanApplicationAccess(app: FastifyInstance, config: AppConfig, diagnostics: DiagnosticsService) {
  app.post(
    "/api/v1/lan-access/check",
    {
      schema: {
        body: Type.Object({ repair: Type.Boolean() }, { additionalProperties: false }),
        response: { 200: apiSuccessSchema(LanConnectionCheckSchema), 403: ApiFailureSchema, 404: ApiFailureSchema }
      },
      config: { rateLimit: { max: 6, timeWindow: "1 minute" } }
    },
    async (request, reply) => {
      // 不信任代理头；网关也明确不代理此端点。拒绝跨站请求和远程设备重启监听。
      const address = request.raw.socket.remoteAddress;
      const local = address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
      let loopbackHost = false;
      try {
        const host = new URL(`http://${request.headers.host}`);
        loopbackHost = ["127.0.0.1", "localhost", "[::1]"].includes(host.hostname) && !host.username && !host.password;
      } catch {
        /* 非法 Host 不具备主机权限。 */
      }
      if (
        !local ||
        !loopbackHost ||
        Object.keys(request.headers).some((name) => name === "forwarded" || name.startsWith("x-forwarded-")) ||
        request.headers["sec-fetch-site"] === "cross-site" ||
        (request.headers.origin && request.headers.origin !== `http://${request.headers.host}`)
      ) {
        return reply.code(403).send(fail("LAN_HOST_ONLY", "仅可在桌面主机检查或恢复局域网连接"));
      }
      const service = config.desktopManagedCapabilities ? desktopLanService(config) : undefined;
      if (!service) return reply.code(404).send(fail("LAN_HOST_ONLY", "当前运行方式未启用桌面局域网网关"));
      reply.header("cache-control", "no-store");
      return ok(await service.check((request.body as { repair: boolean }).repair));
    }
  );
  app.get(
    "/api/v1/lan-access",
    { schema: { response: { 200: apiSuccessSchema(LanApplicationAccessSchema) } } },
    async (_request, reply) => {
      reply.header("cache-control", "no-store");
      const port = config.lanTransferWebPort;
      const urls = (desktopLanService(config)?.shareUrls() ?? getLanWebUrls(port)).map((url) =>
        new URL("/", url).toString()
      );
      const status = port <= 0 ? "unavailable" : urls.length ? "ready" : "no-network";
      return ok({
        status,
        urls,
        port,
        toolCount: listTools().length,
        message:
          status === "ready"
            ? "同一可信局域网内可使用全部业务模块；依赖的能力需先在主机安装并就绪。"
            : status === "no-network"
              ? "当前没有通过检查的局域网 IPv4 地址，请连接网络或在桌面主机检查连接。"
              : "局域网服务暂不可用，正在自动重试；可在桌面主机的局域网传输页检查并恢复连接。"
      });
    }
  );
  // 远程播放只上报忙碌状态，不开放本机诊断、日志、环境恢复或进程控制。
  app.post(
    "/api/v1/lan-access/playback",
    {
      schema: {
        body: Type.Object(
          { clientId: Type.String({ pattern: "^[A-Za-z0-9-]{1,80}$" }), active: Type.Boolean() },
          { additionalProperties: false }
        ),
        response: { 200: apiSuccessSchema(EmptyResultSchema) }
      }
    },
    async (request) => {
      const body = request.body as { clientId: string; active: boolean };
      diagnostics.setPlayback(`lan-${body.clientId}`, body.active);
      return ok(null);
    }
  );
}
