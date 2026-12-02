import test from 'node:test';
import assert from 'node:assert/strict';
import { canAccessPayroll } from '../src/lib/payrollAccess.js';
test('Payroll requires its own server-owned permission; supervisor status or editable user metadata never grants it',()=>{
  assert.equal(canAccessPayroll({permissions:{can_access_payroll:true}}),true);
  for(const access of [null,{}, {permissions:{can_edit_workers:true,can_delete_workers:true}}, {permissions:{can_access_payroll:false,can_delete_workers:true}}, {user:{user_metadata:{can_access_payroll:true}}}, {permissions:{can_access_payroll:'true'}}])assert.equal(canAccessPayroll(access),false);
});
