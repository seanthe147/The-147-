/** Match the existing member-lookup contract; never infer eligibility locally. */
export function memberScannerReference(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const reference = raw.trim();
  return /^[A-Za-z0-9_-]{8,64}$/.test(reference) ? reference : null;
}

/** One lookup per explicitly opened scanner screen, including duplicate Enter events. */
export function createMemberScanSession(onScan: (reference: string) => void) {
  let active = false;
  return {
    open() { active = true; },
    close() { active = false; },
    submit(raw: unknown): "accepted" | "invalid" | "ignored" {
      if (!active) return "ignored";
      const reference = memberScannerReference(raw);
      if (!reference) return "invalid";
      active = false;
      onScan(reference);
      return "accepted";
    },
  };
}
