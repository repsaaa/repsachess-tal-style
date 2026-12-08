/** Trigger a browser-managed service worker update without reloading early. */
export async function inspectPwaUpdate(container, scope, currentRegistration = null, settleMs = 300) {
  if (!container || typeof container.getRegistration !== "function") return { status: "unsupported" };
  try {
    const registration = currentRegistration || await container.getRegistration(scope);
    if (!registration || typeof registration.update !== "function") return { status: "unregistered" };
    let updateFound = Boolean(registration.installing || registration.waiting);
    const onUpdateFound = () => { updateFound = true; };
    registration.addEventListener?.("updatefound", onUpdateFound, { once: true });
    try {
      await registration.update();
      await new Promise((resolve) => setTimeout(resolve, settleMs));
    } finally {
      registration.removeEventListener?.("updatefound", onUpdateFound);
    }
    return { status: updateFound || registration.installing || registration.waiting ? "update-found" : "up-to-date", registration };
  } catch (error) {
    return { status: "unavailable", error };
  }
}
