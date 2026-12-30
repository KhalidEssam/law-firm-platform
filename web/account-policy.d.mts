export type Accounts = Readonly<{
  login: boolean;
  registration: boolean;
  devices: boolean;
  profile: boolean;
}>;
export function releasePolicy(
  env: Record<string, string | undefined>,
): Accounts | null;
export function accountPage(
  policy: Accounts,
  method: string,
  url: URL,
): boolean;
