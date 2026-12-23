declare global {
  /** vite.config.js가 넣는다. 자체 호스팅한 OCR 파일의 위치(base 아래)와 파일별 크기(바이트) */
  const __OCR__: { dir: string; sizes: Record<string, number> };

  namespace App {
    // 평가 화면의 history 항목. 없으면 처음 화면이다.
    interface PageState {
      evaluationId?: string;
      /** 평가의 검수 화면 */
      review?: boolean;
    }
  }
}
export {};
