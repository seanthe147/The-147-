import test from "node:test";
import assert from "node:assert/strict";
import { db, pool, customers, customerTillOperations } from "@workspace/db";
import { eq, sql } from "drizzle-orm";
import { encrypt, hashEmail } from "./encryption";
import { tillStore } from "./customer-till-store";
import { publicCustomerTillCode } from "./customer-till-public";
import { ensureSquareCustomerIdentity, linkSquareCustomerIdentity, type IdentityProvider } from "./customer-square-identity";
import type { SquareTillCustomer } from "./customer-till-code-core";

test("real reservation store arbitrates concurrent provisioning and rejects conflicting owners", async () => {
  const email = "verified@fixture.test";
  const c = { id: 11, name: "Fixture", email, emailVerified: true, squareCustomerId: null };
  try {
    for (const id of [11, 12, 13]) await db.insert(customers).values({
      id, email: encrypt(id === 11 ? email : `other-${id}@fixture.test`), emailHash: hashEmail(id === 11 ? email : `other-${id}@fixture.test`),
      name: encrypt("Fixture"), emailVerified: true, passwordHash: "fixture",
    });
    let remote: SquareTillCustomer | undefined;
    let creates = 0;
    const deps = {
      ...tillStore,
      getCustomer: async () => ({ ...remote! }),
      findCustomers: async () => remote ? [{ ...remote }] : [],
      searchReference: async (ref: string) => remote?.reference_id === ref ? [{ ...remote }] : [],
      setReference: async () => assert.fail("creation already carries the reference"),
      create: async (_name: string, email: string, reference: string) => {
        creates++;
        // Another connection sees committed intent before the simulated network write.
        const intent = await tillStore.load(11);
        assert.equal(intent?.phase, "create_sent");
        remote = { id: "CANONICALSQUARE11", email_address: email, reference_id: reference, version: 1 };
        return { ...remote };
      },
    };
    await Promise.allSettled(Array.from({ length: 8 }, () => publicCustomerTillCode(c, true, deps)));
    const result = await publicCustomerTillCode(c, true, deps);
    assert.equal(creates, 1);
    assert.equal(result.reference, (await tillStore.load(11))!.reference);
    assert.equal((await db.select().from(customers).where(eq(customers.id, 11)))[0].squareCustomerId, remote!.id);
    // A second local owner invalidates access, including GET and Wallet's read path.
    await db.update(customers).set({ squareCustomerId: remote!.id }).where(eq(customers.id, 12));
    await assert.rejects(publicCustomerTillCode(c, false, deps), /staff review/);
    await db.update(customers).set({ squareCustomerId: null }).where(eq(customers.id, 12));
    const op = (await tillStore.load(11))!;
    await assert.rejects(tillStore.bind({ ...c, id: 12 }, { ...op, customerId: 12 }, remote!.id, true), /staff review/);
    // Email changes, account expiry and changed account links cannot reuse a reservation.
    await db.update(customers).set({ emailVerified: false }).where(eq(customers.id, 11));
    await assert.rejects(tillStore.bind(c, op, remote!.id, true), /staff review/);
    await db.update(customers).set({ emailVerified: true, squareCustomerId: "UNRELATEDSQUARE11" }).where(eq(customers.id, 11));
    await assert.rejects(tillStore.bind(c, op, remote!.id, true), /staff review/);
    await db.update(customers).set({ squareCustomerId: remote!.id }).where(eq(customers.id, 11));
    await db.insert(customerTillOperations).values({
      customerId: 13, emailHash: hashEmail("other-13@fixture.test"), reference: "fixture-unconfirmed-create",
      idempotencyKey: "fixture-durable-create-key",
    });
    const claims = await Promise.all(Array.from({ length: 8 }, () => tillStore.claim(13, "create_sent")));
    assert.equal(claims.filter(Boolean).length, 1);
    assert.equal(await tillStore.claim(13, "create_sent"), false);
    assert.equal(await tillStore.claim(13, "reference_sent"), false);
    for (const otherFlow of ["verification-enrollment", "membership-signup"]) {
      for (const first of ["qr", otherFlow]) {
        const id = 100 + (otherFlow === "membership-signup" ? 10 : 0) + (first === "qr" ? 1 : 2);
        const email = `interleave-${id}@fixture.test`;
        await db.insert(customers).values({
          id, name: encrypt("Interleave Fixture"), email: encrypt(email), emailHash: hashEmail(email),
          emailVerified: true, passwordHash: "fixture",
        });
        const customer = { id, name: "Interleave Fixture", email, emailVerified: true, squareCustomerId: null };
        let remote: SquareTillCustomer | undefined;
        let creates = 0, referenceWrites = 0;
        let started!: () => void, release!: () => void;
        const sending = new Promise<void>(resolve => { started = resolve; });
        const gate = new Promise<void>(resolve => { release = resolve; });
        const provider: IdentityProvider = {
          get: async () => ({ ...remote! }),
          find: async () => remote ? [{ ...remote }] : [],
          create: async (profile, intent) => {
            creates++;
            assert.equal(profile.email, email);
            assert.ok(intent.idempotencyKey);
            started();
            await gate; // Real interleaving: the other entry point runs while the write is in flight.
            remote = { id: `SQUAREIDENTITY${id}`, email_address: email,
              reference_id: intent.creationReference ?? undefined, version: 1 };
            return { ...remote };
          },
        };
        const deps = {
          ...tillStore,
          getCustomer: provider.get, findCustomers: provider.find,
          searchReference: async (ref: string) => remote?.reference_id === ref ? [{ ...remote }] : [],
          setReference: async (_id: string, reference: string, version: number) => {
            referenceWrites++; assert.equal(version, remote?.version);
            remote = { ...remote!, reference_id: reference, version: version + 1 };
          },
          create: (_name: string, _email: string, reference: string, idempotencyKey: string) =>
            ensureSquareCustomerIdentity(id, { reference, idempotencyKey }, provider),
        };
        const qr = () => publicCustomerTillCode(customer, true, deps);
        // These are the exact shared entry points called by enrollment and both membership signup paths.
        const enrollmentOrBilling = () => ensureSquareCustomerIdentity(id, {}, provider);
        const winner = first === "qr" ? qr() : enrollmentOrBilling();
        await sending;
        const competing = first === "qr" ? enrollmentOrBilling() : qr();
        await assert.rejects(competing, /not confirmed/);
        assert.equal(creates, 1, `${otherFlow} cannot create a second identity during QR setup`);
        release(); await winner;
        const identity = await enrollmentOrBilling();
        const code = await qr();
        assert.equal(creates, 1);
        assert.equal(code.reference, remote!.reference_id);
        assert.equal((await tillStore.load(id))!.squareCustomerId, identity.id);
        assert.equal((await db.select().from(customers).where(eq(customers.id, id)))[0].squareCustomerId, identity.id);
        assert.equal(referenceWrites, first === "qr" ? 0 : 1);
        if (otherFlow === "membership-signup") {
          await db.execute(sql`INSERT INTO membership_subscriptions (id,customer_id,square_customer_id)
            VALUES (${id},${id},${identity.id})`);
          assert.equal((await qr()).reference, code.reference, "Billing and QR ownership agree");
        }
        await assert.rejects(linkSquareCustomerIdentity(id, "UNRELATEDSQUAREIDENTITY"), /not been replaced/);
        assert.equal((await db.select().from(customers).where(eq(customers.id, id)))[0].squareCustomerId, identity.id);
      }
    }
    for (const committed of [true, false]) {
      const id = committed ? 201 : 202;
      const email = `identity-timeout-${id}@fixture.test`;
      await db.insert(customers).values({ id, name: encrypt("Timeout Fixture"), email: encrypt(email),
        emailHash: hashEmail(email), emailVerified: true, passwordHash: "fixture" });
      let remote: SquareTillCustomer | undefined, attempts = 0;
      const provider: IdentityProvider = {
        find: async () => remote ? [remote] : [], get: async () => remote!,
        create: async () => {
          attempts++;
          if (committed) remote = { id: `SQUARETIMEOUT${id}`, email_address: email, version: 1 };
          throw new Error("lost response");
        },
      };
      if (committed) {
        const linked = await ensureSquareCustomerIdentity(id, {}, provider);
        assert.equal((await ensureSquareCustomerIdentity(id, {}, provider)).id, linked.id);
      } else {
        for (let i = 0; i < 2; i++) await assert.rejects(ensureSquareCustomerIdentity(id, {}, provider), /not confirmed/);
      }
      assert.equal(attempts, 1, "Enrollment/signup retries never resend uncertain identity creation");
    }
  } finally { await pool.end(); }
});
