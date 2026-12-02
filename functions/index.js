/**
 * 트럭왔다 — Firebase Cloud Functions
 *
 * autoCloseExpiredTrucks
 *   매 10분마다 실행 → closeTime이 지난 트럭을 자동으로 isOpen: false 처리
 *   사장님이 영업 끄는 걸 깜빡해도 자동으로 마감됨
 *   (keepOpen: true 문서는 제외)
 */

const { onSchedule } = require("firebase-functions/v2/scheduler");
const { onRequest } = require("firebase-functions/v2/https");
const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore, Timestamp } = require("firebase-admin/firestore");
const { createLoginHandler } = require("./kakaoLogin");

initializeApp();

/**
 * kakaoLogin — 카카오 토큰을 확인하고, 승인된 사장님/관리자에게만 Firebase 로그인 토큰 발급
 *   KAKAO_APP_ID 환경변수(functions/.env)가 있으면 카카오 앱 ID까지 검증한다.
 */
exports.kakaoLogin = onRequest(
  {
    region: "asia-northeast3",
    cors: ["https://truckwassda.vercel.app"],
    maxInstances: 10,
  },
  async (req, res) => {
    if (req.method !== "POST") {
      res.status(405).json({ error: "method_not_allowed" });
      return;
    }
    try {
      const handle = createLoginHandler({
        fetchFn: fetch,
        db: getFirestore(),
        auth: getAuth(),
        now: () => Timestamp.now(),
        appId: process.env.KAKAO_APP_ID || "",
      });
      const out = await handle(req.body);
      res.status(out.code).json(out.json);
    } catch (e) {
      console.error("kakaoLogin 오류:", e && e.message);
      res.status(500).json({ error: "server_error" });
    }
  }
);

exports.autoCloseExpiredTrucks = onSchedule(
  {
    schedule: "every 10 minutes",
    timeZone: "Asia/Seoul",
    region: "asia-northeast3", // 서울 리전
  },
  async () => {
    const db = getFirestore();

    // isOpen: true 인 트럭만 조회
    const snap = await db
      .collection("trucks")
      .where("isOpen", "==", true)
      .get();

    if (snap.empty) {
      console.log("영업 중인 트럭 없음 — 종료");
      return;
    }

    const now = new Date();
    const KST_OFFSET = 9 * 60 * 60 * 1000; // UTC+9
    const nowKST = new Date(now.getTime() + KST_OFFSET);

    const batch = db.batch();
    let closeCount = 0;

    snap.forEach((doc) => {
      const data = doc.data();

      // keepOpen: true 인 트럭은 자동 마감 제외 (데모/테스트 트럭용)
      if (data.keepOpen === true) return;

      // closeTime 없으면 건너뜀
      if (!data.closeTime) return;

      // openUntil 타임스탬프가 있으면 우선 사용 (더 정확)
      if (data.openUntil) {
        const until =
          data.openUntil instanceof Timestamp
            ? data.openUntil.toDate()
            : new Date(data.openUntil);
        if (now >= until) {
          batch.update(doc.ref, {
            isOpen: false,
            updatedAt: Timestamp.now(),
            autoClosedAt: Timestamp.now(),
            autoCloseReason: "openUntil_expired",
          });
          closeCount++;
          console.log(`자동 마감 (openUntil): ${data.name || doc.id}`);
        }
        return;
      }

      // openUntil 없으면 closeTime 문자열("HH:MM") 파싱
      const parts = String(data.closeTime).split(":");
      if (parts.length < 2) return;

      const closeH = parseInt(parts[0], 10);
      const closeM = parseInt(parts[1], 10);
      if (isNaN(closeH) || isNaN(closeM)) return;

      // updatedAt 기준으로 "영업 시작한 날" 계산
      let baseDate;
      if (data.updatedAt) {
        const updated =
          data.updatedAt instanceof Timestamp
            ? data.updatedAt.toDate()
            : new Date(data.updatedAt);
        baseDate = new Date(updated.getTime() + KST_OFFSET);
      } else {
        baseDate = nowKST;
      }

      // 영업 시작 날짜에 closeTime 적용
      const closeDate = new Date(
        Date.UTC(
          baseDate.getUTCFullYear(),
          baseDate.getUTCMonth(),
          baseDate.getUTCDate(),
          closeH - 9, // KST → UTC
          closeM
        )
      );

      // 종료시각이 시작시각보다 작으면 → 자정 넘긴 야간 영업 (다음날)
      if (closeDate < (data.updatedAt instanceof Timestamp ? data.updatedAt.toDate() : now)) {
        closeDate.setUTCDate(closeDate.getUTCDate() + 1);
      }

      // 종료 시각 + 30분 여유 (손님 마지막 주문 고려)
      const closeWithGrace = new Date(closeDate.getTime() + 30 * 60 * 1000);

      if (now >= closeWithGrace) {
        batch.update(doc.ref, {
          isOpen: false,
          updatedAt: Timestamp.now(),
          autoClosedAt: Timestamp.now(),
          autoCloseReason: "closeTime_expired",
        });
        closeCount++;
        console.log(`자동 마감 (closeTime): ${data.name || doc.id}, 설정 종료: ${data.closeTime}`);
      }
    });

    if (closeCount > 0) {
      await batch.commit();
      console.log(`총 ${closeCount}개 트럭 자동 마감 완료`);
    } else {
      console.log("마감 대상 트럭 없음");
    }
  }
);
