/**
 * Operator-only pilot provisioning. No database writes, customer creation, group
 * mutations or payments. Run only after independently verifying the app identity.
 * The reference reservation must already exist in CUSTOMER_TILL_PILOT.
 */
import { customerTillCode, parseTillPilot } from "./customer-till-code-core";
import { getSquareCustomer, searchSquareCustomerReference, setSquareCustomerReference } from "./square";

async function main() {
  const pilot = parseTillPilot(process.env.CUSTOMER_TILL_PILOT);
  const email = process.argv[2];
  if (!pilot || !email || !email.includes("@")) throw new Error("Pilot configuration and verified email required.");
  const before = await getSquareCustomer(pilot.squareCustomerId);
  const result = await customerTillCode(pilot, {
    id: pilot.customerId, email, emailVerified: true, squareCustomerId: pilot.squareCustomerId,
  }, process.argv.includes("--apply"), {
    getCustomer: getSquareCustomer, searchReference: searchSquareCustomerReference, setReference: setSquareCustomerReference,
  });
  const after = await getSquareCustomer(pilot.squareCustomerId);
  const groupsUnchanged = JSON.stringify([...(before.group_ids ?? [])].sort()) === JSON.stringify([...(after.group_ids ?? [])].sort());
  if (!groupsUnchanged) throw new Error("Customer groups changed during verification; investigate before continuing.");
  process.stdout.write(JSON.stringify({
    environment: process.env.SQUARE_ENVIRONMENT,
    referenceConfirmed: result.reference === pilot.reference,
    groupsUnchanged,
  }) + "\n");
}
main().catch(() => { process.stderr.write("Pilot provisioning was not confirmed. No automatic replacement code will be generated.\n"); process.exitCode = 1; });
