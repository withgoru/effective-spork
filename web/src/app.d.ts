declare global {
  namespace App {
    // 평가 화면의 history 항목. 없으면 처음 화면이다.
    interface PageState {
      evaluationId?: string;
    }
  }
}
export {};
