# 보안 강화 배포 가이드 (맥 터미널)

앱(사장님/관리자)은 이미 새 로그인 방식을 지원하고, 함수가 없으면 기존 방식으로 동작합니다.
**순서만 지키면 로그인이 막히는 일이 없습니다. 규칙(3단계)은 반드시 마지막.**

## 0. 준비
- Firebase 콘솔 → 요금제 **Blaze** 확인 (이미 함수가 있으면 보통 Blaze)
- Firebase 콘솔 → **Authentication → 시작하기** 가 안 눌러져 있으면 한 번 눌러주세요
- 최신 코드 받기 + 로그인
```bash
cd ~/truckwassda && git pull
./node_modules/.bin/firebase login
cd functions && npm install && npm test && cd ..
```
`npm test` 에서 `pass 10` 이 나와야 합니다.

## 1. (권장) 카카오 앱 ID 설정
다른 카카오 앱에서 발급된 토큰의 재사용을 막습니다.
카카오 개발자센터 → 내 애플리케이션 → 앱 설정 → 요약 정보의 **앱 ID(숫자)** 를 확인한 뒤:
```bash
echo "KAKAO_APP_ID=여기에숫자" > functions/.env
```
(건너뛰어도 동작합니다. 나중에 추가 가능)

## 2. 함수 배포
```bash
./node_modules/.bin/firebase deploy --only functions
```
배포 후 확인:
1. 사장님 앱 / 관리자 앱에 카카오로 로그인
2. Firebase 콘솔 → Authentication → Users 에 `kakao_...` 사용자가 생기면 **새 로그인 성공**

문제 해결
- 로그에서 `signBlob` / `Permission denied` → Google Cloud 콘솔 → IAM → 함수 실행 서비스 계정(`...-compute@developer.gserviceaccount.com`)에 **서비스 계정 토큰 생성자** 역할 추가
- `firebase functions:log --only kakaoLogin` 로 로그 확인

## 3. 규칙 배포 (마지막!)
2단계에서 사장님·관리자 로그인이 확인된 뒤에만.
```bash
cp firestore.rules firestore.rules.old
cp firestore.rules.secure firestore.rules
./node_modules/.bin/firebase deploy --only firestore:rules
```
**문제가 생기면 즉시 되돌리기**
```bash
cp firestore.rules.old firestore.rules
./node_modules/.bin/firebase deploy --only firestore:rules
```

## 4. 잠겼는지 확인
(1) 로그인 없이 남의 트럭 수정 시도 → `PERMISSION_DENIED`(403) 이어야 정상
```bash
curl -s -X PATCH "https://firestore.googleapis.com/v1/projects/truckwassda/databases/(default)/documents/trucks/test_altam_116?updateMask.fieldPaths=name&key=AIzaSyCq3WJYnqD5W7kGU_oEWA7RnNEldEHL5lE" -H "Content-Type: application/json" -d '{"fields":{"name":{"stringValue":"테스트"}}}' | head -c 300
```
(2) 앱 동작: 손님 앱에 트럭 표시 / 사장님 앱 저장·사진 / 관리자 앱 승인·취소 / 손님 앱 찜(하트)

## 5. 입금 계좌 기능 켜기
`foodtruck-owner-kakao.html`, `foodtruck-customer-map.html` 의 `SHOW_BANK = false` → `true`

## 참고
- 맥 스크립트(`update_info.js` 등)는 firebase 로그인(소유자 권한)으로 실행되어 규칙과 무관하게 동작합니다.
- 규칙은 에뮬레이터로 시험하지 못했습니다. 콘솔 → Firestore → 규칙 → **규칙 플레이그라운드** 로 확인하면 더 안전합니다.
- 승인을 취소하면 규칙이 owners 문서를 매번 확인하므로 즉시 쓰기가 막힙니다.
- 남는 약점: 방문 통계 숫자 조작 가능, 손님 `users` 문서는 로그인 없이 쓰므로 크기·필드만 제한. 추가로 Google Cloud 콘솔에서 API 키를 `truckwassda.vercel.app` 에서만 쓰도록 제한 권장.

---

## 추가 보강 (콘솔에서 하는 것 · 규칙 배포와 별개로 꼭 하세요)

1. **Firebase API 키 제한** — Google Cloud 콘솔 → API 및 서비스 → 사용자 인증 정보 → 브라우저 키 → "HTTP 리퍼러"에 `truckwassda.vercel.app/*` (+쓰는 도메인)만 허용.
2. **카카오 개발자 콘솔** — 플랫폼 > Web 사이트 도메인에 실제 도메인만 등록. REST API 키(주소변환용)는 가능하면 "IP/도메인 제한" 걸기. 클라이언트 시크릿은 사용 안 함.
3. **Firebase App Check (선택)** — reCAPTCHA Enterprise 등록 후 Firestore를 "적용(Enforce)". 사이트 밖(스크립트/AI)에서 직접 DB 호출을 막아 줌.
4. **규칙 배포가 핵심** — 현재 `firestore.rules` 는 `owners`·`stats`·`online` 이 누구나 쓰기 가능이라, 링크만 알아도 DB를 바꿀 수 있습니다. 위 "규칙 배포" 절차로 `firestore.rules.secure` 를 반영해야 실제로 막힙니다.
5. 앱 코드는 DB에서 읽은 글(트럭 이름·공지·메뉴 등)을 화면에 넣기 전에 항상 정리(escape)하고, 이미지 주소도 data URL/https만 허용합니다.
