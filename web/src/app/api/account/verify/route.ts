import { NextRequest, NextResponse } from "next/server";
import { isAddress, verifyMessage, type Address, type Hex } from "viem";

export const dynamic = "force-dynamic";

const SIGNIN_PREFIX = "YieldX Account Sign-In\n";
const NONCE_TTL_MS = 15 * 60 * 1000;
const MAX_CLOCK_SKEW_MS = 10 * 60 * 1000;
const MAX_USED_NONCES = 2000;

const usedNonces = new Map<string, number>();

function pruneNonces(now: number) {
  for (const [k, exp] of usedNonces.entries()) {
    if (exp <= now) usedNonces.delete(k);
  }
  while (usedNonces.size >= MAX_USED_NONCES) {
    const oldest = usedNonces.keys().next().value;
    if (oldest === undefined) break;
    usedNonces.delete(oldest);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      address?: string;
      message?: string;
      signature?: string;
    };

    if (!body.address || !isAddress(body.address)) {
      return NextResponse.json({ error: "Invalid address" }, { status: 400 });
    }
    if (!body.message || !body.signature || !body.signature.startsWith("0x")) {
      return NextResponse.json(
        { error: "Missing message or signature" },
        { status: 400 }
      );
    }

    const msg = body.message;
    if (!msg.startsWith(SIGNIN_PREFIX)) {
      return NextResponse.json(
        { verified: false, error: "Invalid sign-in message format" },
        { status: 400 }
      );
    }

    const addrMatch = msg.match(/^Address:\s*(0x[a-fA-F0-9]{40})$/m);
    if (!addrMatch || addrMatch[1].toLowerCase() !== body.address.toLowerCase()) {
      return NextResponse.json(
        { verified: false, error: "Message address does not match signer" },
        { status: 401 }
      );
    }

    const nonceMatch = msg.match(/^Nonce:\s*([A-Za-z0-9]{6,64})$/m);
    if (!nonceMatch) {
      return NextResponse.json(
        { verified: false, error: "Missing or invalid nonce" },
        { status: 400 }
      );
    }

    const issuedMatch = msg.match(/^Issued At:\s*(\S+)$/m);
    if (!issuedMatch) {
      return NextResponse.json(
        { verified: false, error: "Missing Issued At timestamp" },
        { status: 400 }
      );
    }
    const issuedMs = Date.parse(issuedMatch[1]);
    const now = Date.now();
    if (!Number.isFinite(issuedMs) || Math.abs(now - issuedMs) > MAX_CLOCK_SKEW_MS) {
      return NextResponse.json(
        { verified: false, error: "Sign-in message expired or invalid timestamp" },
        { status: 401 }
      );
    }

    pruneNonces(now);
    const replayKey = `${body.address.toLowerCase()}:${nonceMatch[1]}`;
    if (usedNonces.has(replayKey)) {
      return NextResponse.json(
        { verified: false, error: "Nonce already used" },
        { status: 401 }
      );
    }

    const valid = await verifyMessage({
      address: body.address as Address,
      message: msg,
      signature: body.signature as Hex,
    });

    if (!valid) {
      return NextResponse.json(
        { verified: false, error: "Signature verification failed" },
        { status: 401 }
      );
    }

    usedNonces.set(replayKey, now + NONCE_TTL_MS);

    return NextResponse.json({
      verified: true,
      address: body.address,
      verifiedAt: new Date(now).toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      {
        verified: false,
        error: err instanceof Error ? err.message : "Verification error",
      },
      { status: 400 }
    );
  }
}
