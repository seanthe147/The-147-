import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { memberScannerReference, createMemberScanSession } from "./member-scanner.ts";

test("scanner preserves reference case and accepts ordinary keyboard suffixes", () => {
  for (const suffix of ["", "\r", "\n", "\r\n", "\t"]) {
    assert.equal(memberScannerReference(`147-AbC_def-123${suffix}`), "147-AbC_def-123");
  }
});

test("scanner matches the lookup's 8–64 character contract without truncating", () => {
  for (const raw of ["", "abc", "a".repeat(65), "member qr code", "https://example.test/member",
    "147-ABC123\n147-DEF456", "147-ABC\u0000123", null, undefined, 12345678]) {
    assert.equal(memberScannerReference(raw), null);
  }
  assert.equal(memberScannerReference("a".repeat(8)), "a".repeat(8));
  assert.equal(memberScannerReference("a".repeat(64)), "a".repeat(64));
});

test("scanner accepts once across text-suffix, Enter and button events", () => {
  const received = [];
  const session = createMemberScanSession(value => received.push(value));
  session.open();
  assert.equal(session.submit("147-ABC123\r\n"), "accepted");
  assert.equal(session.submit("147-ABC123"), "ignored");
  assert.equal(session.submit("147-XYZ789"), "ignored");
  assert.deepEqual(received, ["147-ABC123"]);
});

test("invalid input does not consume the scan session", () => {
  const received = [];
  const session = createMemberScanSession(value => received.push(value));
  session.open();
  assert.equal(session.submit("bad"), "invalid");
  assert.equal(session.submit("147-ABC123"), "accepted");
  assert.deepEqual(received, ["147-ABC123"]);
});

test("closed and unmounted sessions ignore late input; a fresh opening accepts again", () => {
  const received = [];
  const session = createMemberScanSession(value => received.push(value));
  assert.equal(session.submit("147-ABC123"), "ignored");
  session.open();
  session.close();
  assert.equal(session.submit("147-ABC123"), "ignored");
  session.open();
  assert.equal(session.submit("147-XYZ789"), "accepted");
  session.close();
  session.open();
  assert.equal(session.submit("147-ABC123"), "accepted");
  assert.deepEqual(received, ["147-XYZ789", "147-ABC123"]);
});

test("scanner gates reentrant callbacks before starting a member lookup", () => {
  let calls = 0;
  const session = createMemberScanSession(() => {
    calls++;
    assert.equal(session.submit("147-ABC123"), "ignored");
  });
  session.open();
  session.submit("147-ABC123");
  assert.equal(calls, 1);
});

test("member scanner never imports or launches a camera and uses core text input only", () => {
  const source = readFileSync(new URL("../components/KioskMemberQrScanner.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(source, /expo-camera|CameraView|useCameraPermissions|requestPermission/);
  assert.match(source, /showSoftInputOnFocus=\{false\}/);
  assert.match(source, /onSubmitEditing=/);
  assert.match(source, /session\.close\(\)/);
  assert.match(source, /secureTextEntry/);
  assert.match(source, /\{IS_TRIAL &&/);
});
