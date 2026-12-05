/**
 * Persistent live basket for the kiosk menu screen.
 * Draft only: nothing is ordered until submitted through checkout.
 */
import React from "react";
import { View, Text, StyleSheet, Pressable, ScrollView } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useCart } from "@/contexts/CartContext";
import Colors from "@/constants/colors";

function formatPrice(pence: number) {
  return `£${(pence / 100).toFixed(2)}`;
}

interface KioskBasketProps {
  onCheckout: () => void;
  onInteract?: () => void;
  compact?: boolean;
  sideWidth?: number;
}

export function KioskBasket({ onCheckout, onInteract, compact, sideWidth = 380 }: KioskBasketProps) {
  const { items, removeItem, updateQuantity, totalPrice, totalItems } = useCart();
  const empty = items.length === 0;

  return (
    <View testID="kiosk-basket" style={[styles.root, compact ? styles.rootCompact : [styles.rootSide, { width: sideWidth, flexShrink: 0 }]]}>
      <View style={styles.head}>
        <Text style={styles.title}>Your basket</Text>
        <Text style={styles.count}>
          {totalItems} {totalItems === 1 ? "item" : "items"}
        </Text>
      </View>

      <ScrollView style={styles.list} contentContainerStyle={empty ? styles.emptyWrap : { paddingVertical: 4 }}>
        {empty ? (
          <View style={styles.empty}>
            <Ionicons name="basket-outline" size={compact ? 32 : 48} color="rgba(212,168,67,0.55)" />
            <Text style={styles.emptyTitle}>Ready when you are</Text>
            <Text style={styles.emptySub}>Tap any item to add it here. Nothing is ordered until you check out.</Text>
          </View>
        ) : (
          items.map((item) => {
            const modTotal = item.modifiers?.reduce((s, m) => s + m.price, 0) ?? 0;
            const unit = item.price + modTotal;
            return (
              <View key={item.cartKey} testID={`basket-line-${item.cartKey}`} style={styles.line}>
                <View style={styles.lineTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.lineName} numberOfLines={2}>{item.name}</Text>
                    <Text style={styles.lineUnit}>{formatPrice(item.price)} each</Text>
                    {item.modifiers?.map((m) => (
                      <Text key={m.catalogObjectId} style={styles.lineMod} numberOfLines={1}>
                        + {m.name}{m.price > 0 ? `  ${formatPrice(m.price)}` : ""}
                      </Text>
                    ))}
                  </View>
                  <Text style={styles.linePrice}>{formatPrice(unit * item.quantity)}</Text>
                </View>
                <View style={styles.lineActions}>
                  <View style={styles.qtyBox}>
                    <Pressable
                      testID={`basket-decrease-${item.cartKey}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Decrease ${item.name} quantity`}
                      onPress={() => { onInteract?.(); updateQuantity(item.cartKey, -1); }}
                      style={({ pressed }) => [styles.qtyBtn, pressed && { opacity: 0.7 }]}
                    >
                      <Ionicons name="remove" size={22} color={Colors.brand.white} />
                    </Pressable>
                    <Text testID={`basket-quantity-${item.cartKey}`} accessibilityLabel={`Quantity ${item.quantity}`} style={styles.qtyText}>
                      {item.quantity}
                    </Text>
                    <Pressable
                      testID={`basket-increase-${item.cartKey}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Increase ${item.name} quantity`}
                      onPress={() => { onInteract?.(); updateQuantity(item.cartKey, 1); }}
                      style={({ pressed }) => [styles.qtyBtn, pressed && { opacity: 0.7 }]}
                    >
                      <Ionicons name="add" size={22} color={Colors.brand.white} />
                    </Pressable>
                  </View>
                  <Pressable
                    testID={`basket-remove-${item.cartKey}`}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${item.name} from basket`}
                    onPress={() => { onInteract?.(); removeItem(item.cartKey); }}
                    style={({ pressed }) => [styles.removeBtn, pressed && { opacity: 0.7 }]}
                  >
                    <Ionicons name="trash-outline" size={18} color={Colors.brand.red} />
                    {(compact || sideWidth >= 330) && <Text style={styles.removeText}>Remove</Text>}
                  </Pressable>
                </View>
              </View>
            );
          })
        )}
      </ScrollView>

      <View style={styles.footer}>
        <View style={styles.totalRow}>
          <Text style={styles.totalLabel}>Total</Text>
          <Text testID="basket-total" style={styles.totalValue}>{formatPrice(totalPrice)}</Text>
        </View>
        <Pressable
          testID="kiosk-checkout-open"
          accessibilityRole="button"
          accessibilityLabel={empty ? "Checkout, basket is empty" : `Checkout, ${totalItems} items, ${formatPrice(totalPrice)}`}
          accessibilityState={{ disabled: empty }}
          disabled={empty}
          onPress={() => { onInteract?.(); onCheckout(); }}
          style={({ pressed }) => [styles.checkout, empty && styles.checkoutDisabled, pressed && !empty && { opacity: 0.85 }]}
        >
          <Text style={[styles.checkoutText, empty && { color: "rgba(255,255,255,0.45)" }]}>Checkout</Text>
          <Ionicons name="arrow-forward" size={22} color={empty ? "rgba(255,255,255,0.45)" : "#fff"} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { backgroundColor: "rgba(19,39,66,0.92)" },
  rootSide: { width: 380, borderLeftWidth: 1, borderLeftColor: "rgba(255,255,255,0.1)" },
  rootCompact: { height: 300, borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.1)" },
  head: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", paddingHorizontal: 18, paddingTop: 16, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: "rgba(255,255,255,0.08)" },
  title: { fontSize: 20, fontWeight: "800", color: Colors.brand.white },
  count: { fontSize: 14, fontWeight: "600", color: Colors.brand.gold },
  list: { flex: 1 },
  emptyWrap: { flexGrow: 1, justifyContent: "center" },
  empty: { alignItems: "center", paddingHorizontal: 24, paddingVertical: 16, gap: 8 },
  emptyTitle: { fontSize: 18, fontWeight: "700", color: Colors.brand.white },
  emptySub: { fontSize: 14, lineHeight: 20, color: "rgba(255,255,255,0.55)", textAlign: "center" },
  line: { paddingHorizontal: 18, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: "rgba(255,255,255,0.07)", gap: 10 },
  lineTop: { flexDirection: "row", gap: 10 },
  lineName: { fontSize: 16, fontWeight: "700", color: Colors.brand.white },
  lineUnit: { fontSize: 13, color: "rgba(255,255,255,0.5)", marginTop: 2 },
  lineMod: { fontSize: 13, color: "rgba(255,255,255,0.7)", marginTop: 2 },
  linePrice: { fontSize: 17, fontWeight: "800", color: Colors.brand.gold },
  lineActions: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  qtyBox: { flexDirection: "row", alignItems: "center", gap: 10 },
  qtyBtn: { width: 48, height: 48, borderRadius: 24, backgroundColor: "rgba(255,255,255,0.08)", borderWidth: 1, borderColor: "rgba(255,255,255,0.14)", alignItems: "center", justifyContent: "center" },
  qtyText: { fontSize: 18, fontWeight: "800", color: Colors.brand.white, minWidth: 28, textAlign: "center" },
  removeBtn: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 48, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: "rgba(223,49,49,0.4)", backgroundColor: "rgba(223,49,49,0.1)" },
  removeText: { fontSize: 15, fontWeight: "700", color: "#F07A7A" },
  footer: { padding: 16, gap: 12, borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.1)", backgroundColor: "rgba(10,22,40,0.6)" },
  totalRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  totalLabel: { fontSize: 18, fontWeight: "700", color: Colors.brand.white },
  totalValue: { fontSize: 26, fontWeight: "800", color: Colors.brand.gold },
  checkout: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, minHeight: 64, borderRadius: 16, backgroundColor: Colors.brand.blue },
  checkoutDisabled: { backgroundColor: "rgba(255,255,255,0.08)" },
  checkoutText: { fontSize: 22, fontWeight: "800", color: "#fff" },
});
