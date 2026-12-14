import { describe, it, expect } from 'vitest';
import jwt from 'jsonwebtoken';
import { setup } from './helpers.js';

// helpers.js의 setup()과 같은 비밀키·발급 설정으로 토큰을 직접 만든다.
const claims = sub => ({
  algorithm: 'HS256',
  subject: String(sub),
  issuer: 'studyboard',
  audience: 'studyboard-users',
});
const expiredToken = sub =>
  jwt.sign({ exp: Math.floor(Date.now() / 1000) - 10 }, 'test-secret', claims(sub));
const freshToken = sub => jwt.sign({}, 'test-secret', { ...claims(sub), expiresIn: '2h' });

describe('T03 만료 토큰', () => {
  it('만료된 JWT는 읽기·쓰기 모두 401이고 데이터는 바뀌지 않으며, 만료 전 토큰은 통과한다', async () => {
    const { client, db } = setup();
    const studyCount = () => db.prepare('SELECT COUNT(*) n FROM studies').get().n;
    const before = studyCount();
    const expired = expiredToken(1);

    const read = await client.get('/api/me/studies').set('Authorization', `Bearer ${expired}`);
    const write = await client.post('/api/studies').set('Authorization', `Bearer ${expired}`).send({});
    expect(read.status).toBe(401);
    expect(write.status).toBe(401);
    expect(studyCount()).toBe(before);

    // 대조군: 같은 방식으로 만든 만료 전 토큰은 200 (거절 원인이 만료임을 보여 준다)
    const fresh = await client.get('/api/me/studies').set('Authorization', `Bearer ${freshToken(1)}`);
    expect(fresh.status).toBe(200);
  });
});
