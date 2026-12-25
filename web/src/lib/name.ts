/** 서비스 이름. 정식 이름은 아직 정하지 않았다. */
export const SERVICE_NAME = '열차 서비스 모니터링';

/** 서버가 없는 공개 빌드는 시험판이라고 밝힌다 */
export const APP_TITLE = typeof __SYNC__ !== 'undefined' && __SYNC__ ? SERVICE_NAME : `${SERVICE_NAME} 시험판`;
