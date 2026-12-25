# 평가자·관리자 화면 시안

> 옛 시안입니다. 갱신하지 않으며 지금 앱(`web/`)과 다릅니다.

동작하지 않는 데이터(서버·OCR 없음, 새로고침하면 초기화)로 만든 화면 시안입니다. Svelte 5, shadcn-svelte, Iconoir.

```bash
npm install
npm run build   # dist/evaluator/index.html, dist/admin/admin.html
```

## 적용한 Modern Web Guidance

accessibility, forms, dialog, navigation-drawer, respect-os-text-scale, form-factor-adaptation, color, dark-mode, dark-mode-toggle, typography, css, slider, brand-consistent-forms

## 디자인

실제 앱 `web/`과 같은 모양입니다. 흰색/거의 검정 바탕, 상자 대신 가는 구분선, 코레일 파랑은 고른 것과 으뜸 동작에만 씁니다(대시보드 차트의 자료 색은 예외). `src/app.css` 위쪽은 `web/src/app.css`를 옮긴 것이고 `lib/components/ui`는 `web/src/lib/ui`를 따릅니다. 글꼴 SUIT(OFL-1.1)는 빌드한 HTML 안에 담기며 라이선스 고지도 함께 들어갑니다.

모든 화면 머리글의 버튼으로 밝게/어둡게를 바꿉니다. 시스템까지 고르는 곳은 평가자는 메뉴(로그인 전에는 화면 아래), 관리자는 각 화면 아래입니다. 로그인하면 머리글 아래에 이름·역할과 로그아웃이 있습니다. 관리자 화면은 어두운 머리글과 역할 이름표로 구분하고, 운영자는 노란 띠·이름표와 "운영자 전용" 표시가 더해집니다.

## 지침과 다르거나 판단이 들어간 부분

- 아이콘: icons 지침의 CSS 마스크 방식 대신 장식용 인라인 SVG(`aria-hidden`)를 썼습니다.
- 평가: 사용자 댓글에 따라 slider 지침의 네이티브 range를 씁니다(왼쪽 매우미흡 → 오른쪽 매우우수). 점검불가는 별도 checkbox입니다. "선택 전" 표시와 글자 눌러 고르기는 지침에 없는 추가입니다. 모양과 조작은 `web/`의 평가 문항과 같습니다.
- `word-break: keep-all`(한글 줄바꿈)은 지침에 없는 선택입니다.
- shadcn-svelte 버튼·입력의 고정 높이를 최소 높이 48px로 바꿨습니다.

## 관리자 화면

`admin.html` → `src/admin/`. 추가로 적용한 지침: navbar, responsive-table, sortable-table. 좁은 화면에서는 표를 가로로 밀어 봅니다(sortable-table 지침). responsive-table의 카드 전환은 쓰지 않았습니다.

대시보드 차트는 라이브러리 없이 HTML·CSS로 그립니다. 등급 분포의 색은 색각 이상 구분 검사(dataviz validate_palette)로 확인했고, 차트마다 "표로 보기"가 있습니다. 평가 데이터는 고정 난수로 만든 가짜입니다.

설문 편집기(`Surveys`, `Editor`, `QuestionCard`, `QuestionView`, `reorder.js`)는 구글 폼처럼 문항을 최종 모양으로 보여주고, 누른 카드만 그 자리에서 고칩니다. 적용 지침: forms, dialog, accessibility, drag-and-drop, tabs. 저장·배포는 시안이라 새로고침하면 사라집니다.

관리자 시안의 로그인(`admin/Login`)에서는 보는 사람이 관리자·운영자를 고릅니다(시안 전용). 계정 등록, 접속 코드 발급, 기기 로그아웃, 강제 보관, 확정·불인정 해제는 운영자에게만 보입니다. 로그아웃하면 그 계정의 기기 내용을 지웁니다. 평가자가 제출한 평가는 서버 사본으로 남아 다시 로그인하면 보이고, 제출 확인창의 "통신이 끊긴 상태로 제출"(시안 전용)로 '제출 대기'를 만들어 볼 수 있습니다. 원격 로그아웃 확인창은 휴대폰 내용 삭제와 오프라인 한계를 알리며, 평가자 시안과 내용을 주고받지는 않습니다. 데이터는 가짜입니다.

평가자 시안은 로그인 화면(`Login`)에서 시작합니다. 시안 코드는 123456이고, 단계·이메일·로그인 상태는 `localStorage`에 남습니다. 메일은 보내지 않습니다. 적용 지침: autofill-sign-in-form, sms-otp-form, forms.

일반 설문 응답(`screens/Surveys`)과 문의(`screens/Inquiries`, `admin/Inquiries`, 공용 `Thread`)는 가짜 데이터입니다. 익명 설문 초안은 `localStorage`에만 남습니다.

설문 결과(`Results`)는 가짜 응답입니다. 익명 설문은 마감 전이거나 5건 미만이면 내용을 숨깁니다.
