// 지어낸 내용으로 그린 시험용 영수증. 실제 코레일톡 영수증의 모양과 다르며, 실제 정확도는 확인한 적이 없다.
export async function syntheticReceipt(browser) {
  const page = await browser.newPage({ viewport: { width: 540, height: 760 }, deviceScaleFactor: 2 });
  await page.setContent(`<meta charset="utf-8"><body style="margin:32px;font:26px/2 sans-serif;background:#fff;color:#111">
    <!-- 화면 캡처 위쪽의 시계. 출발 시각으로 읽으면 안 된다 -->
    <div>9:41</div>
    <b>시험용 가짜 영수증</b><hr>
    <div>이용일자 2026년 11월 14일</div>
    <div>서울 → 부산</div>
    <div>10:00 → 12:40</div>
    <div>KTX 열차번호 101</div>
    <div>5호차 3A 어른 1매</div><hr>
    <div>발행일시 2026.11.01 21:44</div>`);
  const image = await page.screenshot();
  await page.close();
  return { name: 'receipt.png', mimeType: 'image/png', buffer: image };
}
