// 지어낸 내용으로 그린 시험용 영수증. 실제 코레일톡 영수증의 모양과 다르며, 실제 정확도는 확인한 적이 없다.
export async function syntheticReceipt(browser) {
  const page = await browser.newPage({ viewport: { width: 540, height: 760 }, deviceScaleFactor: 2 });
  await page.setContent(`<meta charset="utf-8"><body style="margin:32px;font:26px/2 sans-serif;background:#fff;color:#111">
    <b>시험용 가짜 영수증</b><hr>
    <div>이용일자 2026년 03월 07일</div>
    <div>서울 → 부산</div>
    <div>05:13 → 07:50</div>
    <div>KTX 열차번호 101</div>
    <div>5호차 3A 어른 1매</div><hr>
    <div>발행일시 2026.03.01 21:44</div>`);
  const image = await page.screenshot();
  await page.close();
  return { name: 'receipt.png', mimeType: 'image/png', buffer: image };
}
