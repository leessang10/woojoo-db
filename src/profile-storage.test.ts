import { describe, it, expect } from 'vitest';
import { safeProfile } from './profile-storage';
import { queryOrigin } from './query-origin';

describe('saved profiles',()=>{
  it('persists credential preferences without persisting the password',()=>{
    const p=safeProfile({id:'remember',name:'DB',engine:'mysql',host:'db.example',port:3306,database:'app',username:'user',password:'do-not-save',rememberPassword:true});
    expect(p).toMatchObject({rememberPassword:true,password:''});
    expect(JSON.stringify(p)).not.toContain('do-not-save');
    expect(safeProfile({...p,rememberPassword:'true'})).toMatchObject({rememberPassword:false});
  });
  it('whitelists connection fields and removes credentials',()=>{
    const p=safeProfile({id:'a',name:'Local',engine:'sqlite',host:'',port:0,database:'db.sqlite',username:'',password:'secret',token:'secret',readOnly:true});
    expect(p?.password).toBe('');expect(p).not.toHaveProperty('token');expect(p?.readOnly).toBe(true);
  });
  it('rejects malformed profiles',()=>{expect(safeProfile({id:'a'})).toBeNull();});
  it('keeps SSH tunnel settings but never its secrets',()=>{
    const p=safeProfile({id:'t',name:'DB',engine:'mysql',host:'10.0.0.5',port:3306,database:'app',username:'u',sshEnabled:true,sshHost:'bastion',sshPort:2222,sshUser:'me',sshAuth:'key',sshKeyPath:'C:/id_ed25519',sshHostKey:'SHA256:abc',sshPassword:'ssh-secret',sshPassphrase:'key-secret'});
    expect(p).toMatchObject({sshEnabled:true,sshHost:'bastion',sshPort:2222,sshUser:'me',sshAuth:'key',sshKeyPath:'C:/id_ed25519',sshHostKey:'SHA256:abc'});
    expect(JSON.stringify(p)).not.toMatch(/ssh-secret|key-secret/);
    expect(safeProfile({...p,sshPort:70000,sshAuth:'agent'})).not.toHaveProperty('sshPort');
    expect(safeProfile({...p,engine:'sqlite'})).not.toHaveProperty('sshEnabled');
  });
  it('keeps SSL settings and maps legacy TLS profiles',()=>{
    const base={id:'s',name:'DB',engine:'postgres',host:'db',port:5432,database:'app',username:'u'};
    expect(safeProfile({...base,tls:true})).not.toHaveProperty('sslMode');
    const p=safeProfile({...base,tls:false,sslMode:'verify-ca',sslCa:'C:/ca.pem',sslCert:'',sslKey:7});
    expect(p).toMatchObject({sslMode:'verify-ca',tls:true,sslCa:'C:/ca.pem'});
    expect(p).not.toHaveProperty('sslCert');expect(p).not.toHaveProperty('sslKey');
    expect(safeProfile({...base,tls:true,sslMode:'bogus'})).not.toHaveProperty('sslMode');
  });
});
describe('editable query provenance',()=>{
  const tables=[{schema:'public',name:'users'}];
  it('recognizes one complete table projection',()=>{expect(queryOrigin('SELECT * FROM "public"."users" WHERE id > 3 ORDER BY id;',tables)).toEqual(tables[0]);});
  it('rejects joins, aliases, projections and extra statements',()=>{
    for(const sql of ['SELECT * FROM users','SELECT id FROM users','SELECT * FROM users u','SELECT * FROM users JOIN other ON true','SELECT * FROM users; DELETE FROM users','SELECT * FROM users WHERE id IN (SELECT id FROM users)'])expect(queryOrigin(sql,tables)).toBeNull();
  });
});
