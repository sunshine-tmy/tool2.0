import { Type, type Static } from "@sinclair/typebox";

export const LanApplicationAccessSchema = Type.Object({
  status: Type.Union([Type.Literal("ready"), Type.Literal("no-network"), Type.Literal("unavailable")]),
  urls: Type.Array(Type.String()),
  port: Type.Integer({ minimum: 0, maximum: 65535 }),
  toolCount: Type.Integer({ minimum: 0 }),
  message: Type.String()
});
export type LanApplicationAccess = Static<typeof LanApplicationAccessSchema>;

/** 本机连接检查不声称远端已连通；恢复操作只在桌面主机开放。 */
export const LanConnectionCheckSchema = Type.Object({
  status: Type.Union(
    (["ready", "no-network", "local-only", "unavailable", "busy"] as const).map((value) => Type.Literal(value))
  ),
  port: Type.Integer({ minimum: 0, maximum: 65535 }),
  loopback: Type.Boolean(),
  interfaces: Type.Array(Type.Object({ address: Type.String(), reachable: Type.Boolean() })),
  activeRequests: Type.Integer({ minimum: 0 }),
  checkedAt: Type.String(),
  errorCode: Type.Optional(Type.String()),
  message: Type.String()
});
export type LanConnectionCheck = Static<typeof LanConnectionCheckSchema>;
