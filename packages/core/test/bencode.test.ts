import { describe, it, expect } from "vitest";
import { BencodeDict, bencode } from "../src/bencode.js";

describe("bencode", () => {
  it("encodes integers", () => {
    expect(bencode(42).toString()).toBe("i42e");
    expect(bencode(0).toString()).toBe("i0e");
    expect(bencode(-3).toString()).toBe("i-3e");
  });

  it("encodes strings with length prefix", () => {
    expect(bencode("spam").toString()).toBe("4:spam");
    expect(bencode("").toString()).toBe("0:");
  });

  it("encodes lists", () => {
    expect(bencode([1, 2]).toString()).toBe("li1ei2ee");
    expect(bencode([]).toString()).toBe("le");
  });

  it("encodes dicts with sorted keys", () => {
    const d = new BencodeDict();
    d.set("z", 1);
    d.set("a", "x");
    expect(bencode(d).toString()).toBe("d1:a1:x1:zi1ee");
  });

  it("emits Uint8Array raw", () => {
    expect(bencode(new Uint8Array([104, 105])).toString()).toBe("hi");
  });

  it("rejects non-integers", () => {
    expect(() => bencode(1.5)).toThrow(/non-integer/);
  });
});