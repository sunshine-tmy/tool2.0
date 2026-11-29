/** 小红书获取兼容入口：复用统一任务管线，不再持有独立队列、任务 Map 或下载实现。 */
import type { ContentArchiveTask, XhsArchiveTask } from "@toolbox/shared";
import type { AppConfig } from "../../../../config";
import type { ToolboxDatabase } from "../../../../database/toolbox-database";
import type { RemoteFetch } from "../../../../security/remote-fetch";
import type { TaskStore } from "../../../../tasks/task-store";
import type { XhsAuthManager } from "../../providers/xiaohongshu/auth";
import type { XhsArchiveStore } from "./store";
import type { XhsRuntimeManager } from "../../providers/xiaohongshu/runtime";
import type { DouyinRuntimeManager } from "../../providers/douyin/douyin-runtime";
import type { TikTokRuntime } from "../../providers/tiktok/runtime";
import { ContentArchiveTaskService } from "../../core/task-service";
import { ArchiveTaskRepository } from "../../core/task-repository";
import { ArchiveDownloadGateway } from "../../core/download-gateway";
import { xhsProvider, douyinProvider } from "../../platform-providers";

export { extractXhsUrl } from "../../providers/xiaohongshu/provider-item";

export class XhsArchiveTaskService {
  readonly content: ContentArchiveTaskService;
  constructor(
    config: AppConfig,
    remoteFetch: RemoteFetch,
    private readonly store: XhsArchiveStore,
    private readonly runtime: XhsRuntimeManager,
    private readonly auth: XhsAuthManager,
    _legacyTranslation: unknown,
    taskStore: TaskStore,
    database: ToolboxDatabase,
    douyin?: DouyinRuntimeManager,
    tiktok?: TikTokRuntime
  ) {
    this.content = new ContentArchiveTaskService({
      config,
      store: store.content,
      tasks: new ArchiveTaskRepository(database, taskStore),
      download: new ArchiveDownloadGateway(config, remoteFetch, tiktok ? { tiktok: tiktok.remoteFetch } : undefined),
      providers: [
        xhsProvider(config, remoteFetch, runtime, auth),
        ...(douyin ? [douyinProvider(douyin)] : []),
        ...(tiktok ? [tiktok] : [])
      ]
    });
  }
  async initialize() {
    await this.content.initialize();
  }
  async runtimeStatus() {
    return { ...(await this.runtime.refreshCapabilityStatus()), authenticated: await this.auth.isAuthenticated() };
  }
  create(source: string) {
    return legacyTask(this.content.create(source, "xiaohongshu"));
  }
  get(id: string) {
    const task = this.content.get(id);
    return task?.platform === "xiaohongshu" ? legacyTask(task) : undefined;
  }
  async refresh(id: string) {
    if (!(await this.store.get(id))) return undefined;
    const task = await this.content.refresh(id);
    return task ? legacyTask(task) : undefined;
  }
  async close() {
    await this.content.close();
  }
}

function legacyTask(task: ContentArchiveTask): XhsArchiveTask {
  const { platform: _platform, skipped: _skipped, groupId: _groupId, ...rest } = task;
  return { ...rest, errorCode: rest.errorCode?.replace(/^ARCHIVE_/, "XHS_") };
}
