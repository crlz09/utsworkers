// Read-only integration check against locally supplied CTS workbooks.
// UTS_CTS_DIR=/absolute/path node scripts/verify-weekly-cts-inputs.mjs
import assert from 'node:assert/strict';
import path from 'node:path';
import readExcelFile from 'read-excel-file/node';
import { parseWeeklyReport, weeklyReportTotals, moneyValue } from '../src/lib/ctsWeeklyReport.js';
import { weeklySourceGroups } from '../src/lib/payrollWeeklyModel.js';
const directory=process.env.UTS_CTS_DIR;
assert.ok(directory,'Set UTS_CTS_DIR to the directory containing the supplied CTS files.');
const files=['UTS WK ENDING 10-18-2026.xlsx','UTS WK ENDING 10-25-2026.xlsx','UTS WK END 11-1-2026 (1).xlsx','UTS WK ENDING 11-8-2026.xlsx','UTS WK END 11-15-2026 (1).xlsx','UTS WK END 11-22-2026 (2).xlsx'];
const checks=[];
for(const filename of files){
  const sheets=await readExcelFile(path.join(directory,filename));
  const rows=sheets[0].data,report=parseWeeklyReport(rows,filename),groups=weeklySourceGroups(report);
  const end=rows.findIndex(row=>String(row[8]||'').startsWith('TOTAL DUE'));
  const raw=new Map();let general=0;
  for(const row of rows.slice(2,end)){
    if(row[0]&&row[1]){const key=JSON.stringify([String(row[0]).trim(),String(row[1]).trim()]);raw.set(key,(raw.get(key)||0)+[8,9,10,11].reduce((n,index)=>n+Number(row[index]||0),0));}
    else if(typeof row[8]==='string'&&typeof row[9]==='number')general+=row[9];
  }
  for(const group of groups)assert.ok(Math.abs(group.income-moneyValue(raw.get(group.key)))<0.011,`${report.weekEnding}: CTS source row amounts must reconcile`);
  const source=rows[end][9],calculated=weeklyReportTotals(report).total;
  assert.ok(Math.abs(calculated-source)<0.011,`${report.weekEnding}: invoice must reconcile`);
  assert.ok(Math.abs(moneyValue([...raw.values()].reduce((n,value)=>n+value,0)+general)-source)<0.011,'Independent source controls');
  assert.equal(report.warnings.length,0);
  checks.push({weekEnding:report.weekEnding,employeeProjectGroups:groups.length,sourceRows:report.entries.length,invoice:calculated,difference:moneyValue(calculated-source)});
}
console.log(JSON.stringify({ctsFilesVerified:checks},null,2));
