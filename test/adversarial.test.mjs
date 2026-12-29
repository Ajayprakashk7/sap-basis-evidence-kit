import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, rmSync, mkdirSync, statSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { loadExports, buildReport, anonymiseReport, diffReports, renderHtml, renderMarkdown, mergeConfig, parseCsv, parseSapDate } from "../dist/index.js";
const cli = new URL("../dist/cli.js", import.meta.url).pathname;
const now = new Date("2026-01-02T12:00:00Z");
const key = Buffer.alloc(32, 7);
function temp(t) { const d = mkdtempSync(join(tmpdir(), "sap-synthetic-")); t.after(() => rmSync(d, {recursive:true, force:true})); return d; }
function fixture(t, files) {
  const dir = temp(t);
  for (const [name, value] of Object.entries(files)) writeFileSync(join(dir,name), typeof value === "string" || Buffer.isBuffer(value) ? value : JSON.stringify(value));
  return dir;
}
function report(dir, cfg = mergeConfig()) { const {meta,inputs}=loadExports(dir); return buildReport(inputs,meta,cfg,now); }
function findings(dir, id) { return report(dir).findings.filter(f=>f.checkId===id); }
function run(args) { return spawnSync(process.execPath,[cli,...args],{encoding:"utf8",timeout:5000}); }
function neverOK(fs) { assert.ok(fs.some(f=>f.severity==="unknown")); assert.ok(!fs.some(f=>f.severity==="ok")); }
const meta = {system:"SYNTH_SCOPE",scope:"SYNTH_SELECTION",client:"123",environment:"production",collectedAt:now.toISOString()};

test("malformed, blank, negative, non-final and unsupported transport RC never OK", t => {
  for (const rc of ["RC 8","","-8","5004","3","2.5","8x","1,000","8.0"]) neverOK(findings(fixture(t,{"transports.csv":`transport,returnCode\nSYNTHK1,${rc}\n`}),"transports"));
});
test("valid transport severity and mixed invalid row retain real critical finding",t=>{
  const f=findings(fixture(t,{"transports.csv":"transport,returnCode\nS1,0\nS2,4\nS3,8\nS4,12\nS5,16\nS6,garbage\n"}),"transports");
  assert.equal(f.filter(x=>x.severity==="critical").length,3); assert.equal(f.filter(x=>x.severity==="medium").length,1);neverOK(f);
});
test("duplicate normalized headers/aliases/files/rows cannot silently mask RC",t=>{
  for(const files of [
    {"transports.csv":"transport,returnCode,rc\nS1,8,0\n"},
    {"transports.csv":"transport,returnCode,Return Code\nS1,8,0\n"},
    {"transports.csv":"transport,returnCode\nS1,0\n","transports.json":[{transport:"S1",returnCode:8}]},
    {"transports.csv":"transport,returnCode\nS1,0\nS1,0\n"},
    {"transports.json":'[{"transport":"S1","returnCode":8,"returnCode":0}]'},
  ]) neverOK(findings(fixture(t,files),"transports"));
});
test("per-row JSON aliases keep second critical RC and missing required values fail",t=>{
  const f=findings(fixture(t,{"transports.json":[{transport:"S1",returnCode:0},{transport:"S2",rc:8},{transport:"S3"}]}),"transports");
  assert.ok(f.some(x=>x.severity==="critical"));neverOK(f);
});
test("malformed quote, ragged row, invalid header-only and empty CSV fail closed",t=>{
  for(const csv of ['transport,returnCode\nS1,"8\n','transport,returnCode\nS1\n','transport,returnCode\nS1,0,8\n','wrong,heading\n',''])neverOK(findings(fixture(t,{"transports.csv":csv}),"transports"));
  assert.throws(()=>parseCsv('a,b\n"x"z,y'),/closing quote/);
});
test("UTF16 ALV RC8 decoded, invalid encodings rejected",t=>{
  const utf16=Buffer.concat([Buffer.from([0xff,0xfe]),Buffer.from("transport\treturnCode\r\nS1\t8\r\n","utf16le")]);
  assert.equal(findings(fixture(t,{"transports.tsv":utf16}),"transports")[0].severity,"critical");
  neverOK(findings(fixture(t,{"transports.csv":Buffer.from([0xff,0xff,0x00])}),"transports"));
});
test("zero-row export requires explicit attestation and valid header",t=>{
  const csv="jobName,status\n";
  neverOK(findings(fixture(t,{"jobs.csv":csv}),"jobs"));
  assert.equal(findings(fixture(t,{"jobs.csv":csv,"meta.json":{...meta,zeroRowExports:["jobs"]}}),"jobs")[0].severity,"ok");
  neverOK(findings(fixture(t,{"jobs.csv":"wrong,header\n","meta.json":{...meta,zeroRowExports:["jobs"]}}),"jobs"));
});
test("known SCC4 production open label and conservative SE06 environment",t=>{
  const d=fixture(t,{"meta.json":{...meta,environment:"Production"},
    "clients.csv":"client,role,changesAllowed\n123,Production,Changes without automatic recording\n",
    "system-change.csv":"component,setting\nGLOBAL,Modifiable\n"});
  assert.equal(findings(d,"clients")[0].severity,"critical");
  assert.equal(findings(d,"systemChange")[0].severity,"high");
  assert.equal(report(d,mergeConfig({environment:"non-production"})).findings.find(f=>f.checkId==="systemChange").severity,"high");
});
test("unknown client status and system change are not safe",t=>{
  const d=fixture(t,{"clients.csv":"client,role,changesAllowed\n123,P,UNKNOWN\n","system-change.csv":"component,setting\nGLOBAL,UNKNOWN\n"});
  neverOK(findings(d,"clients"));neverOK(findings(d,"systemChange"));
});
test("future/failed backups, missing full/log, invalid lock dates and WP busy",t=>{
  neverOK(findings(fixture(t,{"hana-backup.csv":"type,lastSuccessful,status\nfull,2026-01-03T12:00:00Z,failed\n"}),"hanaBackup"));
  const bad=findings(fixture(t,{"hana-backup.csv":"type,lastSuccessful,status\nfull,2026-01-02T11:00:00Z,failed\n"}),"hanaBackup");
  assert.ok(bad.some(f=>f.severity==="high"));neverOK(bad);
  neverOK(findings(fixture(t,{"locks.csv":"date,user\nBAD_DATE,USER\n"}),"locks"));
  neverOK(findings(fixture(t,{"workprocesses.csv":"type,total,busy\nDIA,10,\n"}),"workProcesses"));
});
test("spool checks all rows and unknown statuses never OK",t=>{
  const d=fixture(t,{"spool.csv":"used,total\n0,100\n100,100\n","jobs.csv":"jobName,status\nSYNTH,UNRECOGNIZED\n"});
  assert.equal(findings(d,"spool")[0].severity,"critical");neverOK(findings(d,"jobs"));
});
test("timezone offsets, malformed times and config reference/policy",()=>{
  assert.equal(parseSapDate("2026-01-01T12:00:00+05:30").toISOString(),"2026-01-01T06:30:00.000Z");
  assert.equal(parseSapDate("2026-01-01","garbage"),null);
  assert.equal(parseSapDate("2026-01-01T12:99:00"),null);
  assert.equal(mergeConfig({referenceDate:"2026-01-02"}).referenceDate,"2026-01-02");
  assert.throws(()=>mergeConfig({thresholds:{transports:{errorReturnCode:99}}}));
});
test("default shared output contains no source identifiers, free text, input hashes or raw warning headers",t=>{
  const d=fixture(t,{"meta.json":meta,"jobs.csv":"jobName,status,user,private@example.invalid\nSYNTH_SECRET_JOB,Cancelled,SYNTH_USER,PRIVATE_RAW\n","transports.csv":"transport,returnCode,description\nSYNTHK1,8,PRIVATE_TEXT\n"});
  const r=anonymiseReport(report(d),{},key);
  for(const text of [JSON.stringify(r),renderHtml(r),renderMarkdown(r)]) {
    for(const secret of ["SYNTH_SCOPE","SYNTH_SELECTION","SYNTH_USER","SYNTH_SECRET_JOB","private@example.invalid","SYNTHK1","PRIVATE_TEXT","PRIVATE_RAW","clients:123"])assert.ok(!text.includes(secret),secret);
  }
  assert.ok(r.inputs.every(i=>i.sha256===null && (i.fileName===null || i.fileName==="provided")));
  assert.ok(r.findings.every(f=>f.evidence.length===0));
});
test("same key+scope diff stable; missing evidence never resolves prior issue",t=>{
  const before=report(fixture(t,{"meta.json":meta,"jobs.csv":"jobName,status,user\nSYNTH_JOB,Cancelled,OLD_USER\n"}));
  const after=report(fixture(t,{"meta.json":meta}));
  const a=anonymiseReport(before,{},key), b=anonymiseReport(after,{},key);
  assert.equal(diffReports(a,a).newFindings.length,0);
  const diff=diffReports(a,b); assert.equal(diff.resolvedFindings.length,0);assert.equal(diff.unassessedFindings.length,1);
  assert.ok(!JSON.stringify(diff).includes("OLD_USER"));
  assert.throws(()=>diffReports(a,anonymiseReport(after,{},Buffer.alloc(32,8))),/not comparable/);
  assert.throws(()=>diffReports(a,anonymiseReport(after)),/not comparable/);
  assert.throws(()=>diffReports(before,a),/not comparable/);
  assert.throws(()=>diffReports({...a,schemaVersion:1},b),/schema/);
});
test("malicious prior severity rejected and forged share text withheld",t=>{
  const raw=report(fixture(t,{"meta.json":meta,"transports.csv":"transport,returnCode\nS1,8\n"}));
  const a=anonymiseReport(raw,{},key), b=anonymiseReport(report(fixture(t,{"meta.json":meta,"transports.csv":"transport,returnCode\nS1,0\n"})),{},key);
  const fake=structuredClone(a);fake.findings.find(f=>f.checkId==="transports").severity='<img src="https://example.invalid/x" onerror="alert(1)">';
  assert.throws(()=>diffReports(fake,b),/Invalid report finding/);
  const forged=structuredClone(a);forged.findings.find(f=>f.checkId==="transports").summary="PRIVATE_OLD_TEXT";
  b.diff=diffReports(forged,b); assert.ok(!renderHtml(b).includes("PRIVATE_OLD_TEXT"));assert.ok(!renderMarkdown(b).includes("PRIVATE_OLD_TEXT"));
});
test("CLI rejects invalid args/formats/path names, prevents overwrite and defaults to safe reports",t=>{
  const d=fixture(t,{"meta.json":meta,"transports.csv":"transport,returnCode\nSYNTHK1,8\n"}), out=temp(t);
  for(const args of [["--fail-on","oops"],["--format","bogus"],["--name","../escape"],["--unknown"],["--out"],["--format","json,json"],["--private","--anonymise"]]) {
    assert.equal(run(["check",d,"--out",out,...args]).status,64); assert.equal(readdirSync(out).length,0);
  }
  assert.equal(run(["check",d,"--out",d]).status,64);
  assert.equal(run(["check",d,"--out",out]).status,2);
  const f=join(out,"evidence-report.json"), content=readFileSync(f,"utf8");
  assert.ok(!content.includes("SYNTHK1")); assert.equal(JSON.parse(content).anonymised,true);
  if(process.platform!=="win32")assert.equal(statSync(f).mode&0o777,0o600);
  assert.equal(run(["check",d,"--out",out]).status,64);assert.equal(readFileSync(f,"utf8"),content);
  assert.equal(run(["check",d,"--out",out,"--name","private","--private","--fail-on","never"]).status,0);
  assert.ok(readFileSync(join(out,"private.json"),"utf8").includes("SYNTHK1"));
});
test("malformed metadata/JSON errors do not quote raw snippets; unknown fields fail",t=>{
  for (const raw of ["PRIVATE_SYNTHETIC_SECRET",'{"system":"SYNTH","secret":"PRIVATE_SYNTHETIC_SECRET"}','{"system":"SYNTH","system":"PRIVATE_SYNTHETIC_SECRET"}']) {
    const d=fixture(t,{"meta.json":raw}), out=temp(t);
    const res=run(["check",d,"--out",out]);
    assert.equal(res.status,64);assert.ok(!res.stderr.includes("PRIVATE"));assert.equal(readdirSync(out).length,0);
  }
});
test("symlink, oversized regular input and FIFO fail without reading",t=>{
  if(process.platform==="win32")return;
  const d=temp(t), target=join(d,"target");writeFileSync(target,"jobs,status\nSYNTH,Cancelled");
  symlinkSync(target,join(d,"jobs.csv"));
  neverOK(findings(d,"jobs"));
  const fifo=temp(t); const mk=spawnSync("mkfifo",[join(fifo,"jobs.csv")]);
  assert.equal(mk.status,0);neverOK(findings(fifo,"jobs"));
  const large=temp(t);writeFileSync(join(large,"jobs.csv"),Buffer.alloc(16*1024*1024+1));
  neverOK(findings(large,"jobs"));
});
