/** 平台文本规则隔离，复制内容保留原文，不把抖音字面标记当成 XHS 表情。 */
import { describe, expect, it } from "vitest";
import { archiveDisplayText, archiveDisplayTitle, archivePlatformLabel } from "./presentation";
import { archiveFixture } from "./__tests__/fixtures";
describe("多媒体归档展示文本", () => {
  it("只对 XHS 清洗表情和话题，话题无载荷时回退解析", () => {
    const item = archiveFixture();
    expect(archiveDisplayTitle(item)).toBe("日落🙂");
    expect(archiveDisplayText(item)).toEqual({ body: "晚霞", topics: [{ id: expect.any(String), source: "风景" }] });
    expect(archivePlatformLabel(item.platform)).toBe("小红书");
    const withTopics = { ...item, topics: [{ id: "provided", source: "既有话题" }] };
    expect(archiveDisplayText(withTopics).topics).toEqual(withTopics.topics);
  });
  it("抖音原文保留话题、空白和字面表情，缺省字段不编造", () => {
    const item = archiveFixture({ platform: "douyin", rawText: "  晚霞[微笑R]\n#风景  " });
    expect(archiveDisplayText(item).body).toBe(item.rawText);
    expect(archiveDisplayTitle(item)).toBe(item.title);
    expect(archivePlatformLabel(item.platform)).toBe("抖音");
    expect(archiveDisplayText({ ...item, rawText: undefined }).body).toBe(item.description);
    expect(archiveDisplayText({ ...item, rawText: undefined, description: undefined }).body).toBe("");
    expect(archiveDisplayText({ ...item, rawText: "" }).body).toBe("");
    expect(archiveDisplayText(archiveFixture({ description: undefined })).body).toBe("");
  });
});
