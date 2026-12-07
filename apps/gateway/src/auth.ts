import { createHmac, timingSafeEqual } from "node:crypto";
import type { z } from "zod";
import { proofMessage, role } from "../../../packages/protocol/src/wire.js";

export function signedProof(
  secret: string,
  side: "gateway" | "peer",
  kind: z.infer<typeof role>,
  first: string,
  second: string,
) {
  return createHmac("sha256", Buffer.from(secret, "hex"))
    .update(proofMessage(side, kind, first, second))
    .digest("hex");
}

export function sameProof(actual: string, expected: string) {
  return (
    actual.length === expected.length &&
    timingSafeEqual(Buffer.from(actual), Buffer.from(expected))
  );
}
