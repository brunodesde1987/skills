import { homedir, userInfo } from "node:os";
import { join } from "node:path";

export interface CommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export type CommandRunner = (cmd: string[]) => CommandResult;

export function getNotebookClientSecretPath(): string {
  return process.env.YT_RESEARCH_OAUTH_CLIENT?.trim() || join(homedir(), ".config", "gcloud", "notebook-client-secret.json");
}

export const NOTEBOOK_RELOGIN_COMMAND =
  `gcloud auth application-default login --client-id-file="${getNotebookClientSecretPath()}" --scopes="https://www.googleapis.com/auth/cloud-platform,https://www.googleapis.com/auth/notebook"`;

export class NotebookAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotebookAuthError";
  }
}

export function defaultKeychainAccount(): string {
  return process.env.YT_RESEARCH_KEYCHAIN_ACCOUNT?.trim() || process.env.USER?.trim() || userInfo().username;
}

export function defaultCommandRunner(cmd: string[]): CommandResult {
  const proc = Bun.spawnSync(cmd, { stdout: "pipe", stderr: "pipe" });
  return {
    exitCode: proc.exitCode ?? 1,
    stdout: new TextDecoder().decode(proc.stdout),
    stderr: new TextDecoder().decode(proc.stderr),
  };
}

export function readKeychainSecret(
  service: string,
  account = defaultKeychainAccount(),
  runner: CommandRunner = defaultCommandRunner,
): string {
  const res = runner(["security", "find-generic-password", "-a", account, "-s", service, "-w"]);
  const value = res.stdout.trim();
  if (res.exitCode !== 0 || !value) {
    throw new Error(
      `Could not read macOS Keychain secret "${service}" for account "${account}" (exit ${res.exitCode}). Add it with: security add-generic-password -a ${account} -s ${service} -w "<KEY>" -U (or export the corresponding env var).`,
    );
  }
  return value;
}

export function getYoutubeApiKey(runner: CommandRunner = defaultCommandRunner): string {
  const envVal = process.env.YOUTUBE_API_KEY?.trim();
  if (envVal) return envVal;
  return readKeychainSecret("youtube-api-key", defaultKeychainAccount(), runner);
}

export function getGeminiApiKey(runner: CommandRunner = defaultCommandRunner): string {
  const envVal = process.env.GEMINI_API_KEY?.trim();
  if (envVal) return envVal;
  return readKeychainSecret("gemini-api-key", defaultKeychainAccount(), runner);
}

export function getNotebookAccessToken(runner: CommandRunner = defaultCommandRunner): string {
  const res = runner(["gcloud", "auth", "application-default", "print-access-token"]);
  const token = res.stdout.trim();
  if (res.exitCode !== 0 || !token) {
    const detail = res.stderr.trim() || `exit code ${res.exitCode}`;
    throw new NotebookAuthError(
      `Gemini Notebook OAuth token unavailable (${detail}). Re-authenticate with:\n  ${NOTEBOOK_RELOGIN_COMMAND}`,
    );
  }
  return token;
}

export function resolveGcpProject(
  explicit?: string,
  topicProject?: string,
  runner: CommandRunner = defaultCommandRunner,
): string {
  const direct = explicit?.trim() || topicProject?.trim() || process.env.YT_RESEARCH_GCP_PROJECT?.trim();
  if (direct) return direct;
  const res = runner(["gcloud", "config", "get-value", "core/project"]);
  const fromGcloud = res.stdout.trim();
  if (res.exitCode === 0 && fromGcloud && fromGcloud !== "(unset)") {
    return fromGcloud;
  }
  throw new Error(
    `Missing GCP project ID for Gemini Notebook API. Pass --project <ID>, set "gcpProject" in topic.yaml, or export YT_RESEARCH_GCP_PROJECT.`,
  );
}
