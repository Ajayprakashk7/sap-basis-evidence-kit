import assert from "node:assert/strict";
import { test } from "node:test";
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { buildReport, mergeConfig, loadExports } from "../dist/index.js";

const cli = new URL("../dist/cli.js", import.meta.url).pathname;
const now = new Date("2026-01-02T00:30:00Z");
const meta = {system:"SYNTHETIC",scope:"invented",environment:"production",collectedAt:now.toISOString()};
function temp(t) { const d=mkdtempSync(join(tmpdir(),"sap-v2-synthetic-review-")); t.after(()=>rmSync(d,{recursive:true,force:true})); return d; }
function findings(t,exportFile,content,id,m=meta) {
  const d=temp(t);
  writeFileSync(join(d,exportFile),content);
  writeFileSync(join(d,"meta.json"),JSON.stringify(m));
  const {inputs,meta:loaded}=loadExports(d);
  return buildReport(inputs,loaded,mergeConfig(),now).findings.filter(f=>f.checkId===id);
}
function cliRun(args) {
  const r=spawnSync(process.execPath,[cli,...args],{encoding:"utf8",timeout:15000});
  assert.ok(!r.stdout.includes("SYNTHETIC_RAW_IDENTIFIER"));
  assert.ok(!r.stderr.includes("SYNTHETIC_RAW_IDENTIFIER"));
  return r;
}
function exportsDir(t) {
  const d=temp(t);
  writeFileSync(join(d,"transports.csv"),"transport,returnCode\nSYNTHETIC_RAW_IDENTIFIER,8\n");
  writeFileSync(join(d,"meta.json"),JSON.stringify(meta));
  return d;
}
test("SE06 requires global setting; component closed alone never green",t=>{
  const fs=findings(t,"system-change.csv","component,setting\nSAP_ABA,Not modifiable\n","systemChange");
  assert.ok(fs.some(f=>f.severity==="unknown"));
  assert.ok(fs.every(f=>f.severity!=="ok"));
});
test("SE06 closed global suppresses false effective-open HIGH for configured component",t=>{
  const fs=findings(t,"system-change.csv","component,setting\nGlobal,Not modifiable\nSAP_ABA,Modifiable\n","systemChange");
  assert.ok(!fs.some(f=>["critical","high"].includes(f.severity)));
  assert.ok(fs.some(f=>f.summary.includes("blocked by closed global")));
  assert.ok(fs.some(f=>f.severity==="ok" && f.summary.includes("global Repository")));
});
test("SE06 conflicting global rows preserve open warning but mark unassessed",t=>{
  const fs=findings(t,"system-change.csv","component,setting\nGlobal,Not modifiable\nGLOBAL,Modifiable\n","systemChange");
  assert.ok(fs.some(f=>f.severity==="unknown"));assert.ok(fs.some(f=>f.severity==="high"));
  assert.ok(fs.every(f=>f.severity!=="ok"));
});
test("SCC4 no transports allowed still permits changes when normalized setting says so",t=>{
  const fs=findings(t,"clients.csv",'client,role,changesAllowed\n123,Production,"Changes without automatic recording, no transports allowed"\n',"clients");
  assert.equal(fs[0].severity,"critical");
});
test("date-only HANA timestamp or date-only reference cannot certify hour-scale backups",t=>{
  const a=findings(t,"hana-backup.csv","type,lastSuccessful,status\nfull,2026-01-02,successful\nlog,2026-01-02,successful\n","hanaBackup");
  assert.ok(a.some(f=>f.severity==="unknown"));assert.ok(!a.some(f=>f.severity==="ok"));
  const b=findings(t,"hana-backup.csv","type,lastSuccessful,status\nfull,2026-01-01T20:00:00Z,successful\nlog,2026-01-01T23:30:00Z,successful\n","hanaBackup",{...meta,collectedAt:"2026-01-02"});
  assert.ok(b.some(f=>f.severity==="unknown"));assert.ok(!b.some(f=>f.severity==="ok"));
});
test("RC6 post-processing and RC12 termination accurate labels",t=>{
  const fs=findings(t,"transports.csv","transport,returnCode\nA,6\nB,12\n","transports");
  assert.ok(fs.some(f=>f.severity==="medium" && f.summary.includes("post-processing required")));
  assert.ok(fs.some(f=>f.severity==="critical" && f.summary.includes("terminated")));
});
test("source directory case alias refuses output, no source changes",t=>{
  const d=exportsDir(t),alias=join(dirname(d),basename(d).toUpperCase());
  if(!existsSync(alias)) {t.skip("case-sensitive filesystem");return;}
  const before=readdirSync(d);
  assert.equal(cliRun(["check",d,"--out",alias]).status,64);
  assert.deepEqual(readdirSync(d),before);
});
test("private mode and key creation reject unsafe parent before bytes; redacted output remains safe",t=>{
  const d=exportsDir(t),out=temp(t),sub=join(out,"missing");
  chmodSync(out,0o755);
  assert.equal(cliRun(["init-key",join(out,"key")]).status,64);
  assert.equal(cliRun(["check",d,"--out",sub,"--private"]).status,64);
  assert.ok(!existsSync(sub));
  assert.equal(cliRun(["check",d,"--out",out,"--private"]).status,64);
  assert.equal(readdirSync(out).length,0);
  assert.equal(cliRun(["check",d,"--out",out,"--format","json"]).status,2);
  const result=readFileSync(join(out,"evidence-report.json"),"utf8");
  assert.ok(!result.includes("SYNTHETIC_RAW_IDENTIFIER"));
});
function inheritedAcl(dir){
  if(process.platform==="darwin") return spawnSync("/bin/chmod",["+a","everyone allow read,write,file_inherit,directory_inherit",dir],{encoding:"utf8"});
  if(process.platform==="linux") return spawnSync("/usr/bin/setfacl",["-m","d:g:12345:rwx",dir],{encoding:"utf8"});
  throw new Error("CI does not claim private-mode validation on this platform.");
}
test("private output and init-key reject actual inherited ACL in owner-only parent",t=>{
  if(!["darwin","linux"].includes(process.platform)) {t.skip("private mode unsupported on this platform");return;}
  const d=exportsDir(t),out=temp(t);
  const a=inheritedAcl(out);assert.equal(a.status,0, "ACL fixture setup is required for supported platform CI");
  assert.equal(cliRun(["init-key",join(out,"key")]).status,64);
  assert.equal(cliRun(["check",d,"--out",out,"--private"]).status,64);
  assert.equal(readdirSync(out).length,0);
  // Do not generate or read any secret in this test. Report content is synthetic.
});
test("owner-only-looking dummy key with direct extended ACL is refused",t=>{
  if(!["darwin","linux"].includes(process.platform)) {t.skip("private mode unsupported on this platform");return;}
  const d=exportsDir(t),out=temp(t),privateDir=temp(t),key=join(privateDir,"dummy-key");
  writeFileSync(key,Buffer.alloc(32,7),{mode:0o600});
  // Dummy bytes only. No actual credential is ever generated in this fixture.
  const added=process.platform==="darwin" ? spawnSync("/bin/chmod",["+a","everyone allow read",key]) :
    spawnSync("/usr/bin/setfacl",["-m","u:12345:r--",key]);
  assert.equal(added.status,0);
  assert.equal(cliRun(["check",d,"--out",out,"--scope-key",key]).status,64);
  assert.equal(readdirSync(out).length,0);
});
test("hardlinked dummy scope key rejected, no report created",t=>{
  if(!["darwin","linux"].includes(process.platform)) {t.skip("private mode unsupported on this platform");return;}
  const d=exportsDir(t),out=temp(t),privateDir=temp(t),key=join(privateDir,"dummy-key");
  writeFileSync(key,Buffer.alloc(32,7),{mode:0o600});linkSync(key,join(privateDir,"dummy-link"));
  assert.equal(cliRun(["check",d,"--out",out,"--scope-key",key]).status,64);
  assert.equal(readdirSync(out).length,0);
});
