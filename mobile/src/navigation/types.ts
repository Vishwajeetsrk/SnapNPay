export type AuthStackParamList = {
  Login: undefined;
  ForgotPassword: { initialEmail?: string } | undefined;
  VerifyEmail: { email: string };
};

export type EmployeeTabParamList = {
  Home: undefined;
  NewExpense: undefined;
  Submissions: undefined;
  Notifications: undefined;
  Profile: undefined;
  AdminHub: undefined;
};

export type MainStackParamList = {
  EmployeeTabs: undefined;
  SubmissionDetail: { id: string };
  AdminDashboard: undefined;
  AdminUsers: undefined;
  AdminLists: undefined;
  AdminOrganization: undefined;
  AdminEmails: undefined;
  AdminEntries: undefined;
  AdminAudit: undefined;
  AdminHealth: undefined;
  AdminAiOps: undefined;
};
