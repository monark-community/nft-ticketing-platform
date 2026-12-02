import { describe, expect, it } from "vitest";

import { contractLocation } from "./ticket-nft";

// Where the web app finds the contract (#206): a host's settings, else addresses.json

const FILE = { address: "0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0", chainId: 31337 };
const SEPOLIA_ADDRESS = "0x1111111111111111111111111111111111111111";

describe("contractLocation", () => {
  it("uses addresses.json when no setting is there", () => {
    expect(contractLocation({}, FILE)).toEqual({ address: FILE.address, chainId: 31337 });
    expect(contractLocation({ address: " ", chainId: "" }, FILE)).toEqual({ address: FILE.address, chainId: 31337 });
  });

  it("uses the settings when both are there, the address checksummed", () => {
    const lower = "0xabcdefabcdefabcdefabcdefabcdefabcdefabcd";
    expect(contractLocation({ address: lower, chainId: "11155111" }, FILE)).toEqual({
      address: "0xABcdEFABcdEFabcdEfAbCdefabcdeFABcDEFabCD",
      chainId: 11155111,
    });
    expect(contractLocation({ address: ` ${SEPOLIA_ADDRESS} `, chainId: " 11155111 " }, FILE).chainId).toBe(11155111);
  });

  it("refuses half a setting, an address that isn't one, and a chain the app doesn't support", () => {
    expect(() => contractLocation({ address: SEPOLIA_ADDRESS }, FILE)).toThrow(/both/);
    expect(() => contractLocation({ chainId: "11155111" }, FILE)).toThrow(/both/);
    expect(() => contractLocation({ address: "0x123", chainId: "11155111" }, FILE)).toThrow(/isn't an address/);
    expect(() => contractLocation({ address: SEPOLIA_ADDRESS, chainId: "1" }, FILE)).toThrow(/11155111/);
    expect(() => contractLocation({ address: SEPOLIA_ADDRESS, chainId: "sepolia" }, FILE)).toThrow(/11155111/);
  });
});
