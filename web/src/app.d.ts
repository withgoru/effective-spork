declare global {
	/** app.html의 인라인 스크립트. 모르는 값은 기본값(시스템, 크게)으로 본다. */
	interface Window {
		applyDisplay(theme: string | null, text: string | null): void;
		storedDisplay(): [string | null, string | null];
	}
  /** vite.config.js가 넣는다. 자체 호스팅한 OCR 파일의 위치(base 아래)와 파일별 크기(바이트) */
  const __OCR__: { dir: string; sizes: Record<string, number> };

  /** KTX_SYNC=1로 빌드했을 때만 true. 서버로 보내는 기능을 켠다. */
  const __SYNC__: boolean;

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
