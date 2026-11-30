package uk.co.the147.sunmi

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.os.Handler
import android.os.Looper
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.*
import com.facebook.react.uimanager.ViewManager
import com.sunmi.peripheral.printer.InnerPrinterCallback
import com.sunmi.peripheral.printer.InnerPrinterManager
import com.sunmi.peripheral.printer.InnerResultCallback
import com.sunmi.peripheral.printer.SunmiPrinterService
import java.util.concurrent.atomic.AtomicBoolean

class The147SunmiPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> = listOf(The147SunmiModule(context))
  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}

class The147SunmiModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "The147SunmiPrinter"
  private val handler = Handler(Looper.getMainLooper())
  @Volatile private var service: SunmiPrinterService? = null
  @Volatile private var binding = false
  private val busy = AtomicBoolean(false)
  private val connection = object : InnerPrinterCallback() {
    override fun onConnected(printer: SunmiPrinterService) { service = printer; binding = false }
    override fun onDisconnected() { service = null; binding = false }
  }

  private fun connect(promise: Promise, releaseBusyOnFailure: Boolean = false, action: (SunmiPrinterService) -> Unit) {
    handler.post {
      try {
        if (service == null && !binding) {
          binding = InnerPrinterManager.getInstance().bindService(context, connection)
          if (!binding) throw IllegalStateException("Built-in Sunmi printer service was not found")
        }
        val start = android.os.SystemClock.elapsedRealtime()
        val poll = object : Runnable {
          override fun run() {
            val printer = service
            if (printer != null) action(printer)
            else if (android.os.SystemClock.elapsedRealtime() - start >= 5000) {
              if (releaseBusyOnFailure) busy.set(false)
              promise.reject("E_UNAVAILABLE", "Sunmi printer did not connect. Check the printer service on this device.")
            } else handler.postDelayed(this, 100)
          }
        }
        poll.run()
      } catch (error: Exception) {
        binding = false
        if (releaseBusyOnFailure) busy.set(false)
        promise.reject("E_UNAVAILABLE", "Built-in Sunmi printer is unavailable.", error)
      }
    }
  }

  private fun statusMessage(code: Int): String = when (code) {
    1 -> "Printer ready"
    2 -> "Printer is preparing. Please wait."
    3 -> "Printer communication error. Please ask staff."
    4 -> "Printer is out of paper. Ask staff to replace the roll."
    5 -> "Printer is too hot. Please wait for it to cool."
    6 -> "Printer cover is open. Please close it."
    7 -> "Printer cutter error. Please ask staff."
    9 -> "Printer cannot detect the paper mark. Please ask staff."
    505 -> "No built-in printer detected."
    else -> "Printer unavailable (status $code). Please ask staff."
  }

  @ReactMethod
  fun getStatus(promise: Promise) {
    connect(promise) { printer ->
      try {
        val code = printer.updatePrinterState()
        val result = Arguments.createMap()
        result.putBoolean("ready", code == 1)
        result.putInt("code", code)
        result.putString("message", statusMessage(code))
        promise.resolve(result)
      } catch (error: Exception) { promise.reject("E_STATUS", "Could not read printer status.", error) }
    }
  }

  // Render characters as pixels so pound signs and item names are independent
  // of the printer's active code page. 384px fits both 58mm and 80mm mechanisms.
  private fun render(text: String): Bitmap {
    require(text.length in 1..20000) { "Receipt is too large" }
    val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      color = Color.BLACK
      textSize = 24f
      typeface = Typeface.MONOSPACE
    }
    val lines = mutableListOf<String>()
    for (raw in text.split("\n")) {
      var rest = raw.replace(Regex("[\\p{Cntrl}&&[^\\n]]"), " ")
      if (rest.isEmpty()) lines.add("")
      while (rest.isNotEmpty()) {
        val count = paint.breakText(rest, true, 368f, null).coerceAtLeast(1)
        lines.add(rest.take(count))
        rest = rest.drop(count)
      }
    }
    require(lines.size <= 450) { "Receipt is too long" }
    val bitmap = Bitmap.createBitmap(384, (lines.size * 30 + 20).coerceAtLeast(50), Bitmap.Config.RGB_565)
    val canvas = Canvas(bitmap)
    canvas.drawColor(Color.WHITE)
    lines.forEachIndexed { index, line -> canvas.drawText(line, 8f, (index * 30 + 27).toFloat(), paint) }
    return bitmap
  }

  @ReactMethod
  fun printReceipt(text: String, promise: Promise) {
    if (!busy.compareAndSet(false, true)) {
      promise.reject("E_BUSY", "A receipt is already printing.")
      return
    }
    connect(promise, true) { printer ->
      val settled = AtomicBoolean(false)
      var bitmap: Bitmap? = null
      val finish: (Boolean, String, String) -> Unit = { success, code, message ->
        handler.post {
          if (settled.compareAndSet(false, true)) {
            try { printer.exitPrinterBuffer(false) } catch (_: Exception) {}
            busy.set(false)
            bitmap?.recycle()
            if (success) promise.resolve(null) else promise.reject(code, message)
          }
        }
      }
      try {
        val status = printer.updatePrinterState()
        if (status != 1) {
          busy.set(false)
          promise.reject("E_PRINTER_$status", statusMessage(status))
        } else {
          bitmap = render(text)
          printer.enterPrinterBuffer(true)
          printer.setAlignment(0, null)
          printer.printBitmap(bitmap, null)
          printer.lineWrap(4, null)
          printer.commitPrinterBufferWithCallback(object : InnerResultCallback() {
            // onRunResult only acknowledges command submission, NOT physical printing.
            override fun onRunResult(success: Boolean) {
              if (!success) finish(false, "E_PRINT_UNKNOWN", "Printer rejected the job. Check whether paper printed before reprinting.")
            }
            override fun onReturnString(result: String?) {}
            override fun onRaiseException(code: Int, message: String?) {
              finish(false, "E_PRINT_UNKNOWN", "Printer error ($code). Check paper and cover before reprinting.")
            }
            override fun onPrintResult(code: Int, message: String?) {
              finish(code == 0, "E_PRINT_UNKNOWN", "Receipt did not finish printing. Check paper and cover before reprinting.")
            }
          })
          handler.postDelayed({
            finish(false, "E_PRINT_UNKNOWN", "No print confirmation received. Check whether a receipt printed before reprinting.")
          }, 30000)
        }
      } catch (error: Exception) {
        finish(false, "E_PRINT_UNKNOWN", "Could not confirm printing. Check the printer before reprinting; payment is not affected.")
      }
    }
  }

  override fun invalidate() {
    try { InnerPrinterManager.getInstance().unBindService(context, connection) } catch (_: Exception) {}
    service = null
    super.invalidate()
  }
}
