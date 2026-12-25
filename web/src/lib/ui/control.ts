import type { Attachment } from 'svelte/attachments';

/** 입력칸 세 가지(input, textarea, select)의 공통 모양. user-invalid는 고치거나 보내 본 뒤에만 걸린다 */
export const controlClass =
	'border-input bg-background min-h-12 w-full min-w-0 rounded-lg border px-3 text-base outline-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:border-2 user-invalid:border-destructive user-invalid:border-2';

export type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

/** 틀릴 수 있는 칸인지. 그런 칸에만 오류 문장 자리를 둔다 */
export const constrained = (p: { required?: unknown; pattern?: unknown; min?: unknown; type?: unknown }) =>
	!!p.required || !!p.pattern || p.min != null || ['email', 'date', 'time', 'datetime-local'].includes(p.type as string);

function message(el: Control): string {
	const v = el.validity;
	if (v.customError) return el.validationMessage;
	if (v.valueMissing) return el instanceof HTMLSelectElement ? '골라 주세요.' : '필수 항목입니다. 적어 주세요.';
	if (v.typeMismatch && el.type === 'email') return '이메일 형식으로 적어 주세요. 예: name@example.com';
	if (v.patternMismatch) return el.value.trim() ? '형식에 맞게 적어 주세요.' : '빈칸만 적을 수는 없습니다.';
	// 시각 칸의 max는 네 자리 연도까지다
	if (v.rangeOverflow && el.type === 'datetime-local') return '날짜를 읽을 수 없습니다. 연도를 네 자리로 적어 주세요.';
	if (v.badInput) return '끝까지 적거나 골라 주세요.';
	return el.validationMessage;
}

// 누르는 중에 문장이 생기면 아래 버튼이 밀려 눌림이 사라진다. 손을 뗀 뒤에 그린다.
let pressed = false;
if (typeof window !== 'undefined') {
	addEventListener('pointerdown', () => (pressed = true), true);
	for (const type of ['pointerup', 'pointercancel']) addEventListener(type, () => (pressed = false), true);
}
function later(task: () => void) {
	if (!pressed) return void setTimeout(task);
	const done = () => {
		removeEventListener('pointerup', done, true);
		removeEventListener('pointercancel', done, true);
		setTimeout(task);
	};
	addEventListener('pointerup', done, true);
	addEventListener('pointercancel', done, true);
}

/**
 * :user-invalid에 맞춰 오류 문장을 알린다(validate-input-after-interaction 지침). 저장해 둔 값을 채운 것만으로는 걸리지 않는다.
 * 코드가 값을 직접 넣었으면 'recheck' 이벤트를 보내 다시 보게 한다.
 */
export const validity =
	(report: (problem: string) => void): Attachment<Control> =>
	(el) => {
		let shown = false;
		const sync = () => {
			const problem = el.matches(':user-invalid') ? message(el) : '';
			shown = !!problem;
			report(problem);
		};
		const commit = () => later(sync);
		const edit = () => shown && later(sync);
		const reset = () => later(sync);
		const { form } = el;
		el.addEventListener('blur', commit);
		el.addEventListener('change', commit);
		el.addEventListener('input', edit);
		el.addEventListener('recheck', edit);
		el.addEventListener('invalid', sync);
		form?.addEventListener('reset', reset);
		return () => {
			el.removeEventListener('blur', commit);
			el.removeEventListener('change', commit);
			el.removeEventListener('input', edit);
			el.removeEventListener('recheck', edit);
			el.removeEventListener('invalid', sync);
			form?.removeEventListener('reset', reset);
		};
	};

/**
 * 보낸 뒤 비운 칸이 '필수' 오류로 보이지 않게 한다. reset은 고른 항목도 처음으로 돌리므로 select 값은 다시 넣는다.
 * 비운 상태를 화면에 반영한 뒤(tick)에 부른다.
 */
export function clearValidation(form: HTMLFormElement | null | undefined) {
	if (!form) return;
	const chosen = [...form.querySelectorAll('select')].map((s) => [s, s.value] as const);
	form.reset();
	for (const [select, value] of chosen) select.value = value;
}
