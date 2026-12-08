import React, { useState, useMemo } from "react";
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  Pressable,
  TextInput,
  Modal,
  Platform,
  Alert,
  ActivityIndicator,
  Switch,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/query-client";
import { useStaffAuth } from "@/contexts/StaffAuthContext";
import Colors from "@/constants/colors";
import { useColors } from "@/hooks/useColors";

interface KioskStatus {
  kioskOpen: boolean;
  kioskPaused: boolean;
  kioskClosedReason: "paused" | "outside_hours" | null;
  kioskClosedMessage: string | null;
  kioskOpensAt: string | null;
  kioskClosesAt: string | null;
  venueHoursToday: string | null;
  scheduleSummary: string;
}

interface KioskOrder {
  id: number;
  ticketNumber: number | null;
  customerName: string;
  tableNote: string | null;
  totalPence: number;
  status: string;
  paymentMethod: string;
  isTest: boolean;
  discountPercent: number | null;
  discountLabel: string | null;
  createdAt: string;
  items: Array<{ name: string; quantity: number; price: number; modifiers?: string[] }>;
  actions: Array<{ id: number; staffUsername: string; action: string; reason: string | null; createdAt: string }>;
}

interface KioskAuditEntry {
  id: number;
  staffUsername: string;
  action: string;
  orderId: number | null;
  details: string | null;
  createdAt: string;
}

interface KioskOverview {
  status: KioskStatus;
  activeTerminal: "square" | "teya" | "test" | "none";
  kioskDealsEnabled: boolean;
  orders: KioskOrder[];
  auditLog: KioskAuditEntry[];
}

function formatUkDateTime(iso: string): string {
  try {
    const d = new Date(iso);
    const date = d.toLocaleDateString("en-GB", {
      timeZone: "Europe/London",
      day: "numeric",
      month: "short",
      year: "numeric",
    });
    const time = d.toLocaleTimeString("en-GB", {
      timeZone: "Europe/London",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).toLowerCase().replace(" ", "");
    return `${date}, ${time}`;
  } catch {
    return iso;
  }
}

function formatActionLabel(action: string): { label: string; color: string } {
  switch (action) {
    case "pause_kiosk": return { label: "Paused Kiosk", color: "#DC2626" };
    case "resume_kiosk": return { label: "Resumed Kiosk", color: "#059669" };
    case "switch_terminal": return { label: "Terminal Changed", color: "#2563EB" };
    case "toggle_kiosk_deals": return { label: "Kiosk Offers", color: "#7C3AED" };
    case "cancel_order": return { label: "Cancelled Order", color: "#D97706" };
    case "refund_order": return { label: "Refunded Order", color: "#DC2626" };
    case "cancel_refund_order": return { label: "Cancelled & Refunded", color: "#DC2626" };
    case "mark_paid": return { label: "Marked Paid", color: "#059669" };
    default: return { label: action.replace(/_/g, " "), color: "#475569" };
  }
}

function statusPillColor(status: string): { bg: string; fg: string } {
  switch (status) {
    case "paid":
    case "completed":
    case "delivered":
    case "collected":
      return { bg: "#DCFCE7", fg: "#166534" };
    case "pending":
    case "preparing":
    case "ready":
      return { bg: "#FEF3C7", fg: "#92400E" };
    case "cancelled":
    case "refunded":
      return { bg: "#FEE2E2", fg: "#991B1B" };
    default:
      return { bg: "#E2E8F0", fg: "#334155" };
  }
}

export default function AdminKioskScreen() {
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const { isManager, username } = useStaffAuth();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<"controls" | "orders" | "audit">("controls");
  const [pauseBusy, setPauseBusy] = useState(false);
  const [terminalBusy, setTerminalBusy] = useState<string | null>(null);
  const [dealsBusy, setDealsBusy] = useState(false);
  const [orderBusyId, setOrderBusyId] = useState<number | null>(null);

  // Cancel / refund modal state
  const [actionModal, setActionModal] = useState<{
    order: KioskOrder;
    mode: "cancel" | "refund";
  } | null>(null);
  const [authPin, setAuthPin] = useState("");
  const [actionReason, setActionReason] = useState("");
  const [actionSubmitting, setActionSubmitting] = useState(false);
  const [actionError, setActionError] = useState("");

  const { data, isLoading, isRefetching, refetch } = useQuery<KioskOverview>({
    queryKey: ["/api/staff/kiosk/overview"],
    enabled: isManager,
    refetchInterval: 15_000,
  });

  const refreshAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["/api/staff/kiosk/overview"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/staff/active-terminal"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/staff/active-terminal/health"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/ordering-status"] }),
    ]);
  };

  const handleTogglePause = async (nextPaused: boolean) => {
    if (pauseBusy) return;
    setPauseBusy(true);
    try {
      await apiRequest("POST", "/api/staff/kiosk/pause", { paused: nextPaused });
      await refreshAll();
    } catch (err: any) {
      Alert.alert("Could not update kiosk", err?.message || "Please try again");
    } finally {
      setPauseBusy(false);
    }
  };

  const handleSwitchTerminal = async (next: "square" | "teya" | "test" | "none") => {
    if (terminalBusy || data?.activeTerminal === next) return;
    setTerminalBusy(next);
    try {
      await apiRequest("PUT", "/api/staff/active-terminal", { provider: next });
      await refreshAll();
    } catch (err: any) {
      Alert.alert("Could not switch terminal", err?.message || "Please try again");
    } finally {
      setTerminalBusy(null);
    }
  };

  const handleToggleDeals = async (next: boolean) => {
    if (dealsBusy) return;
    setDealsBusy(true);
    try {
      await apiRequest("PUT", "/api/staff/square-deals/settings", { kiosk: next });
      await refreshAll();
    } catch (err: any) {
      Alert.alert("Could not update offers", err?.message || "Please try again");
    } finally {
      setDealsBusy(false);
    }
  };

  const handleMarkPaid = async (order: KioskOrder) => {
    if (orderBusyId) return;
    setOrderBusyId(order.id);
    try {
      await apiRequest("POST", `/api/staff/orders/${order.id}/mark-paid`, {});
      await refreshAll();
    } catch (err: any) {
      Alert.alert("Could not mark paid", err?.message || "Please try again");
    } finally {
      setOrderBusyId(null);
    }
  };

  const submitOrderAction = async () => {
    if (!actionModal || actionSubmitting) return;
    if (username && !authPin.trim()) {
      setActionError("Enter your staff password to authorise this action.");
      return;
    }
    setActionSubmitting(true);
    setActionError("");
    try {
      const endpoint =
        actionModal.mode === "refund"
          ? `/api/staff/orders/${actionModal.order.id}/refund`
          : `/api/staff/orders/${actionModal.order.id}/cancel`;
      await apiRequest("POST", endpoint, {
        pin: authPin.trim() || undefined,
        reason: actionReason.trim() || undefined,
      });
      setActionModal(null);
      setAuthPin("");
      setActionReason("");
      await refreshAll();
    } catch (err: any) {
      setActionError(err?.message || "Action failed. Please check your password and try again.");
    } finally {
      setActionSubmitting(false);
    }
  };

  const statusBadge = useMemo(() => {
    if (!data) return { label: "LOADING", bg: "#E2E8F0", fg: "#475569" };
    if (data.status.kioskPaused) return { label: "PAUSED", bg: "#FEE2E2", fg: "#991B1B" };
    if (!data.status.kioskOpen) return { label: "AUTO-CLOSED", bg: "#FEF3C7", fg: "#92400E" };
    return { label: "LIVE", bg: "#DCFCE7", fg: "#166534" };
  }, [data]);

  if (!isManager) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, paddingTop: insets.top + 24 }]}>
        <Text style={[styles.emptyText, { color: colors.text }]}>Manager access is required for Kiosk Control.</Text>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { paddingTop: insets.top + (Platform.OS === "web" ? 16 : 10), borderBottomColor: colors.border, backgroundColor: colors.surface }]}>
        <Pressable onPress={() => router.back()} style={styles.iconBtn} hitSlop={10}>
          <Ionicons name="arrow-back" size={22} color={colors.text} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={[styles.headerTitle, { color: colors.text }]}>Kiosk Control</Text>
          <Text style={[styles.headerSub, { color: colors.textSecondary }]}>Sunmi kiosk status, orders & manager records</Text>
        </View>
        <View style={[styles.badge, { backgroundColor: statusBadge.bg }]}>
          <Text style={[styles.badgeText, { color: statusBadge.fg }]}>{statusBadge.label}</Text>
        </View>
        <Pressable onPress={() => refetch()} style={styles.iconBtn} hitSlop={10}>
          {isRefetching ? (
            <ActivityIndicator size="small" color={Colors.brand.blue} />
          ) : (
            <Ionicons name="refresh" size={20} color={Colors.brand.blue} />
          )}
        </Pressable>
      </View>

      {/* Tabs */}
      <View style={[styles.tabBar, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        {(
          [
            { key: "controls", label: "Controls", icon: "options-outline" },
            { key: "orders", label: `Orders (${data?.orders.length ?? 0})`, icon: "receipt-outline" },
            { key: "audit", label: "Activity Log", icon: "shield-checkmark-outline" },
          ] as const
        ).map((t) => {
          const active = tab === t.key;
          return (
            <Pressable
              key={t.key}
              onPress={() => setTab(t.key)}
              style={[
                styles.tabBtn,
                active && { borderBottomColor: Colors.brand.blue, borderBottomWidth: 2 },
              ]}
            >
              <Ionicons name={t.icon} size={16} color={active ? Colors.brand.blue : colors.textSecondary} />
              <Text style={[styles.tabText, { color: active ? Colors.brand.blue : colors.textSecondary }]}>
                {t.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {isLoading || !data ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={Colors.brand.blue} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 32 }]}>
          {tab === "controls" && (
            <>
              {/* Pause / Resume Toggle */}
              <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1, paddingRight: 12 }}>
                    <Text style={[styles.cardTitle, { color: colors.text }]}>Pause Kiosk Ordering</Text>
                    <Text style={[styles.cardSub, { color: colors.textSecondary }]}>
                      Turn on to immediately stop kiosk orders without affecting the customer mobile app.
                    </Text>
                  </View>
                  <Switch
                    value={data.status.kioskPaused}
                    disabled={pauseBusy}
                    onValueChange={handleTogglePause}
                    trackColor={{ false: "#CBD5E1", true: "#EF4444" }}
                    thumbColor="#FFFFFF"
                  />
                </View>

                {!data.status.kioskOpen && (
                  <View style={styles.closedNotice}>
                    <Ionicons name="alert-circle" size={18} color="#991B1B" />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.closedNoticeTitle}>
                        Kiosk currently showing: “{data.status.kioskClosedMessage}”
                      </Text>
                      <Text style={styles.closedNoticeSub}>
                        Reason: {data.status.kioskPaused ? "Manually paused by staff" : "Outside automatic kiosk hours"}
                      </Text>
                    </View>
                  </View>
                )}
              </View>

              {/* Automatic Kiosk Schedule */}
              <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <View style={styles.rowBetween}>
                  <Text style={[styles.cardTitle, { color: colors.text }]}>Automatic Kiosk Hours</Text>
                  <Ionicons name="time-outline" size={20} color={Colors.brand.blue} />
                </View>
                <Text style={[styles.cardSub, { color: colors.textSecondary }]}>
                  Automatically opens 1 hour before venue opening time and closes 1 hour before venue closing time (Europe/London).
                </Text>
                <View style={[styles.infoBox, { backgroundColor: colors.background, borderColor: colors.border }]}>
                  <View style={styles.infoRow}>
                    <Text style={[styles.infoLabel, { color: colors.textSecondary }]}>Today’s venue hours</Text>
                    <Text style={[styles.infoValue, { color: colors.text }]}>{data.status.venueHoursToday || "Closed"}</Text>
                  </View>
                  <View style={styles.infoRow}>
                    <Text style={[styles.infoLabel, { color: colors.textSecondary }]}>Today’s kiosk window</Text>
                    <Text style={[styles.infoValue, { color: Colors.brand.blue }]}>
                      {data.status.kioskOpensAt && data.status.kioskClosesAt
                        ? `${data.status.kioskOpensAt} – ${data.status.kioskClosesAt}`
                        : "Closed today"}
                    </Text>
                  </View>
                </View>
              </View>

              {/* Active Card Terminal */}
              <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Text style={[styles.cardTitle, { color: colors.text }]}>Active Card Terminal</Text>
                <Text style={[styles.cardSub, { color: colors.textSecondary }]}>
                  {data.activeTerminal === "test"
                    ? "TEST MODE ACTIVE — Simulated payments only. No card is charged and no ticket is sent to Square or the kitchen KDS."
                    : "Choose which payment terminal receives kiosk checkouts."}
                </Text>
                <View style={styles.segRow}>
                  {(
                    [
                      { value: "square", label: "Square" },
                      { value: "teya", label: "Teya" },
                      { value: "test", label: "Test" },
                      { value: "none", label: "Off" },
                    ] as const
                  ).map((opt) => {
                    const active = data.activeTerminal === opt.value;
                    const accent = opt.value === "test" ? "#D97706" : Colors.brand.blue;
                    return (
                      <Pressable
                        key={opt.value}
                        onPress={() => handleSwitchTerminal(opt.value)}
                        disabled={!!terminalBusy}
                        style={[
                          styles.segBtn,
                          {
                            borderColor: accent,
                            backgroundColor: active ? accent : "transparent",
                          },
                        ]}
                      >
                        {terminalBusy === opt.value ? (
                          <ActivityIndicator size="small" color={active ? "#fff" : accent} />
                        ) : (
                          <Text style={[styles.segText, { color: active ? "#fff" : accent }]}>{opt.label}</Text>
                        )}
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Kiosk Square Deals */}
              <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1, paddingRight: 12 }}>
                    <Text style={[styles.cardTitle, { color: colors.text }]}>Square Offers on Kiosk</Text>
                    <Text style={[styles.cardSub, { color: colors.textSecondary }]}>
                      Auto-apply active Square promotional deals on kiosk orders. Member discounts are unaffected.
                    </Text>
                  </View>
                  <Switch
                    value={data.kioskDealsEnabled}
                    disabled={dealsBusy}
                    onValueChange={handleToggleDeals}
                    trackColor={{ false: "#CBD5E1", true: Colors.brand.blue }}
                    thumbColor="#FFFFFF"
                  />
                </View>
              </View>
            </>
          )}

          {tab === "orders" && (
            <>
              {data.orders.length === 0 ? (
                <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                  <Text style={[styles.emptyText, { color: colors.textSecondary }]}>No kiosk orders yet.</Text>
                </View>
              ) : (
                data.orders.map((order) => {
                  const pill = statusPillColor(order.status);
                  const canMarkPaid = order.status === "pending";
                  const canCancel = order.status !== "cancelled" && order.status !== "refunded";
                  const canRefund = order.status === "paid";
                  return (
                    <View
                      key={order.id}
                      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
                    >
                      <View style={styles.rowBetween}>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <Text style={[styles.orderTicket, { color: colors.text }]}>
                            Ticket #{order.ticketNumber ?? order.id}
                          </Text>
                          {order.isTest && (
                            <View style={[styles.badge, { backgroundColor: "#FEF3C7" }]}>
                              <Text style={[styles.badgeText, { color: "#92400E" }]}>TEST</Text>
                            </View>
                          )}
                          <View style={[styles.badge, { backgroundColor: pill.bg }]}>
                            <Text style={[styles.badgeText, { color: pill.fg }]}>{order.status.toUpperCase()}</Text>
                          </View>
                        </View>
                        <Text style={[styles.orderTotal, { color: colors.text }]}>
                          £{(order.totalPence / 100).toFixed(2)}
                        </Text>
                      </View>

                      <Text style={[styles.orderMeta, { color: colors.textSecondary }]}>
                        {order.customerName} · {order.tableNote || "Counter"} · {formatUkDateTime(order.createdAt)}
                      </Text>

                      {order.items.length > 0 && (
                        <View style={styles.itemsList}>
                          {order.items.map((item, idx) => (
                            <Text key={idx} style={[styles.itemLine, { color: colors.text }]}>
                              {item.quantity}× {item.name}
                              {item.modifiers?.length ? ` (${item.modifiers.join(", ")})` : ""}
                            </Text>
                          ))}
                        </View>
                      )}

                      {order.actions.length > 0 && (
                        <View style={[styles.orderAuditBox, { borderTopColor: colors.border }]}>
                          {order.actions.slice(0, 3).map((a) => (
                            <Text key={a.id} style={[styles.orderAuditLine, { color: colors.textSecondary }]}>
                              • {a.staffUsername} — {a.action}
                              {a.reason ? ` (${a.reason})` : ""} · {formatUkDateTime(a.createdAt)}
                            </Text>
                          ))}
                        </View>
                      )}

                      {(canMarkPaid || canCancel || canRefund) && (
                        <View style={styles.orderActions}>
                          {canMarkPaid && (
                            <Pressable
                              onPress={() => handleMarkPaid(order)}
                              disabled={orderBusyId === order.id}
                              style={[styles.actionBtn, { backgroundColor: "#059669" }]}
                            >
                              {orderBusyId === order.id ? (
                                <ActivityIndicator size="small" color="#fff" />
                              ) : (
                                <Text style={styles.actionBtnText}>Mark Paid</Text>
                              )}
                            </Pressable>
                          )}
                          {canRefund && (
                            <Pressable
                              onPress={() => {
                                setActionError("");
                                setAuthPin("");
                                setActionReason("");
                                setActionModal({ order, mode: "refund" });
                              }}
                              style={[styles.actionBtn, { backgroundColor: "#DC2626" }]}
                            >
                              <Text style={styles.actionBtnText}>Refund</Text>
                            </Pressable>
                          )}
                          {canCancel && (
                            <Pressable
                              onPress={() => {
                                setActionError("");
                                setAuthPin("");
                                setActionReason("");
                                setActionModal({ order, mode: "cancel" });
                              }}
                              style={[styles.actionBtn, { backgroundColor: "#475569" }]}
                            >
                              <Text style={styles.actionBtnText}>
                                {order.status === "paid" ? "Cancel & Refund" : "Cancel"}
                              </Text>
                            </Pressable>
                          )}
                        </View>
                      )}
                    </View>
                  );
                })
              )}
            </>
          )}

          {tab === "audit" && (
            <>
              <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <Text style={[styles.cardTitle, { color: colors.text }]}>Manager Activity Log</Text>
                <Text style={[styles.cardSub, { color: colors.textSecondary }]}>
                  Permanent record of who paused or resumed the kiosk, changed terminals, toggled offers, or cancelled and refunded orders.
                </Text>
              </View>
              {data.auditLog.length === 0 ? (
                <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                  <Text style={[styles.emptyText, { color: colors.textSecondary }]}>No kiosk control activity recorded yet.</Text>
                </View>
              ) : (
                data.auditLog.map((entry) => {
                  const meta = formatActionLabel(entry.action);
                  return (
                    <View
                      key={entry.id}
                      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
                    >
                      <View style={styles.rowBetween}>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                          <View style={[styles.badge, { backgroundColor: `${meta.color}18` }]}>
                            <Text style={[styles.badgeText, { color: meta.color }]}>{meta.label}</Text>
                          </View>
                          <Text style={[styles.auditActor, { color: colors.text }]}>{entry.staffUsername}</Text>
                        </View>
                        <Text style={[styles.auditTime, { color: colors.textSecondary }]}>
                          {formatUkDateTime(entry.createdAt)}
                        </Text>
                      </View>
                      {!!entry.details && (
                        <Text style={[styles.auditDetails, { color: colors.textSecondary }]}>{entry.details}</Text>
                      )}
                    </View>
                  );
                })
              )}
            </>
          )}
        </ScrollView>
      )}

      {/* Cancel / Refund Authorisation Modal */}
      <Modal visible={!!actionModal} transparent animationType="fade" onRequestClose={() => setActionModal(null)}>
        <Pressable style={styles.modalScrim} onPress={() => setActionModal(null)}>
          <Pressable style={[styles.modalCard, { backgroundColor: colors.surface }]} onPress={() => {}}>
            <Text style={[styles.cardTitle, { color: colors.text }]}>
              {actionModal?.mode === "refund" ? "Refund Kiosk Order" : "Cancel Kiosk Order"}
            </Text>
            <Text style={[styles.cardSub, { color: colors.textSecondary, marginTop: 4 }]}>
              Ticket #{actionModal?.order.ticketNumber ?? actionModal?.order.id} · £
              {((actionModal?.order.totalPence ?? 0) / 100).toFixed(2)}
              {actionModal?.order.isTest ? " (Test Order)" : ""}
            </Text>

            <Text style={[styles.inputLabel, { color: colors.text }]}>Reason (recorded in audit log)</Text>
            <TextInput
              value={actionReason}
              onChangeText={setActionReason}
              placeholder="e.g. Customer changed mind / wrong item"
              placeholderTextColor={colors.textSecondary}
              style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.background }]}
            />

            {!!username && (
              <>
                <Text style={[styles.inputLabel, { color: colors.text }]}>Your staff password</Text>
                <TextInput
                  value={authPin}
                  onChangeText={setAuthPin}
                  secureTextEntry
                  placeholder="Enter password to confirm"
                  placeholderTextColor={colors.textSecondary}
                  style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.background }]}
                />
              </>
            )}

            {!!actionError && <Text style={styles.errorText}>{actionError}</Text>}

            <View style={styles.modalBtnRow}>
              <Pressable onPress={() => setActionModal(null)} style={[styles.modalBtn, { borderColor: colors.border, borderWidth: 1 }]}>
                <Text style={{ color: colors.text, fontWeight: "600" }}>Close</Text>
              </Pressable>
              <Pressable
                onPress={submitOrderAction}
                disabled={actionSubmitting}
                style={[styles.modalBtn, { backgroundColor: "#DC2626" }]}
              >
                {actionSubmitting ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text style={{ color: "#fff", fontWeight: "700" }}>
                    {actionModal?.mode === "refund" ? "Confirm Refund" : "Confirm Cancel"}
                  </Text>
                )}
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  iconBtn: { padding: 6 },
  headerTitle: { fontSize: 18, fontWeight: "700" },
  headerSub: { fontSize: 12, marginTop: 1 },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  badgeText: { fontSize: 11, fontWeight: "700", letterSpacing: 0.4 },
  tabBar: { flexDirection: "row", borderBottomWidth: 1 },
  tabBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 12,
  },
  tabText: { fontSize: 13, fontWeight: "600" },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  scroll: { padding: 16, gap: 12 },
  card: { borderWidth: 1, borderRadius: 14, padding: 14, gap: 8 },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  cardTitle: { fontSize: 15, fontWeight: "700" },
  cardSub: { fontSize: 13, lineHeight: 18 },
  closedNotice: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    backgroundColor: "#FEF2F2",
    borderColor: "#FECACA",
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    marginTop: 4,
  },
  closedNoticeTitle: { fontSize: 13, fontWeight: "700", color: "#991B1B" },
  closedNoticeSub: { fontSize: 12, color: "#7F1D1D", marginTop: 2 },
  infoBox: { borderWidth: 1, borderRadius: 10, padding: 10, gap: 6, marginTop: 4 },
  infoRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  infoLabel: { fontSize: 13 },
  infoValue: { fontSize: 13, fontWeight: "700" },
  segRow: { flexDirection: "row", gap: 8, marginTop: 6 },
  segBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  segText: { fontSize: 13, fontWeight: "700" },
  orderTicket: { fontSize: 15, fontWeight: "700" },
  orderTotal: { fontSize: 16, fontWeight: "700" },
  orderMeta: { fontSize: 12 },
  itemsList: { gap: 2, marginTop: 2 },
  itemLine: { fontSize: 13 },
  orderAuditBox: { borderTopWidth: 1, paddingTop: 6, marginTop: 4, gap: 2 },
  orderAuditLine: { fontSize: 11 },
  orderActions: { flexDirection: "row", gap: 8, marginTop: 6, flexWrap: "wrap" },
  actionBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8 },
  actionBtnText: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" },
  auditActor: { fontSize: 13, fontWeight: "700" },
  auditTime: { fontSize: 11 },
  auditDetails: { fontSize: 13, lineHeight: 18 },
  emptyText: { textAlign: "center", fontSize: 14, paddingVertical: 16 },
  modalScrim: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "center",
    padding: 20,
  },
  modalCard: { borderRadius: 16, padding: 18, gap: 8, maxWidth: 460, width: "100%", alignSelf: "center" },
  inputLabel: { fontSize: 13, fontWeight: "600", marginTop: 6 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  errorText: { color: "#DC2626", fontSize: 13, marginTop: 4 },
  modalBtnRow: { flexDirection: "row", gap: 10, marginTop: 12 },
  modalBtn: { flex: 1, paddingVertical: 12, borderRadius: 10, alignItems: "center", justifyContent: "center" },
});
