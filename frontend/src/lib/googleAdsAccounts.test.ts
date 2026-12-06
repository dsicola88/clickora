import { describe, expect, it } from "vitest";
import {
  findGoogleAdsAccount,
  findManagerForClient,
  formatGoogleAdsCustomerId,
  googleAdsAccountLabel,
  googleAdsAccountSwitcherUseful,
  groupGoogleAdsAccounts,
  sameGoogleAdsCustomerId,
  type GoogleAdsAccountRow,
} from "./googleAdsAccounts";

const mcc: GoogleAdsAccountRow = {
  id: "5851956317",
  name: "MAG-01",
  role: "manager",
  manager_id: null,
};

const lourenco: GoogleAdsAccountRow = {
  id: "6449093366",
  name: "Lourenço",
  role: "client",
  manager_id: "5851956317",
};

const other: GoogleAdsAccountRow = {
  id: "1112223333",
  name: "Outra",
  role: "client",
  manager_id: "585-195-6317",
};

const solo: GoogleAdsAccountRow = {
  id: "9998887777",
  name: "Solo",
  role: "client",
  manager_id: null,
};

const orphan: GoogleAdsAccountRow = {
  id: "2223334444",
  name: "Órfã",
  role: "client",
  manager_id: "7778889990",
};

describe("googleAdsAccounts", () => {
  it("formats customer ids like Google Ads", () => {
    expect(formatGoogleAdsCustomerId("6449093366")).toBe("644-909-3366");
    expect(formatGoogleAdsCustomerId("644-909-3366")).toBe("644-909-3366");
    expect(sameGoogleAdsCustomerId("644-909-3366", "6449093366")).toBe(true);
  });

  it("groups MCC children without an All-accounts row and tolerates dashed manager ids", () => {
    const { groups, directClients } = groupGoogleAdsAccounts([mcc, lourenco, other, solo]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.manager?.name).toBe("MAG-01");
    expect(groups[0]?.clients.map((c) => c.name).sort()).toEqual(["Lourenço", "Outra"]);
    expect(directClients.map((c) => c.name)).toEqual(["Solo"]);
  });

  it("keeps orphaned clients visible under a synthetic MCC group", () => {
    const { groups, directClients } = groupGoogleAdsAccounts([orphan, solo]);
    expect(directClients.map((c) => c.name)).toEqual(["Solo"]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.manager?.id).toBe("7778889990");
    expect(groups[0]?.clients.map((c) => c.name)).toEqual(["Órfã"]);
  });

  it("shows switcher for MCC even with a single child", () => {
    expect(googleAdsAccountSwitcherUseful([mcc, lourenco])).toBe(true);
    expect(googleAdsAccountSwitcherUseful([solo])).toBe(false);
    expect(googleAdsAccountSwitcherUseful([solo, { ...solo, id: "1234567890", name: "B" }])).toBe(true);
  });

  it("resolves active client and its MCC", () => {
    const accounts = [mcc, lourenco, other];
    expect(googleAdsAccountLabel(lourenco)).toBe("Lourenço");
    expect(findGoogleAdsAccount(accounts, "644-909-3366")?.name).toBe("Lourenço");
    expect(findManagerForClient(accounts, "6449093366")?.name).toBe("MAG-01");
  });
});
