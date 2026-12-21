import { jwtVerify, SignJWT } from "jose";
import { z } from "zod";

const ISSUER = "twiggy";

export interface Tokens {
  issue: (userId: string) => Promise<string>;
  /** Returns the user id, or null if the token is forged, expired or malformed. */
  verify: (token: string) => Promise<string | null>;
}

export function createTokens(secret: string, lifetime = "7d"): Tokens {
  const key = new TextEncoder().encode(secret);
  return {
    issue: (userId) =>
      new SignJWT()
        .setProtectedHeader({ alg: "HS256" })
        .setSubject(userId)
        .setIssuer(ISSUER)
        .setIssuedAt()
        .setExpirationTime(lifetime)
        .sign(key),
    verify: async (token) => {
      try {
        const { payload } = await jwtVerify(token, key, {
          algorithms: ["HS256"], issuer: ISSUER, requiredClaims: ["exp"],
        });
        return z.uuid().parse(payload.sub);
      } catch {
        return null;
      }
    },
  };
}
