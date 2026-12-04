// Service worker: shows chart alert notifications pushed by the server, even with the app closed.
self.addEventListener("push", (event) => {
  let data = { title: "Aether alert", body: "", url: "/chart" };
  try {
    data = { ...data, ...event.data.json() };
  } catch {
    if (event.data) data.body = event.data.text();
  }
  event.waitUntil(self.registration.showNotification(data.title, { body: data.body, data: { url: data.url }, tag: "aether-alert" }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/chart";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
      for (const w of wins) if (w.url.includes("/chart") && "focus" in w) return w.navigate(url).then((c) => c && c.focus());
      return self.clients.openWindow(url);
    })
  );
});
