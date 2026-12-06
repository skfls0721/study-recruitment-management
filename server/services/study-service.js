import { bad, conflict, forbidden, missing } from '../errors.js';
import { kstDate } from '../kst-date.js';
const STUDY_TRANSITIONS = {RECRUITING:['CLOSED','CANCELLED'],CLOSED:['ACTIVE'],ACTIVE:['FINISHED'],FINISHED:[],CANCELLED:[]};
const TASK_NEXT = {todo:'doing',doing:'done',done:null};
const validDate = (value) => { if(!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false; const d=new Date(`${value}T00:00:00.000Z`); return !Number.isNaN(d.valueOf()) && d.toISOString().slice(0,10)===value; };
export function createStudyService(repo) {
  const db=repo.db;
  const tx=(fn)=>{db.exec('BEGIN IMMEDIATE');try{const value=fn();db.exec('COMMIT');return value;}catch(e){try{db.exec('ROLLBACK')}catch{}throw e;}};
  const owner=(user,study)=>{if(study.owner_id!==user.id)throw forbidden();};
  const member=(user,studyId)=>{const s=repo.study(studyId);if(!s||(s.owner_id!==user.id&&!repo.isMember(studyId,user.id)))throw forbidden();};
  const withdrawApplication=(user,a)=>{if(!a)throw missing('지원서');if(a.user_id!==user.id)throw forbidden();const s=repo.study(a.study_id);if(a.status!=='APPROVED'||['FINISHED','CANCELLED'].includes(s.status))throw conflict('종료 전 승인된 멤버만 탈퇴할 수 있습니다.');db.prepare("UPDATE applications SET status='WITHDRAWN',updated_at=CURRENT_TIMESTAMP WHERE id=?").run(a.id);db.prepare('UPDATE tasks SET assignee_id=NULL WHERE study_id=? AND assignee_id=?').run(s.id,user.id);db.prepare('DELETE FROM study_members WHERE study_id=? AND user_id=?').run(s.id,user.id);return repo.application(a.id);};
  return {
    createStudy(user,input) {
      const title=String(input?.title||'').trim(), description=String(input?.description||'').trim(), capacity=Number(input?.capacity), deadline=String(input?.deadline||'');
      if(!title||Array.from(title).length>100||Buffer.byteLength(title,'utf8')>300||description.length>1000||!Number.isSafeInteger(capacity)||capacity<1||capacity>100||!validDate(deadline)||deadline<kstDate())throw bad('입력한 내용을 확인해 주세요. 제목은 100자 이내, 소개는 1,000자 이내로 작성하고 정원은 1명부터 100명까지 설정해 주세요. 모집 마감일은 오늘 또는 이후 날짜로 선택해 주세요.');
      const r=db.prepare('INSERT INTO studies(owner_id,title,description,capacity,deadline) VALUES(?,?,?,?,?)').run(user.id,title,description,capacity,deadline);
      return repo.study(Number(r.lastInsertRowid));
    },
    updateStudy(user,id,input) { const before=repo.study(id);if(!before)throw missing('모집글');owner(user,before);repo.closeExpiredStudy(id);return tx(()=>{
      const s=repo.study(id);if(!s)throw missing('모집글');owner(user,s);
      if(s.status!=='RECRUITING')throw conflict('모집 중인 글만 수정할 수 있습니다.');
      const title=String(input?.title||'').trim(),description=String(input?.description||'').trim(),capacity=Number(input?.capacity),deadline=String(input?.deadline||'');
      if(!title||Array.from(title).length>100||Buffer.byteLength(title,'utf8')>300||description.length>1000||!Number.isSafeInteger(capacity)||capacity<1||capacity>100||!validDate(deadline)||deadline<kstDate())throw bad('입력한 내용을 확인해 주세요. 제목은 100자 이내, 소개는 1,000자 이내로 작성하고 정원은 1명부터 100명까지 설정해 주세요. 모집 마감일은 오늘 또는 이후 날짜로 선택해 주세요.');
      if(capacity<repo.memberCount(id))throw conflict('현재 승인된 멤버 수보다 정원을 작게 설정할 수 없습니다.');
      db.prepare('UPDATE studies SET title=?,description=?,capacity=?,deadline=? WHERE id=?').run(title,description,capacity,deadline,id);
      return repo.study(id);
    });},
    apply(user,studyId,input={}) { const before=repo.study(studyId);if(!before)throw missing('모집글');if(before.owner_id===user.id)throw forbidden();repo.closeExpiredStudy(studyId);return tx(()=>{
      const s=repo.study(studyId);if(!s)throw missing('모집글');if(s.status!=='RECRUITING'||s.deadline < kstDate())throw conflict('모집이 마감되어 새로 지원할 수 없습니다.');
      const message=String(input?.message||'').trim();if(message.length>500)throw bad('지원 메시지는 500자 이내로 입력해 주세요.');
      const previous=repo.applicationForUserStudy(studyId,user.id);
      if(previous){if(previous.status!=='CANCELLED')throw conflict('이미 지원한 스터디입니다.');db.prepare("UPDATE applications SET status='PENDING',message=?,decided_by=NULL,decided_at=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='CANCELLED'").run(message,previous.id);return repo.application(previous.id);}
      try {const r=db.prepare("INSERT INTO applications(study_id,user_id,status,message) VALUES(?,?,'PENDING',?)").run(studyId,user.id,message);return repo.application(Number(r.lastInsertRowid));}
      catch(e){if(String(e.message).includes('UNIQUE'))throw conflict('이미 지원한 스터디입니다.');throw e;}
    });},
    decide(user,applicationId,decision) { const before=repo.application(applicationId);if(!before)throw missing('지원서');owner(user,repo.study(before.study_id));repo.closeExpiredStudy(before.study_id);return tx(()=>{
      const a=repo.application(applicationId);if(!a)throw missing('지원서');const s=repo.study(a.study_id);owner(user,s);
      if(a.status!=='PENDING')throw conflict('아직 처리되지 않은 지원만 승인하거나 거절할 수 있습니다.');
      if(decision==='approve') {if(s.status!=='RECRUITING')throw conflict(s.close_reason==='FULL'?'정원이 모두 찼습니다. 더 이상 승인할 수 없습니다.':s.close_reason==='DEADLINE'?'모집 기간이 끝나 승인을 처리할 수 없습니다.':'모집이 마감되어 승인을 처리할 수 없습니다.');if(s.deadline<kstDate())throw conflict('모집 기간이 끝나 승인을 처리할 수 없습니다.');if(repo.memberCount(s.id)>=s.capacity)throw conflict('정원이 모두 찼습니다. 더 이상 승인할 수 없습니다.');db.prepare("UPDATE applications SET status='APPROVED',decided_by=?,decided_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='PENDING'").run(user.id,a.id);db.prepare('INSERT INTO study_members(study_id,user_id) VALUES(?,?)').run(s.id,a.user_id);if(repo.memberCount(s.id)>=s.capacity){db.prepare("UPDATE studies SET status='CLOSED',close_reason='FULL' WHERE id=? AND status='RECRUITING'").run(s.id);db.prepare("UPDATE applications SET status='REJECTED',decided_by=?,decided_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE study_id=? AND status='PENDING'").run(user.id,s.id);}}
      else db.prepare("UPDATE applications SET status='REJECTED',decided_by=?,decided_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='PENDING'").run(user.id,a.id);
      return repo.application(a.id);
    });},
    cancelApplication(user,id) {const a=repo.application(id);if(!a)throw missing('지원서');if(a.user_id!==user.id)throw forbidden();repo.closeExpiredStudy(a.study_id);if(a.status!=='PENDING')throw conflict('아직 처리되지 않은 지원만 취소할 수 있습니다.');const s=repo.study(a.study_id);if(s.status!=='RECRUITING'||s.deadline<kstDate())throw conflict('모집 기간이 끝나 지원을 취소할 수 없습니다.');db.prepare("UPDATE applications SET status='CANCELLED',decided_by=NULL,decided_at=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=?").run(id);return repo.application(id);},
    withdraw(user,id) {return tx(()=>withdrawApplication(user,repo.application(id)));},
    leaveStudy(user,studyId) {return tx(()=>{if(!repo.study(studyId))throw missing('스터디');return withdrawApplication(user,repo.applicationForUserStudy(studyId,user.id));});},
    changeStudyStatus(user,id,status) {const before=repo.study(id);if(!before)throw missing('모집글');owner(user,before);repo.closeExpiredStudy(id);return tx(()=>{const s=repo.study(id);if(!STUDY_TRANSITIONS[s.status]?.includes(status))throw conflict('지금은 요청하신 단계로 바꿀 수 없습니다.');if(status==='CANCELLED'&&repo.memberCount(id)>0)throw conflict('승인된 멤버가 있어 모집을 취소할 수 없습니다.');if(status==='ACTIVE'&&repo.memberCount(id)<1)throw conflict('스터디를 시작하려면 승인된 멤버가 한 명 이상 필요합니다.');if(status==='CANCELLED'||status==='ACTIVE')db.prepare("UPDATE applications SET status='REJECTED',decided_by=?,decided_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE study_id=? AND status='PENDING'").run(user.id,id);db.prepare("UPDATE studies SET status=?,close_reason=CASE WHEN ?='CLOSED' THEN 'MANUAL' WHEN ?='CANCELLED' THEN NULL ELSE close_reason END WHERE id=?").run(status,status,status,id);return repo.study(id);});},
    deleteStudy(user,id) {return tx(()=>{const s=repo.study(id);if(!s)throw missing('모집글');owner(user,s);const activity=db.prepare('SELECT (SELECT COUNT(*) FROM applications WHERE study_id=?) +(SELECT COUNT(*) FROM study_members WHERE study_id=?) AS n').get(id,id).n;if(activity)throw conflict('지원 기록이나 참여 이력이 있는 모집글은 삭제할 수 없습니다. 모집을 취소하거나 종료해 이력을 보관해 주세요.');db.prepare('DELETE FROM studies WHERE id=?').run(id);return {deleted:true};});},
    createTask(user,studyId,input) {const s=repo.study(studyId);if(!s)throw missing('스터디');member(user,studyId);if(s.status!=='ACTIVE')throw conflict('스터디가 시작된 뒤 작업을 등록할 수 있습니다.');const title=String(input?.title||'').trim(),description=String(input?.description||'').trim(),assigneeId=Number(input?.assigneeId||user.id),due=input?.dueDate||null;if(assigneeId!==user.id&&user.id!==s.owner_id)throw forbidden();if(!title||Array.from(title).length>120||Buffer.byteLength(title,'utf8')>360||description.length>1000||(assigneeId!==s.owner_id&&!repo.isMember(studyId,assigneeId))||(due&&!validDate(due)))throw bad('입력한 내용을 확인해 주세요. 작업 제목은 120자 이내, 설명은 1,000자 이내로 작성하고 담당자와 마감일도 확인해 주세요.');const r=db.prepare("INSERT INTO tasks(study_id,title,description,assignee_id,due_date) VALUES(?,?,?,?,?)").run(studyId,title,description,assigneeId,due);return repo.task(Number(r.lastInsertRowid));},
    updateTask(user,id,status) {const t=repo.task(id);if(!t)throw missing('작업');const s=repo.study(t.study_id);member(user,s.id);if(user.id!==t.assignee_id&&user.id!==s.owner_id)throw forbidden();if(s.status!=='ACTIVE')throw conflict('스터디가 진행 중일 때만 작업 상태를 바꿀 수 있습니다.');if(TASK_NEXT[t.status]!==status)throw conflict('작업은 할 일, 진행 중, 완료 순서로만 변경할 수 있습니다.');db.prepare('UPDATE tasks SET status=? WHERE id=?').run(status,id);return repo.task(id);},
    deleteTask(user,id) {const t=repo.task(id);if(!t)throw missing('작업');member(user,t.study_id);const s=repo.study(t.study_id);if(s.status!=='ACTIVE')throw conflict('스터디 진행 중에만 작업을 삭제하거나 보관할 수 있습니다.');if(t.status==='todo')db.prepare('DELETE FROM tasks WHERE id=?').run(id);else db.prepare('UPDATE tasks SET archived=1 WHERE id=?').run(id);return {deleted:t.status==='todo',archived:t.status!=='todo'};},
    progress(studyId) {if(!repo.study(studyId))throw missing('스터디');const row=db.prepare("SELECT COUNT(*) total,SUM(CASE WHEN status='done' THEN 1 ELSE 0 END) done FROM tasks WHERE study_id=?").get(studyId);return {studyId,total:row.total,done:row.done||0,percentage:row.total?Math.round((row.done/row.total)*100):0};}
  };
}
