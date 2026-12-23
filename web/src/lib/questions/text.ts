import type { Attachment } from 'svelte/attachments';

/**
 * textarea·input에 저장된 글을 채운다. value가 아니라 defaultValue만 바꾸므로,
 * 사용자가 한 번이라도 입력한 칸은 브라우저가 건드리지 않는다(한글 조합 보호).
 * 늦게 도착한 저장값은 아직 손대지 않은 칸에만 나타난다.
 */
export const savedText =
  (text: string | undefined): Attachment<HTMLTextAreaElement | HTMLInputElement> =>
  (node) => {
    node.defaultValue = text ?? '';
  };
