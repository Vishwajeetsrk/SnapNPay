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
};

export type MainStackParamList = {
  EmployeeTabs: undefined;
  SubmissionDetail: { id: string };
};
