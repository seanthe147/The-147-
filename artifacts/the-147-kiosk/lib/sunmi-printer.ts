import { NativeModules, Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { KioskReceipt } from "@workspace/api-client-react";
import { formatReceipt } from "./receipt-format";

type Printer = {
  getStatus(): Promise<{ ready: boolean; code: number; message: string }>;
  printReceipt(text: string): Promise<void>;
};
const nativePrinter = (): Printer => {
  if (Platform.OS !== "android") throw new Error("Built-in printing is available only on the Sunmi Android kiosk. Use the receipt preview here.");
  const printer = NativeModules.The147SunmiPrinter as Printer | undefined;
  if (!printer) throw new Error("This APK does not include Sunmi printing. Install the new printer-enabled APK first.");
  return printer;
};

export const supportsSunmiPrinting = () => Platform.OS === "android" && !!NativeModules.The147SunmiPrinter;
const MARKER_KEY = "kiosk.lastReceiptPrintAttempt";
let busy = false;

export async function printSunmiReceipt(receipt: KioskReceipt, copy: boolean): Promise<"printed" | "already-attempted"> {
  if (busy) throw new Error("A receipt is already printing. Please wait.");
  busy = true;
  try {
    const printer = nativePrinter();
    const reference = `${receipt.simulated ? "test" : "paid"}:${receipt.orderId}:${receipt.createdAt}`;
    if (!copy && await AsyncStorage.getItem(MARKER_KEY) === reference) return "already-attempted";
    const status = await printer.getStatus();
    if (!status.ready) throw new Error(status.message);
    const text = formatReceipt(receipt, copy);
    // Persist BEFORE submitting, not afterwards: an app restart or a lost
    // callback must not automatically print a second receipt.
    await AsyncStorage.setItem(MARKER_KEY, reference);
    await printer.printReceipt(text);
    return "printed";
  } finally { busy = false; }
}
