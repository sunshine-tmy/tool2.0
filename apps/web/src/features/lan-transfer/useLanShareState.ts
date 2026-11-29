/**
 * 中文模块说明：局域网传输前端模块，负责文件、图文、分片上传和批量管理
 */
import { computed, ref, watch } from "vue";
import QRCode from "qrcode";
import { categoryName } from "./presentation";
import { lanFileCategories } from "@toolbox/shared";
import { currentWebUrl } from "../../shared/config/runtime";
import type { LanTransferInfo } from "./types";

export function useLanShareState() {
  // 分享地址和权限计算集中在 composable，页面组件只消费 canRead/canUpload/canManage 三类能力。
  const currentTransferUrl = new URL("/tools/lan-transfer", currentWebUrl()).toString();
  const isDesktopApp = typeof window !== "undefined" && Boolean(window.toolboxDesktop);
  const lanInfo = ref<LanTransferInfo | null>(null);
  const selectedShareUrl = ref(isDesktopApp ? "" : currentTransferUrl);
  const shareQrCode = ref("");
  const accessPin = ref("");
  const unlocking = ref(false);

  const lanCategoryOptions = lanFileCategories.map((category) => ({
    label: categoryName(category),
    value: category
  }));
  const shareUrlOptions = computed(() =>
    Array.from(new Set([...(lanInfo.value?.lanUrls ?? []), ...(isDesktopApp ? [] : [currentTransferUrl])])).map(
      (url) => ({
        label: url,
        value: url
      })
    )
  );
  const guestModeDescription = computed(() => {
    const descriptions: Record<NonNullable<LanTransferInfo>["guestMode"], string> = {
      full: "访客可以上传、查看和管理文件及图文",
      "upload-only": "访客仅可上传文件和发布图文",
      "download-only": "访客仅可查看和下载文件及图文",
      disabled: "访客无访问权限"
    };
    return lanInfo.value ? descriptions[lanInfo.value.guestMode] : "";
  });
  const hasFullAccess = computed(
    () => !lanInfo.value?.pinRequired || lanInfo.value.authenticated || lanInfo.value.guestMode === "full"
  );
  const canReadFiles = computed(() => hasFullAccess.value || lanInfo.value?.guestMode === "download-only");
  const canUploadFiles = computed(() => hasFullAccess.value || lanInfo.value?.guestMode === "upload-only");
  const canManageFiles = computed(() => hasFullAccess.value);

  watch(
    shareUrlOptions,
    (options) => {
      if (!options.length) {
        selectedShareUrl.value = "";
      } else if (!options.some((option) => option.value === selectedShareUrl.value)) {
        selectedShareUrl.value = options[0]!.value;
      }
    },
    { immediate: true }
  );

  watch(
    selectedShareUrl,
    async (url, _previous, onCleanup) => {
      let stale = false;
      onCleanup(() => {
        stale = true;
      });
      shareQrCode.value = "";
      // QR 码随选中地址变化异步生成；失败时清空旧图片，避免展示与链接不一致的二维码。
      try {
        if (!url) return;
        const image = await QRCode.toDataURL(url, { width: 180, margin: 1, errorCorrectionLevel: "M" });
        if (!stale) shareQrCode.value = image;
      } catch {
        if (!stale) shareQrCode.value = "";
      }
    },
    { immediate: true }
  );

  return {
    currentTransferUrl,
    lanInfo,
    selectedShareUrl,
    shareQrCode,
    accessPin,
    unlocking,
    lanCategoryOptions,
    shareUrlOptions,
    guestModeDescription,
    canReadFiles,
    canUploadFiles,
    canManageFiles
  };
}
