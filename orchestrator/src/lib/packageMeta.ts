import { InvalidUtf8Error, readText } from "./fs";
import { runReadOnly } from "./process";

export function isMissingPackageMetadataError(error: unknown): boolean {
  return (
    !(error instanceof InvalidUtf8Error) &&
    error !== null &&
    typeof error === "object" &&
    "code" in error &&
    (error as { code?: unknown }).code === "ENOENT"
  );
}

export async function readPackageValue(packageDir: string, file: string, fallback: string): Promise<string> {
  try {
    return (await readText(`${packageDir}/metadata/${file}`)).trim();
  } catch (error) {
    // Только отсутствие необязательного файла означает fallback. Ошибки прав,
    // ввода-вывода, неверного типа и повреждённый UTF-8 описывают битый либо
    // недоступный пакет и не имеют права маскироваться запасным значением.
    if (isMissingPackageMetadataError(error)) {
      return fallback;
    }
    throw error;
  }
}

export async function readInstalledHysteriaVersion(): Promise<string> {
  try {
    const raw = await runReadOnly`/usr/local/bin/hysteria version`;
    const match = raw.match(/v\d+\.\d+\.\d+/);
    return match ? match[0] : raw.trim();
  } catch {
    return "unknown";
  }
}
