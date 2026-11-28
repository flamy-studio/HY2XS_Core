import { HY2XS_CONFIG_SCHEMA_VERSION, HY2XS_RELEASE_LINE } from "../config/profile";

/**
 * Маркер установки HY2XS.
 *
 * Файл отвечает на один вопрос: «эта машина — установка ТЕКУЩЕГО поколения
 * HY2XS, и в каком она состоянии». Поэтому кроме фазы он обязан нести
 * идентификацию поколения: product/release_line/config_schema_version.
 * Без них reconfigure/repair не отличают v1 от произвольного старого маркера.
 */

export const INSTALL_STATE_DIR = "/var/lib/hy2xs";

export const INSTALL_STATE_PATH = `${INSTALL_STATE_DIR}/install-state.json`;

export const HY2XS_PRODUCT_ID = "hy2xs";

export type InstallStateRecord = {
  product: string;
  release_line: number;
  config_schema_version: number;
  product_version: string;
  installed: boolean;
  phase: string;
  build_id: string;
  op_id: string;
  started_at: string;
  updated_at: string;
  owned_paths: string[];
  last_error: string;
  repair_hint?: string;
};

export type InstallStateGenerationProblem =
  | "missing_product"
  | "foreign_product"
  | "missing_release_line"
  | "foreign_release_line"
  | "missing_config_schema"
  | "foreign_config_schema";

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

/**
 * Возвращает список расхождений поколения. Пустой список означает, что маркер
 * принадлежит текущему поколению HY2XS.
 */
export function detectGenerationProblems(state: unknown): InstallStateGenerationProblem[] {
  const record = asRecord(state);
  if (!record) {
    return ["missing_product", "missing_release_line", "missing_config_schema"];
  }

  const problems: InstallStateGenerationProblem[] = [];

  if (typeof record.product !== "string" || record.product.trim() === "") {
    problems.push("missing_product");
  } else if (record.product !== HY2XS_PRODUCT_ID) {
    problems.push("foreign_product");
  }

  if (typeof record.release_line !== "number" || !Number.isInteger(record.release_line)) {
    problems.push("missing_release_line");
  } else if (record.release_line !== HY2XS_RELEASE_LINE) {
    problems.push("foreign_release_line");
  }

  if (typeof record.config_schema_version !== "number" || !Number.isInteger(record.config_schema_version)) {
    problems.push("missing_config_schema");
  } else if (record.config_schema_version !== HY2XS_CONFIG_SCHEMA_VERSION) {
    problems.push("foreign_config_schema");
  }

  return problems;
}

export function renderGenerationFailure(
  problems: readonly InstallStateGenerationProblem[],
  state: unknown
): string {
  const record = asRecord(state) ?? {};
  const detail = problems
    .map((problem) => {
      switch (problem) {
        case "missing_product":
          return "  - в маркере нет поля product";
        case "foreign_product":
          return `  - product=${JSON.stringify(record.product)}, ожидается ${JSON.stringify(HY2XS_PRODUCT_ID)}`;
        case "missing_release_line":
          return "  - в маркере нет поля release_line";
        case "foreign_release_line":
          return `  - release_line=${JSON.stringify(record.release_line)}, ожидается ${HY2XS_RELEASE_LINE}`;
        case "missing_config_schema":
          return "  - в маркере нет поля config_schema_version";
        case "foreign_config_schema":
          return `  - config_schema_version=${JSON.stringify(record.config_schema_version)}, ожидается ${HY2XS_CONFIG_SCHEMA_VERSION}`;
      }
    })
    .join("\n");

  return [
    `Маркер установки ${INSTALL_STATE_PATH} не относится к текущему поколению HY2XS.`,
    "HY2XS v1 не мигрирует состояние предыдущих версий.",
    "",
    "Расхождения:",
    detail,
    "",
    "Требуется чистая переустановка: см. docs/operations/14-legacy-cleanup.md"
  ].join("\n");
}

export function assertCurrentGeneration(state: unknown): void {
  const problems = detectGenerationProblems(state);
  if (problems.length > 0) {
    throw new Error(renderGenerationFailure(problems, state));
  }
}

export function buildInstallStateRecord(input: {
  productVersion: string;
  buildId: string;
  opId: string;
  startedAt: string;
  phase: string;
  installed: boolean;
  ownedPaths: string[];
  lastError?: string;
  repairHint?: string;
}): InstallStateRecord {
  return {
    product: HY2XS_PRODUCT_ID,
    release_line: HY2XS_RELEASE_LINE,
    config_schema_version: HY2XS_CONFIG_SCHEMA_VERSION,
    product_version: input.productVersion,
    installed: input.installed,
    phase: input.phase,
    build_id: input.buildId,
    op_id: input.opId,
    started_at: input.startedAt,
    updated_at: new Date().toISOString(),
    owned_paths: input.ownedPaths,
    last_error: input.lastError ?? "",
    ...(input.repairHint ? { repair_hint: input.repairHint } : {})
  };
}

export const REPAIR_HINT =
  "run: hy2xs-orchestrator repair --package-dir <path> --config /etc/hy2xs/hy2xs.env --allow-partial-state";
