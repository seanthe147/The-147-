import { connect } from "node:http2";
import { PASS_TYPE_IDENTIFIER, type PassSigner } from "./pass-core";

/** A Wallet hint, not an app notification: no names, plan details, alert text or Expo push tokens. */
export function sendWalletHint(pushToken: string, serial: string, signer: PassSigner): Promise<"sent" | "invalid"> {
  if (!/^[a-f0-9]{32,512}$/i.test(pushToken) || pushToken.length % 2) throw new Error("Invalid Wallet push token");
  return new Promise((resolve, reject) => {
    let settled = false;
    const client = connect("https://api.push.apple.com", {
      cert: `${signer.signerCert}\n${signer.wwdr}`, key: signer.signerKey,
    });
    const timer = setTimeout(() => done(new Error("Wallet push timed out")), 10_000);
    function done(error?: Error, result: "sent" | "invalid" = "sent") {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      client.destroy();
      error ? reject(error) : resolve(result);
    }
    client.on("error", () => done(new Error("Wallet push connection failed")));
    client.on("goaway", () => done(new Error("Wallet push connection closed")));
    client.once("connect", () => {
      if (settled || client.destroyed) return;
      let request;
      try {
        request = client.request({ ":method": "POST", ":path": `/3/device/${pushToken}`,
          "content-type": "application/json", "apns-topic": PASS_TYPE_IDENTIFIER,
          "apns-priority": "5", "apns-collapse-id": serial });
      } catch { done(new Error("Wallet push request could not start")); return; }
      let status = 0, body = "";
      request.on("response", headers => { status = Number(headers[":status"]); });
      request.on("data", chunk => { if (body.length < 4096) body += chunk.toString(); });
      request.on("error", () => done(new Error("Wallet push request failed")));
      request.on("end", () => {
        if (status === 200) return done();
        let reason = "";
        try { reason = JSON.parse(body).reason; } catch { /* Treat malformed replies as retryable. */ }
        if (status === 410 || (status === 400 && reason === "BadDeviceToken")) return done(undefined, "invalid");
        done(new Error(`Wallet push rejected (${status})`));
      });
      // Apple's Wallet protocol specifies an empty JSON dictionary.
      request.end("{}");
    });
  });
}
