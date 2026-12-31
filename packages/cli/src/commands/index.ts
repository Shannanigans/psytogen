import type { Io } from "../run.js";
import { type AddAdapterParsed, addAdapterCommand } from "./add/adapter.js";
import { type AddAgentParsed, addAgentCommand } from "./add/agent.js";
import {
	type AddAgentTypeParsed,
	addAgentTypeCommand,
} from "./add/agent-type.js";
import { type AddBackupParsed, addBackupCommand } from "./add/backup.js";
import { type AddClientParsed, addClientCommand } from "./add/client.js";
import { type AddCorpusParsed, addCorpusCommand } from "./add/corpus.js";
import { type AddDeployParsed, addDeployCommand } from "./add/deploy.js";
import { type AddEntityParsed, addEntityCommand } from "./add/entity.js";
import { type AddEvalParsed, addEvalCommand } from "./add/eval.js";
import { type AddFilesParsed, addFilesCommand } from "./add/files.js";
import { type AddFlowParsed, addFlowCommand } from "./add/flow.js";
import { type AddGatewayParsed, addGatewayCommand } from "./add/gateway.js";
import { type AddGdprParsed, addGdprCommand } from "./add/gdpr.js";
import {
	type AddMigrationParsed,
	addMigrationCommand,
} from "./add/migration.js";
import { type AddModuleParsed, addModuleCommand } from "./add/module.js";
import { type AddPageParsed, addPageCommand } from "./add/page.js";
import { type AddPoliciesParsed, addPoliciesCommand } from "./add/policies.js";
import { type AddPortParsed, addPortCommand } from "./add/port.js";
import {
	type AddProvisioningParsed,
	addProvisioningCommand,
} from "./add/provisioning.js";
import {
	type AddReadModelParsed,
	addReadModelCommand,
} from "./add/read-model.js";
import { type AddSeoParsed, addSeoCommand } from "./add/seo.js";
import { type AddServiceParsed, addServiceCommand } from "./add/service.js";
import { type AddSurfaceParsed, addSurfaceCommand } from "./add/surface.js";
import { type AddTableParsed, addTableCommand } from "./add/table.js";
import { type AddTemplateParsed, addTemplateCommand } from "./add/template.js";
import {
	type AddWaysOfWorkingParsed,
	addWaysOfWorkingCommand,
} from "./add/ways-of-working.js";
import { backfillCommand } from "./backfill.js";
import { boardCommand } from "./board.js";
import { checkCommand } from "./check.js";
import { diffCommand } from "./diff.js";
import { driftCommand } from "./drift.js";
import { endCommand } from "./end.js";
import { evalCommand } from "./eval.js";
import { historyCommand } from "./history.js";
import { mapCommand } from "./map.js";
import { migrateCommand } from "./migrate.js";
import { newCommand } from "./new.js";
import type { OptionName, Values } from "./parse.js";
import { planCommand } from "./plan.js";
import { refoldCommand } from "./refold.js";
import { repriceCommand } from "./reprice.js";
import { resumeCommand } from "./resume.js";
import { traceCommand } from "./trace.js";
import { versionsCommand } from "./versions.js";
import { viewCommand } from "./view.js";

export type CommandRecord<P> = {
	name: string;
	summary: string;
	with?: readonly string[];
	usage?: string;
	options: readonly OptionName[];
	parse(values: Values, args: readonly string[], cwd: string): P;
	run(parsed: P, io: Io, line: readonly string[]): number | Promise<number>;
};

export type CommandEntry = CommandRecord<unknown>;

export const COMMANDS: readonly CommandEntry[] = [
	checkCommand,
	mapCommand,
	diffCommand,
	driftCommand,
	traceCommand,
	historyCommand,
	versionsCommand,
	endCommand,
	resumeCommand,
	migrateCommand,
	backfillCommand,
	refoldCommand,
	repriceCommand,
	planCommand,
	evalCommand,
	viewCommand,
	boardCommand,
	newCommand,
	addModuleCommand,
	addEntityCommand,
	addServiceCommand,
	addGatewayCommand,
	addSurfaceCommand,
	addClientCommand,
	addPageCommand,
	addWaysOfWorkingCommand,
	addFlowCommand,
	addEvalCommand,
	addMigrationCommand,
	addReadModelCommand,
	addSeoCommand,
	addAgentCommand,
	addCorpusCommand,
	addAgentTypeCommand,
	addProvisioningCommand,
	addFilesCommand,
	addPoliciesCommand,
	addGdprCommand,
	addBackupCommand,
	addDeployCommand,
	addTableCommand,
	addPortCommand,
	addAdapterCommand,
	addTemplateCommand,
];

export const ADD_USAGE = [
	addModuleCommand,
	addEntityCommand,
	addServiceCommand,
	addGatewayCommand,
	addSurfaceCommand,
	addClientCommand,
	addWaysOfWorkingCommand,
	addPageCommand,
	addFlowCommand,
	addEvalCommand,
	addMigrationCommand,
	addReadModelCommand,
	addSeoCommand,
	addAgentCommand,
	addCorpusCommand,
	addAgentTypeCommand,
	addProvisioningCommand,
	addFilesCommand,
	addPoliciesCommand,
	addGdprCommand,
	addBackupCommand,
	addDeployCommand,
	addTableCommand,
	addPortCommand,
	addAdapterCommand,
	addTemplateCommand,
]
	.map((entry) => entry.usage)
	.join(" | ");

export type AddParsed =
	| AddModuleParsed
	| AddEntityParsed
	| AddServiceParsed
	| AddGatewayParsed
	| AddSurfaceParsed
	| AddClientParsed
	| AddPageParsed
	| AddWaysOfWorkingParsed
	| AddFlowParsed
	| AddEvalParsed
	| AddMigrationParsed
	| AddReadModelParsed
	| AddSeoParsed
	| AddAgentParsed
	| AddCorpusParsed
	| AddAgentTypeParsed
	| AddProvisioningParsed
	| AddFilesParsed
	| AddPoliciesParsed
	| AddGdprParsed
	| AddBackupParsed
	| AddDeployParsed
	| AddTableParsed
	| AddPortParsed
	| AddAdapterParsed
	| AddTemplateParsed;
