/**
 * 카카오 로그인 → Firebase 커스텀 토큰 발급 로직
 *
 * 흐름
 *  1) 앱이 카카오 액세스 토큰을 보냄
 *  2) 카카오 서버(/v2/user/me)로 토큰이 진짜인지 확인 → uid = "kakao_<id>"
 *  3) owners/<uid> 의 승인 상태 확인 (처음 가입이면 pending 으로 생성)
 *  4) 승인(approved)된 사장님 또는 관리자에게만 Firebase 토큰 발급
 *
 * 테스트하기 쉽게 fetch / db / auth 를 밖에서 주입받는다.
 */

const ADMIN_ID = "kakao_4894819207"; // 관리자 카카오 ID (앱의 ADMIN_ID 와 동일)

function createLoginHandler({ fetchFn, db, auth, now, appId }) {
  return async function handle(body) {
    const accessToken = body && body.accessToken;
    if (typeof accessToken !== "string" || accessToken.length < 10 || accessToken.length > 600) {
      return { code: 400, json: { error: "bad_request" } };
    }

    // 1) 카카오 토큰 검증
    let me;
    try {
      const r = await fetchFn("https://kapi.kakao.com/v2/user/me", {
        headers: { Authorization: "Bearer " + accessToken },
      });
      me = await r.json();
      if (!r.ok || !me || !me.id) return { code: 401, json: { error: "invalid_token" } };
    } catch (e) {
      return { code: 502, json: { error: "kakao_unreachable" } };
    }

    // (권장) 다른 카카오 앱에서 발급된 토큰 재사용 방지: 앱 ID 확인
    if (appId) {
      try {
        const r = await fetchFn("https://kapi.kakao.com/v1/user/access_token_info", {
          headers: { Authorization: "Bearer " + accessToken },
        });
        const info = await r.json();
        if (!r.ok || String(info.app_id) !== String(appId)) {
          return { code: 401, json: { error: "invalid_token" } };
        }
      } catch (e) {
        return { code: 502, json: { error: "kakao_unreachable" } };
      }
    }

    const uid = "kakao_" + me.id;
    const isAdmin = uid === ADMIN_ID;
    const profile = me.kakao_account && me.kakao_account.profile;
    const nickname = (profile && profile.nickname) || "사장님";
    const avatar = (profile && profile.thumbnail_image_url) || "";

    // 2) 승인 상태 확인 (관리자는 owners 문서 불필요)
    let status = "approved";
    if (!isAdmin) {
      const ref = db.collection("owners").doc(uid);
      const snap = await ref.get();
      if (!snap.exists) {
        await ref.set({
          nickname,
          avatar,
          status: "pending",
          kakaoId: uid,
          createdAt: now(),
        });
        status = "pending";
      } else {
        const s = snap.data().status;
        status = s === "approved" || s === "rejected" ? s : "pending";
      }
    }

    // 3) 승인된 사람(또는 관리자)에게만 토큰 발급
    if (status !== "approved") {
      return { code: 200, json: { status, nickname } };
    }
    const token = await auth.createCustomToken(uid, isAdmin ? { admin: true } : {});
    return { code: 200, json: { status: "approved", admin: isAdmin, token, nickname, avatar } };
  };
}

module.exports = { createLoginHandler, ADMIN_ID };
