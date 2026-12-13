// firebase-messaging-sw.js
// 반드시 루트(/)에 위치해야 해요 (netlify 폴더 최상단)

importScripts("https://www.gstatic.com/firebasejs/10.7.1/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/10.7.1/firebase-messaging-compat.js");

firebase.initializeApp({
  apiKey:            "AIzaSyCq3WJYnqD5W7kGU_oEWA7RnNEldEHL5lE",
  authDomain:        "truckwassda.firebaseapp.com",
  projectId:         "truckwassda",
  storageBucket:     "truckwassda.firebasestorage.app",
  messagingSenderId: "720152408169",
  appId:             "1:720152408169:web:8ef4f53c5e0838670572f8"
});

const messaging = firebase.messaging();

// 백그라운드 메시지 수신 (앱 닫혀 있거나 다른 탭일 때)
messaging.onBackgroundMessage(payload => {
  const { title, body } = payload.notification || {};
  const truckId = payload.data?.truckId || "";

  self.registration.showNotification(title || "🚚 찜한 트럭 알림", {
    body:               body || "찜한 트럭이 영업을 시작했어요!",
    icon:               "/icon-192.png",
    badge:              "/icon-192.png",
    tag:                "truck-" + truckId,
    requireInteraction: true,
    vibrate:            [200, 100, 200],
    data:               { truckId },
    actions: [
      { action: "view",    title: "지도에서 보기 🗺️" },
      { action: "dismiss", title: "닫기" }
    ]
  });
});

// 알림 클릭 처리
self.addEventListener("notificationclick", event => {
  event.notification.close();
  if (event.action === "dismiss") return;

  const truckId = event.notification.data?.truckId;
  /* 존재하는 손님 앱 주소(/map)만 열고, truckId 는 안전한 문자만 허용 */
  const safeId = typeof truckId === "string" && /^[A-Za-z0-9_\-]{1,128}$/.test(truckId) ? truckId : "";
  const url = safeId ? "/map?truck=" + encodeURIComponent(safeId) : "/map";

  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
      for (const client of list) {
        if (client.url.includes(self.location.origin) && "focus" in client) {
          client.focus();
          client.navigate(url);
          return;
        }
      }
      return clients.openWindow(url);
    })
  );
});
