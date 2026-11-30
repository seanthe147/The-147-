const status = document.querySelector("#status");
async function show(response) {
  if (!response.ok) throw new Error(`Test server returned ${response.status}`);
  const state = await response.json();
  document.querySelector("#scenario").value = state.scenario;
  document.querySelector("#provider").value = state.provider;
  status.textContent = `SIMULATION ONLY\nMenu: ${state.menuSource === "live" ? "Live public menu (read only)" : "Sample menu"}\nScenario: ${state.scenario}\nTerminal response: ${state.provider}\nSimulated checkouts: ${state.orderCount}\nLive payments: disabled`;
}
async function apply(reset) {
  try {
    await show(await fetch("/kiosk-trial/api/control", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scenario: document.querySelector("#scenario").value,
        provider: document.querySelector("#provider").value, reset,
      }),
    }));
  } catch (error) { status.textContent = error.message; }
}
document.querySelector("#apply").onclick = () => apply(false);
document.querySelector("#reset").onclick = () => apply(true);
fetch("/kiosk-trial/api/healthz").then(show).catch(error => { status.textContent = error.message; });
