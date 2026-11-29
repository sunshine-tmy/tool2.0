/**
 * 中文模块说明：随应用发行的内部能力包目录。正式条目要求固定资产、哈希清单和受信任签名。
 */
import type { ComponentCatalog } from "./component-manager";
import { packagedComponentCatalog as windowsComponentCatalog } from "./catalog.generated";
import { packagedComponentCatalog as macArm64ComponentCatalog } from "./catalog.darwin-arm64.generated";
import { componentPlatformForRuntime } from "./component-platform";

// 内部使用不把许可审查作为工程门禁；仍须先产出真实 Windows 资产、内部包源地址和受信任签名。
// 目录暂时为空是因为当前没有已构建并签名的包，不能用临时链接或本机开发环境冒充正式安装资产。
export function bundledComponentCatalogForRuntime(): ComponentCatalog {
  const platform = componentPlatformForRuntime();
  const catalog =
    platform === "win32-x64"
      ? windowsComponentCatalog
      : platform === "darwin-arm64"
        ? macArm64ComponentCatalog
        : undefined;
  if (!catalog) return { manifests: [], trustedPublicKeys: {} };
  // Keep signed release assets/local installations intact, but no longer offer the retired feature.
  return { ...catalog, manifests: catalog.manifests.filter((manifest) => manifest.id !== "xhs-translation") };
}
