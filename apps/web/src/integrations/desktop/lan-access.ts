import { LanApplicationAccessSchema, LanConnectionCheckSchema } from "@toolbox/shared";
import { httpClient } from "../../shared/http/http";

export const lanAccessApi = {
  get: () => httpClient.get("/lan-access", LanApplicationAccessSchema, { timeout: 8000 }),
  check: (repair = false) =>
    httpClient.post("/lan-access/check", LanConnectionCheckSchema, { repair }, { timeout: 20_000 })
};
