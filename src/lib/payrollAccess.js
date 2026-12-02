// Dedicated server-owned permission, independent of other supervisor privileges.
export const canAccessPayroll = access => access?.permissions?.can_access_payroll === true;
