import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

// Never pass inherited database, payment, mail, Wallet or customer credentials
// to this process, even when the workspace itself has those credentials.
const child = spawn(process.execPath, [fileURLToPath(new URL("./server.mjs", import.meta.url))], {
  stdio: "inherit",
  env: {
    PATH: process.env.PATH,
    PORT: process.env.PORT,
    NODE_ENV: "development",
    KIOSK_TRIAL_ENABLED: "1",
    // Only public GET menu/hours reads leave the simulator; writes stay isolated.
    KIOSK_TRIAL_MENU_SOURCE: "live",
    ...(process.env.REPLIT_DEV_DOMAIN ? {
      KIOSK_TRIAL_HOURS_URL: `https://${process.env.REPLIT_DEV_DOMAIN}/api/opening-hours`,
    } : {}),
  },
});
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
child.on("exit", code => { process.exitCode = code ?? 1; });
