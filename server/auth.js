import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { bad, AppError } from './errors.js';
import { characterCount, passwordPolicyError, utf8Bytes } from './password-policy.js';
export function createAuth(db,secret) {
  const publicUser=(u)=>({id:u.id,username:u.username,displayName:u.display_name});
  return {
    signup(input) {
      const username=String(input?.username||'').trim(),displayName=String(input?.displayName||'').trim(),password=String(input?.password||'');
      if(!/^[a-zA-Z0-9_]{3,30}$/.test(username))throw bad('아이디는 3~30자로 입력해 주세요. 영문, 숫자, 밑줄(_)만 사용할 수 있습니다.');
      if(!displayName)throw bad('이름을 입력해 주세요.');
      if(characterCount(displayName)>40||utf8Bytes(displayName)>120)throw bad('이름은 40자 이내로 입력해 주세요.');
      const passwordError=passwordPolicyError(username,password);
      if(passwordError)throw bad(passwordError);
      try {const r=db.prepare('INSERT INTO users(username,display_name,password_hash) VALUES(?,?,?)').run(username,displayName,bcrypt.hashSync(password,12));return publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(Number(r.lastInsertRowid)));}
      catch(e){if(String(e.message).includes('UNIQUE'))throw new AppError(409,'USERNAME_TAKEN','이미 사용 중인 아이디입니다. 다른 아이디를 입력해 주세요.');throw e;}
    },
    login(input) {
      const username=String(input?.username||''),password=String(input?.password||''),u=db.prepare('SELECT * FROM users WHERE username=?').get(username);
      if(utf8Bytes(password)>72||!u||!bcrypt.compareSync(password,u.password_hash))throw new AppError(401,'INVALID_CREDENTIALS','아이디 또는 비밀번호를 확인해 주세요.');
      return {accessToken:jwt.sign({},secret,{algorithm:'HS256',subject:String(u.id),issuer:'studyboard',audience:'studyboard-users',expiresIn:'2h'}),user:publicUser(u)};
    },
    middleware(req,res,next) {
      const h=req.get('Authorization')||'';if(!h.startsWith('Bearer '))return next(new AppError(401,'TOKEN_REQUIRED','로그인 후 이용해 주세요.'));
      try {const p=jwt.verify(h.slice(7),secret,{algorithms:['HS256'],issuer:'studyboard',audience:'studyboard-users'});const u=db.prepare('SELECT * FROM users WHERE id=?').get(Number(p.sub));if(!u)throw Error('missing');req.user=publicUser(u);}
      catch {return next(new AppError(401,'INVALID_TOKEN','로그인 정보가 만료되었습니다. 다시 로그인해 주세요.'));}
      next();
    }
  };
}
