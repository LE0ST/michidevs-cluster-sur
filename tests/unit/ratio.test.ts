import { execFileSync } from "node:child_process";
import { expect, test } from "vitest";
import { bigintRatioToFloat64 } from "../../src/domain/ratio";

test("la representación IEEE 754 coincide bit a bit con fractions.Fraction", () => {
  const cases = [
    [0n, 7n], [(1n << 60n) + 97n, 31n],
    [(1n << 53n) + 1n, 1n << 53n], [(1n << 53n) + 3n, 1n << 53n],
    [1n, 1n << 1074n], [-1n, 1n << 1075n], [3n, 1n << 1075n],
    [(1n << 53n) - 1n, 1n << 1075n],
    [(1n << 1800n) + 1n, (1n << 1799n) - 1n],
    [(1n << 1024n) - (1n << 971n), 1n],
  ] as const;
  const oracle = [
    "import json, struct, sys",
    "from fractions import Fraction",
    "print(json.dumps([struct.pack('>d', float(Fraction(int(n), int(d)))).hex()",
    "                  for n,d in json.load(sys.stdin)]))",
  ].join("\n");
  const expected = JSON.parse(execFileSync("python", ["-c", oracle], {
    input: JSON.stringify(cases.map(pair => pair.map(String))), encoding: "utf8",
  }));
  const actual = cases.map(([n, d]) => {
    const bytes = Buffer.alloc(8);
    bytes.writeDoubleBE(bigintRatioToFloat64(n, d));
    return bytes.toString("hex");
  });
  expect(actual).toEqual(expected);
  expect(() => bigintRatioToFloat64(1n, 0n)).toThrow();
});
