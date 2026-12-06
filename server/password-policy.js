const commonPasswords = new Set([
  'password',
  'password1234',
  '12345678',
  '123456789',
  'qwerty1234',
  'letmein1234',
  'admin1234',
  'iloveyou1234',
]);

export const utf8Bytes = value => Buffer.byteLength(value, 'utf8');
export const characterCount = value => Array.from(value).length;

export function passwordPolicyError(username, password) {
  if (characterCount(password) < 8) return '비밀번호를 8자 이상 입력해 주세요.';
  if (utf8Bytes(password) > 72) return '비밀번호를 더 짧게 입력해 주세요.';
  if (username && password.toLowerCase() === username.toLowerCase()) {
    return '아이디와 다른 비밀번호를 입력해 주세요.';
  }
  if (commonPasswords.has(password.toLowerCase())) {
    return '쉽게 추측할 수 있는 비밀번호는 사용할 수 없습니다. 다른 비밀번호를 입력해 주세요.';
  }
  return null;
}
