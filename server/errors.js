export class AppError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
export const bad = (message='입력한 내용을 확인해 주세요.') => new AppError(400, 'BAD_INPUT', message);
const missingLabels = { '지원서': '지원서를', '모집글': '모집글을', '스터디': '스터디를', '작업': '작업을' };
export const missing = (what='요청하신 정보를') => new AppError(404, 'NOT_FOUND', `${missingLabels[what] || what} 찾을 수 없습니다.`);
export const forbidden = (message='이 기능을 이용할 수 없습니다.') => new AppError(403, 'FORBIDDEN', message);
export const conflict = (message='요청을 완료할 수 없습니다. 현재 상태를 확인해 주세요.') => new AppError(409, 'CONFLICT', message);
