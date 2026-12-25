// 빌드(prerender) 때만 돈다. 글꼴은 CSS를 읽은 뒤에야 요청되므로 미리 받게 한다(#117).
export const handle = ({ event, resolve }) => resolve(event, { preload: ({ type }) => type === 'js' || type === 'css' || type === 'font' });
